//! Session + remote-control channel (`/ws`, JSON). Same message names as the former Node server.
//! Messages are routed by a few well-known fields and otherwise forwarded unchanged, so new
//! fields (e.g. `pageId`, `value`) pass through without server changes.
//!
//! Remote control (`control:*`) goes to `targetInstanceId`, to every id in `targetInstanceIds`,
//! or with `sendToAll` to all sessions of `projectId` (all sessions if none is given).
//! Instances report their live state with `session:status`; remotes (role "control") receive it
//! inside `clients:list`.

use crate::rooms::Outgoing;
use crate::store::{now_ms, Store};
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tokio::sync::{watch, Mutex};

pub type SessionTx = crate::outbox::Outbox;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    pub connection_id: u64,
    pub instance_id: String,
    pub instance_name: String,
    /// "host" (edits), "client" (follows, may get overrides) or "control" (dashboard/remote)
    pub role: String,
    pub project_id: Option<String>,
    pub project_name: Option<String>,
    /// Page shown by the instance's main view
    pub page_id: Option<String>,
    pub ip: String,
    pub opened_at: i64,
    /// Kind of client, if it says so (e.g. "companion")
    #[serde(skip_serializing_if = "Option::is_none")]
    pub client: Option<String>,
    /// Live state reported by the instance (`session:status`): playing, speed, pages, projectors …
    /// Opaque to the server; remotes read it from `clients:list`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<Value>,
}

/// Upper bound for a reported status (page and bookmark names of a project)
const MAX_STATUS_BYTES: usize = 256 * 1024;

struct Conn {
    tx: SessionTx,
    info: Option<SessionInfo>,
    ip: String,
}

#[derive(Clone)]
pub struct Sessions {
    store: Store,
    conns: Arc<Mutex<HashMap<u64, Conn>>>,
    /// client:state:request → which connection asked, keyed by the target instance
    pending_state: Arc<Mutex<HashMap<String, u64>>>,
    next: Arc<AtomicU64>,
    /// Changes whenever the list or a reported status does (OSC feedback)
    changes: watch::Sender<u64>,
}

fn send(tx: &SessionTx, value: &Value) {
    let _ = tx.send(Outgoing::Binary(value.to_string().into_bytes()));
}

impl Sessions {
    pub fn new(store: Store) -> Self {
        Sessions {
            store,
            conns: Arc::default(),
            pending_state: Arc::default(),
            next: Arc::new(AtomicU64::new(1)),
            changes: watch::channel(0).0,
        }
    }

    pub fn subscribe(&self) -> watch::Receiver<u64> {
        self.changes.subscribe()
    }

    pub async fn connect(&self, tx: SessionTx, ip: String) -> u64 {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        self.conns.lock().await.insert(id, Conn { tx, info: None, ip });
        id
    }

    pub async fn disconnect(&self, id: u64) {
        let had_session = self.conns.lock().await.remove(&id).and_then(|c| c.info).is_some();
        self.pending_state.lock().await.retain(|_, requester| *requester != id);
        if had_session {
            self.broadcast_network().await;
        }
    }

    /// Live sessions (instances that joined with a project or as control)
    pub async fn list(&self) -> Vec<SessionInfo> {
        let conns = self.conns.lock().await;
        let mut list: Vec<SessionInfo> = conns.values().filter_map(|c| c.info.clone()).collect();
        list.sort_by_key(|s| s.opened_at);
        list
    }

    pub async fn kick(&self, instance_id: &str) -> bool {
        let mut conns = self.conns.lock().await;
        let ids: Vec<u64> = conns
            .iter()
            .filter(|(_, c)| c.info.as_ref().is_some_and(|i| i.instance_id == instance_id))
            .map(|(id, _)| *id)
            .collect();
        for id in &ids {
            if let Some(conn) = conns.remove(id) {
                send(&conn.tx, &json!({ "type": "session:kicked" }));
                let _ = conn.tx.send(Outgoing::Close);
            }
        }
        drop(conns);
        if !ids.is_empty() {
            self.broadcast_network().await;
        }
        !ids.is_empty()
    }

    async fn project_name(&self, project_id: &Option<String>) -> Option<String> {
        let id = project_id.as_ref()?;
        self.store.get_project(id).await.ok().flatten().map(|p| p.name)
    }

    /// Status changes are frequent: only remotes get them, as a fresh `clients:list`
    async fn broadcast_clients(&self) {
        self.changes.send_modify(|n| *n += 1);
        let sessions = self.list().await;
        let clients: Vec<&SessionInfo> = sessions.iter().filter(|s| s.role != "control").collect();
        let clients_msg = json!({ "type": "clients:list", "clients": clients });
        let conns = self.conns.lock().await;
        for conn in conns.values() {
            if conn.info.as_ref().is_some_and(|i| i.role == "control") {
                send(&conn.tx, &clients_msg);
            }
        }
    }

    async fn broadcast_network(&self) {
        self.changes.send_modify(|n| *n += 1);
        let sessions = self.list().await;
        let clients: Vec<&SessionInfo> = sessions.iter().filter(|s| s.role != "control").collect();
        let network = json!({ "type": "network:update", "sessions": sessions });
        let clients_msg = json!({ "type": "clients:list", "clients": clients });
        let conns = self.conns.lock().await;
        for conn in conns.values() {
            send(&conn.tx, &network);
            if conn.info.as_ref().is_some_and(|i| i.role == "control") {
                send(&conn.tx, &clients_msg);
            }
        }
    }

    /// Sends to every live connection of an instance
    pub(crate) async fn send_to_instance(&self, instance_id: &str, value: &Value) -> bool {
        let conns = self.conns.lock().await;
        let mut sent = false;
        for conn in conns.values() {
            if conn.info.as_ref().is_some_and(|i| i.instance_id == instance_id) {
                send(&conn.tx, value);
                sent = true;
            }
        }
        sent
    }

    /// Sends to all non-control sessions of a project (or all, if no project given)
    async fn send_to_project(&self, project_id: Option<&str>, except: u64, value: &Value) {
        let conns = self.conns.lock().await;
        for (id, conn) in conns.iter() {
            if *id == except {
                continue;
            }
            let Some(info) = &conn.info else { continue };
            if info.role == "control" {
                continue;
            }
            if project_id.is_some_and(|p| info.project_id.as_deref() != Some(p)) {
                continue;
            }
            send(&conn.tx, value);
        }
    }

    pub async fn handle(&self, conn_id: u64, raw: &str) {
        let Ok(Value::Object(mut msg)) = serde_json::from_str::<Value>(raw) else {
            self.reply(conn_id, &json!({ "type": "error", "message": "Invalid JSON" })).await;
            return;
        };
        let kind = msg.get("type").and_then(Value::as_str).unwrap_or_default().to_string();
        let str_field = |m: &Map<String, Value>, key: &str| m.get(key).and_then(Value::as_str).map(str::to_string);

        match kind.as_str() {
            "session:join" | "session:update" => {
                let Some(instance_id) = str_field(&msg, "instanceId") else { return };
                let project_id = str_field(&msg, "projectId");
                let project_name = self.project_name(&project_id).await;
                {
                    let mut conns = self.conns.lock().await;
                    // One live control/session connection per instance: drop older duplicates
                    let stale: Vec<u64> = conns
                        .iter()
                        .filter(|(id, c)| **id != conn_id && c.info.as_ref().is_some_and(|i| i.instance_id == instance_id))
                        .map(|(id, _)| *id)
                        .collect();
                    for id in stale {
                        if let Some(conn) = conns.remove(&id) {
                            let _ = conn.tx.send(Outgoing::Close);
                        }
                    }
                    let Some(conn) = conns.get_mut(&conn_id) else { return };
                    let opened_at = conn.info.as_ref().map(|i| i.opened_at).unwrap_or_else(now_ms);
                    // The status belongs to the project it was reported for
                    let status = conn.info.as_ref().filter(|i| i.project_id == project_id).and_then(|i| i.status.clone());
                    conn.info = Some(SessionInfo {
                        connection_id: conn_id,
                        instance_name: str_field(&msg, "instanceName").unwrap_or_else(|| instance_id.clone()),
                        instance_id: instance_id.clone(),
                        role: str_field(&msg, "role").unwrap_or_else(|| "control".into()),
                        project_id: project_id.clone(),
                        project_name,
                        page_id: str_field(&msg, "pageId"),
                        ip: conn.ip.clone(),
                        opened_at,
                        client: str_field(&msg, "client"),
                        status,
                    });
                }
                if kind == "session:join" {
                    let clients: Vec<SessionInfo> = self
                        .list()
                        .await
                        .into_iter()
                        .filter(|s| s.role != "control" && (project_id.is_none() || s.project_id == project_id))
                        .collect();
                    self.reply(conn_id, &json!({ "type": "session:joined", "instanceId": instance_id, "clients": clients })).await;
                }
                self.broadcast_network().await;
            }
            "session:leave" => {
                if let Some(conn) = self.conns.lock().await.get_mut(&conn_id) {
                    conn.info = None;
                }
                self.broadcast_network().await;
            }
            "session:status" => {
                let Some(status) = msg.remove("status").filter(Value::is_object) else { return };
                if status.to_string().len() > MAX_STATUS_BYTES {
                    return;
                }
                {
                    let mut conns = self.conns.lock().await;
                    let Some(info) = conns.get_mut(&conn_id).and_then(|c| c.info.as_mut()) else { return };
                    info.status = Some(status);
                }
                self.broadcast_clients().await;
            }
            "clients:list" => {
                let project_id = str_field(&msg, "projectId");
                let clients: Vec<SessionInfo> = self
                    .list()
                    .await
                    .into_iter()
                    .filter(|s| s.role != "control" && (project_id.is_none() || s.project_id == project_id))
                    .collect();
                self.reply(conn_id, &json!({ "type": "clients:list", "clients": clients })).await;
            }
            // Remote control and style overrides: to one instance, or to all sessions of a project
            "control:command" | "control:style" | "control:switchProject" | "control:page" => {
                let target = msg.remove("targetInstanceId").and_then(|v| v.as_str().map(str::to_string));
                let targets: Vec<String> = msg
                    .remove("targetInstanceIds")
                    .and_then(|v| v.as_array().map(|a| a.iter().filter_map(|t| t.as_str().map(str::to_string)).collect()))
                    .unwrap_or_default();
                let send_to_all = msg.remove("sendToAll").and_then(|v| v.as_bool()).unwrap_or(false);
                let out = Value::Object(msg.clone());
                match target {
                    _ if send_to_all => {
                        let project = str_field(&msg, "projectId");
                        self.send_to_project(project.as_deref(), conn_id, &out).await;
                    }
                    Some(target) => {
                        self.send_to_instance(&target, &out).await;
                    }
                    None if !targets.is_empty() => {
                        for target in &targets {
                            self.send_to_instance(target, &out).await;
                        }
                    }
                    _ => {
                        let project = str_field(&msg, "projectId");
                        self.send_to_project(project.as_deref(), conn_id, &out).await;
                    }
                }
            }
            "client:state:request" => {
                let Some(target) = str_field(&msg, "targetInstanceId") else { return };
                self.pending_state.lock().await.insert(target.clone(), conn_id);
                self.send_to_instance(&target, &json!({ "type": "client:state:request" })).await;
            }
            "client:state:response" => {
                let Some(instance_id) = str_field(&msg, "instanceId") else { return };
                let requester = self.pending_state.lock().await.remove(&instance_id);
                if let Some(requester) = requester {
                    self.reply(requester, &Value::Object(msg)).await;
                }
            }
            _ => {
                self.reply(conn_id, &json!({ "type": "error", "message": format!("Unknown message type: {kind}") })).await;
            }
        }
    }

    async fn reply(&self, conn_id: u64, value: &Value) {
        if let Some(conn) = self.conns.lock().await.get(&conn_id) {
            send(&conn.tx, value);
        }
    }

    /// Session counts per project (for the project list)
    pub async fn counts_by_project(&self) -> HashMap<String, usize> {
        let mut counts = HashMap::new();
        for s in self.list().await {
            if let Some(p) = s.project_id {
                *counts.entry(p).or_default() += 1;
            }
        }
        counts
    }
}

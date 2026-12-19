//! Session + remote-control channel (`/ws`, JSON). Same message names as the former Node server.
//! Messages are routed by a few well-known fields and otherwise forwarded unchanged, so new
//! fields (e.g. `pageId`, `value`) pass through without server changes.
//!
//! Remote control (`control:*`) goes to `targetInstanceId`, to every id in `targetInstanceIds`,
//! or with `sendToAll` to all sessions of `projectId` (all sessions if none is given).
//! Instances report their live state with `session:status`; remotes (role "control") receive it
//! inside `clients:list`.
//!
//! A browser can be a projector (role "projector"). It reports who it follows as
//! `status.projector.controller`; while that window is connected the projector is an output of it
//! (the window lists it in its own status) and not a target of its own.

use crate::rooms::Outgoing;
use crate::store::{now_ms, Store};
use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};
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
    /// "host" (edits), "client" (follows, may get overrides), "projector" (shows what it is told)
    /// or "control" (dashboard/remote)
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

/// Everything a remote can address: neither remotes themselves nor projectors a window controls
fn targets<'a>(sessions: impl Iterator<Item = &'a SessionInfo> + Clone) -> impl Iterator<Item = &'a SessionInfo> {
    let windows: HashSet<&str> =
        sessions.clone().filter(|s| s.role != "control" && s.role != "projector").map(|s| s.instance_id.as_str()).collect();
    sessions.filter(move |s| match s.role.as_str() {
        "control" => false,
        "projector" => !s
            .status
            .as_ref()
            .and_then(|status| status["projector"]["controller"].as_str())
            .is_some_and(|controller| windows.contains(controller)),
        _ => true,
    })
}

/// What the server itself sends; borrowed, because it is written to JSON right away
#[derive(Serialize)]
#[serde(tag = "type")]
enum ServerMessage<'a> {
    #[serde(rename = "network:update")]
    Network { sessions: &'a [&'a SessionInfo] },
    #[serde(rename = "clients:list")]
    Clients { clients: Vec<&'a SessionInfo> },
    #[serde(rename = "session:joined", rename_all = "camelCase")]
    Joined { instance_id: &'a str, clients: Vec<&'a SessionInfo> },
    #[serde(rename = "session:kicked")]
    Kicked,
    #[serde(rename = "client:state:request")]
    StateRequest,
    #[serde(rename = "error")]
    Error { message: &'a str },
}

/// Writes the JSON once; the result can be sent to any number of connections
fn encode(message: &impl Serialize) -> Outgoing {
    // Cannot fail for these types: all map keys are strings
    Outgoing::Text(serde_json::to_string(message).unwrap_or_default().into())
}

/// Live sessions, oldest connection first
fn sorted(conns: &HashMap<u64, Conn>) -> Vec<&SessionInfo> {
    let mut list: Vec<&SessionInfo> = conns.values().filter_map(|c| c.info.as_ref()).collect();
    list.sort_by_key(|s| s.opened_at);
    list
}

/// What a remote can address, all of it or only one project
fn clients<'a>(sessions: &[&'a SessionInfo], project_id: Option<&str>) -> Vec<&'a SessionInfo> {
    targets(sessions.iter().copied()).filter(|s| project_id.is_none() || s.project_id.as_deref() == project_id).collect()
}

fn text<'a>(message: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    message.get(key).and_then(Value::as_str)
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
        sorted(&*self.conns.lock().await).into_iter().cloned().collect()
    }

    /// Live sessions a remote can address, oldest connection first
    pub async fn targets(&self) -> Vec<SessionInfo> {
        clients(&sorted(&*self.conns.lock().await), None).into_iter().cloned().collect()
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
                let _ = conn.tx.send(encode(&ServerMessage::Kicked));
                let _ = conn.tx.send(Outgoing::Close);
            }
        }
        drop(conns);
        if !ids.is_empty() {
            self.broadcast_network().await;
        }
        !ids.is_empty()
    }

    async fn project_name(&self, project_id: Option<&str>) -> Option<String> {
        self.store.get_project(project_id?).await.ok().flatten().map(|p| p.name)
    }

    /// Status changes are frequent: only remotes get them, as a fresh `clients:list`
    async fn broadcast_clients(&self) {
        self.broadcast(false).await;
    }

    async fn broadcast_network(&self) {
        self.broadcast(true).await;
    }

    /// Sends the targets to remotes and, with `network`, the list of all sessions to everyone
    async fn broadcast(&self, network: bool) {
        self.changes.send_modify(|n| *n += 1);
        let conns = self.conns.lock().await;
        let sessions = sorted(&conns);
        if network {
            let message = encode(&ServerMessage::Network { sessions: &sessions });
            for conn in conns.values() {
                let _ = conn.tx.send(message.clone());
            }
        }
        let mut remotes = conns.values().filter(|c| c.info.as_ref().is_some_and(|i| i.role == "control")).peekable();
        if remotes.peek().is_some() {
            let message = encode(&ServerMessage::Clients { clients: clients(&sessions, None) });
            for conn in remotes {
                let _ = conn.tx.send(message.clone());
            }
        }
    }

    /// Sends to every live connection of an instance
    pub(crate) async fn send_to_instance(&self, instance_id: &str, message: &impl Serialize) {
        self.send_encoded(instance_id, &encode(message)).await;
    }

    async fn send_encoded(&self, instance_id: &str, message: &Outgoing) {
        for conn in self.conns.lock().await.values() {
            if conn.info.as_ref().is_some_and(|i| i.instance_id == instance_id) {
                let _ = conn.tx.send(message.clone());
            }
        }
    }

    /// Sends to all targets of a project (or all, if no project given)
    async fn send_to_project(&self, project_id: Option<&str>, except: u64, message: &Outgoing) {
        let conns = self.conns.lock().await;
        for info in clients(&sorted(&conns), project_id) {
            if info.connection_id == except {
                continue;
            }
            if let Some(conn) = conns.get(&info.connection_id) {
                let _ = conn.tx.send(message.clone());
            }
        }
    }

    pub async fn handle(&self, conn_id: u64, raw: &str) {
        let Ok(Value::Object(mut msg)) = serde_json::from_str::<Value>(raw) else {
            self.reply(conn_id, &ServerMessage::Error { message: "Invalid JSON" }).await;
            return;
        };
        let kind = text(&msg, "type").unwrap_or_default().to_string();

        match kind.as_str() {
            "session:join" | "session:update" => {
                let Some(instance_id) = text(&msg, "instanceId") else { return };
                let project_id = text(&msg, "projectId").map(str::to_string);
                let project_name = self.project_name(project_id.as_deref()).await;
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
                    let opened_at = conn.info.as_ref().map_or_else(now_ms, |i| i.opened_at);
                    // The status belongs to the project it was reported for
                    let status = conn.info.as_ref().filter(|i| i.project_id == project_id).and_then(|i| i.status.clone());
                    conn.info = Some(SessionInfo {
                        connection_id: conn_id,
                        instance_name: text(&msg, "instanceName").unwrap_or(instance_id).to_string(),
                        instance_id: instance_id.to_string(),
                        role: text(&msg, "role").unwrap_or("control").to_string(),
                        project_id: project_id.clone(),
                        project_name,
                        page_id: text(&msg, "pageId").map(str::to_string),
                        ip: conn.ip.clone(),
                        opened_at,
                        client: text(&msg, "client").map(str::to_string),
                        status,
                    });
                }
                if kind == "session:join" {
                    let conns = self.conns.lock().await;
                    if let Some(conn) = conns.get(&conn_id) {
                        let clients = clients(&sorted(&conns), project_id.as_deref());
                        let _ = conn.tx.send(encode(&ServerMessage::Joined { instance_id, clients }));
                    }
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
                let is_projector = {
                    let mut conns = self.conns.lock().await;
                    let Some(info) = conns.get_mut(&conn_id).and_then(|c| c.info.as_mut()) else { return };
                    info.status = Some(status);
                    info.role == "projector"
                };
                // The projector menu of every window shows what a projector does
                if is_projector {
                    self.broadcast_network().await;
                } else {
                    self.broadcast_clients().await;
                }
            }
            "clients:list" => {
                let conns = self.conns.lock().await;
                if let Some(conn) = conns.get(&conn_id) {
                    let clients = clients(&sorted(&conns), text(&msg, "projectId"));
                    let _ = conn.tx.send(encode(&ServerMessage::Clients { clients }));
                }
            }
            // Remote control and style overrides: to one instance, or to all sessions of a project
            "control:command" | "control:style" | "control:switchProject" | "control:page" | "control:projector" => {
                let target = msg.remove("targetInstanceId");
                let targets = msg.remove("targetInstanceIds");
                let send_to_all = msg.remove("sendToAll").and_then(|v| v.as_bool()).unwrap_or(false);
                let mut ids: Vec<&str> = target.as_ref().and_then(Value::as_str).into_iter().collect();
                if ids.is_empty() {
                    ids.extend(targets.as_ref().and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str));
                }
                let message = encode(&msg);
                if send_to_all || ids.is_empty() {
                    self.send_to_project(text(&msg, "projectId"), conn_id, &message).await;
                } else {
                    for id in ids {
                        self.send_encoded(id, &message).await;
                    }
                }
            }
            // Remotes of earlier versions ask a window for its style this way
            "client:state:request" => {
                let Some(target) = text(&msg, "targetInstanceId") else { return };
                self.pending_state.lock().await.insert(target.to_string(), conn_id);
                self.send_to_instance(target, &ServerMessage::StateRequest).await;
            }
            "client:state:response" => {
                let Some(instance_id) = text(&msg, "instanceId") else { return };
                let requester = self.pending_state.lock().await.remove(instance_id);
                if let Some(requester) = requester {
                    self.reply(requester, &msg).await;
                }
            }
            _ => {
                self.reply(conn_id, &ServerMessage::Error { message: &format!("Unknown message type: {kind}") }).await;
            }
        }
    }

    async fn reply(&self, conn_id: u64, message: &impl Serialize) {
        if let Some(conn) = self.conns.lock().await.get(&conn_id) {
            let _ = conn.tx.send(encode(message));
        }
    }

    /// Session counts per project (for the project list)
    pub async fn counts_by_project(&self) -> HashMap<String, usize> {
        let mut counts = HashMap::new();
        for project_id in self.conns.lock().await.values().filter_map(|c| c.info.as_ref()?.project_id.as_ref()) {
            *counts.entry(project_id.clone()).or_default() += 1;
        }
        counts
    }
}

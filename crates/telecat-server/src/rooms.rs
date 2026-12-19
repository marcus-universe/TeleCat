//! Real-time project documents (y-protocols sync + awareness, compatible with `y-websocket`).
//! One in-memory room per open project; updates are persisted as they arrive and compacted
//! periodically and when the last peer leaves.

pub use crate::outbox::Outgoing;
use crate::store::Store;
use anyhow::Result;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Mutex;
use yrs::encoding::read::Cursor;
use yrs::sync::{Awareness, Message, MessageReader, SyncMessage};
use yrs::updates::decoder::{Decode, DecoderV1};
use yrs::updates::encoder::Encode;
use yrs::{ClientID, Doc, ReadTxn, StateVector, Transact, Update};

/// Compact after this many incremental updates (keeps load time and table size small)
const COMPACT_EVERY: usize = 400;
/// Keep an idle room in memory this long after the last peer left
const UNLOAD_AFTER: Duration = Duration::from_secs(60);

pub type PeerTx = crate::outbox::Outbox;

struct Peer {
    tx: PeerTx,
    /// Awareness client ids announced over this connection (removed again when it closes)
    clients: HashSet<ClientID>,
}

struct RoomInner {
    awareness: Awareness,
    peers: HashMap<u64, Peer>,
    pending_updates: usize,
    /// Bumped on every join/leave so a scheduled unload can tell whether it is still current
    generation: u64,
}

pub struct Room {
    pub project_id: String,
    inner: Mutex<RoomInner>,
}

#[derive(Clone)]
pub struct Rooms {
    store: Store,
    rooms: Arc<Mutex<HashMap<String, Arc<Room>>>>,
    next_peer: Arc<AtomicU64>,
}

fn encode(msg: &Message) -> Outgoing {
    Outgoing::Binary(msg.encode_v1().into())
}

fn doc_from_stored(state: Option<&[u8]>, updates: &[Vec<u8>]) -> Doc {
    let doc = Doc::new();
    {
        let mut txn = doc.transact_mut();
        for bytes in state.into_iter().chain(updates.iter().map(Vec::as_slice)) {
            match Update::decode_v1(bytes) {
                Ok(update) => {
                    if let Err(e) = txn.apply_update(update) {
                        tracing::warn!("skipping stored update that failed to apply: {e}");
                    }
                }
                Err(e) => tracing::warn!("skipping undecodable stored update: {e}"),
            }
        }
    }
    doc
}

fn full_state(doc: &Doc) -> Vec<u8> {
    doc.transact().encode_state_as_update_v1(&StateVector::default())
}

/// Checks that bytes are a valid Yjs v1 update (used for imports)
pub fn validate_update(bytes: &[u8]) -> bool {
    Update::decode_v1(bytes).is_ok()
}

impl Rooms {
    pub fn new(store: Store) -> Self {
        Rooms { store, rooms: Arc::default(), next_peer: Arc::new(AtomicU64::new(1)) }
    }

    async fn get_or_load(&self, project_id: &str) -> Result<Arc<Room>> {
        let mut rooms = self.rooms.lock().await;
        if let Some(room) = rooms.get(project_id) {
            return Ok(room.clone());
        }
        let stored = self.store.load_doc(project_id).await?;
        let pending_updates = stored.updates.len();
        let doc = doc_from_stored(stored.state.as_deref(), &stored.updates);
        let room = Arc::new(Room {
            project_id: project_id.to_string(),
            inner: Mutex::new(RoomInner {
                awareness: Awareness::new(doc),
                peers: HashMap::new(),
                pending_updates,
                generation: 0,
            }),
        });
        rooms.insert(project_id.to_string(), room.clone());
        Ok(room)
    }

    /// Adds a peer and returns its id. The server opens with SyncStep1 + current awareness.
    pub async fn join(&self, project_id: &str, tx: PeerTx) -> Result<(Arc<Room>, u64)> {
        let room = self.get_or_load(project_id).await?;
        let peer_id = self.next_peer.fetch_add(1, Ordering::Relaxed);
        let mut inner = room.inner.lock().await;
        let sv = inner.awareness.doc().transact().state_vector();
        let _ = tx.send(encode(&Message::Sync(SyncMessage::SyncStep1(sv))));
        if let Ok(update) = inner.awareness.update() {
            if !update.clients.is_empty() {
                let _ = tx.send(encode(&Message::Awareness(update)));
            }
        }
        inner.peers.insert(peer_id, Peer { tx, clients: HashSet::new() });
        inner.generation += 1;
        drop(inner);
        Ok((room, peer_id))
    }

    /// Handles one binary frame (may contain several y-protocol messages)
    pub async fn handle(&self, room: &Arc<Room>, peer_id: u64, data: &[u8]) -> Result<()> {
        let mut decoder = DecoderV1::new(Cursor::new(data));
        // A frame may pack several messages; stop at the end of the buffer (or at garbage)
        let messages: Vec<Message> = MessageReader::new(&mut decoder).map_while(Result::ok).collect();
        let mut inner = room.inner.lock().await;
        for msg in messages {
            match msg {
                Message::Sync(SyncMessage::SyncStep1(sv)) => {
                    let update = inner.awareness.doc().transact().encode_state_as_update_v1(&sv);
                    inner.send_to(peer_id, encode(&Message::Sync(SyncMessage::SyncStep2(update))));
                }
                Message::Sync(SyncMessage::SyncStep2(update) | SyncMessage::Update(update)) => {
                    let decoded = match Update::decode_v1(&update) {
                        Ok(decoded) => decoded,
                        Err(e) => {
                            tracing::warn!("rejecting undecodable update from peer {peer_id}: {e}");
                            continue;
                        }
                    };
                    {
                        let doc = inner.awareness.doc();
                        let mut txn = doc.transact_mut();
                        if let Err(e) = txn.apply_update(decoded) {
                            tracing::warn!("update from peer {peer_id} failed to apply: {e}");
                            continue;
                        }
                    }
                    // The others first, they do not have to wait for the disk
                    inner.broadcast_except(peer_id, &encode(&Message::Sync(SyncMessage::Update(update.clone()))));
                    // Counted even if it could not be written: compacting stores the whole document
                    inner.pending_updates += 1;
                    if let Err(e) = self.store.append_update(&room.project_id, &update).await {
                        tracing::error!("storing an update of {} failed: {e:#}", room.project_id);
                    }
                    if inner.pending_updates >= COMPACT_EVERY {
                        let state = full_state(inner.awareness.doc());
                        self.store.compact(&room.project_id, &state).await?;
                        inner.pending_updates = 0;
                    }
                }
                Message::Awareness(update) => {
                    if let Some(peer) = inner.peers.get_mut(&peer_id) {
                        for (client, entry) in &update.clients {
                            if &*entry.json == "null" {
                                peer.clients.remove(client);
                            } else {
                                peer.clients.insert(*client);
                            }
                        }
                    }
                    let raw = encode(&Message::Awareness(update.clone()));
                    if let Err(e) = inner.awareness.apply_update(update) {
                        tracing::debug!("awareness update rejected: {e}");
                        continue;
                    }
                    inner.broadcast_except(peer_id, &raw);
                }
                Message::AwarenessQuery => {
                    if let Ok(update) = inner.awareness.update() {
                        inner.send_to(peer_id, encode(&Message::Awareness(update)));
                    }
                }
                Message::Auth(_) | Message::Custom(_, _) => {}
            }
        }
        Ok(())
    }

    /// Removes a peer, tells the others its cursors/positions are gone and schedules unloading
    pub async fn leave(&self, room: &Arc<Room>, peer_id: u64) {
        let generation = {
            let mut inner = room.inner.lock().await;
            if let Some(peer) = inner.peers.remove(&peer_id) {
                let ids: Vec<ClientID> = peer.clients.into_iter().collect();
                for id in &ids {
                    inner.awareness.remove_state(*id);
                }
                if let Ok(update) = inner.awareness.update_with_clients(ids.iter().copied()) {
                    if !update.clients.is_empty() {
                        inner.broadcast_except(peer_id, &encode(&Message::Awareness(update)));
                    }
                }
            }
            inner.generation += 1;
            if !inner.peers.is_empty() {
                return;
            }
            inner.generation
        };
        let rooms = self.clone();
        let room = room.clone();
        tokio::spawn(async move {
            tokio::time::sleep(UNLOAD_AFTER).await;
            rooms.unload_if_idle(&room, generation).await;
        });
    }

    async fn unload_if_idle(&self, room: &Arc<Room>, generation: u64) {
        let mut rooms = self.rooms.lock().await;
        let inner = room.inner.lock().await;
        if inner.generation != generation || !inner.peers.is_empty() {
            return;
        }
        if inner.pending_updates > 0 {
            let state = full_state(inner.awareness.doc());
            if let Err(e) = self.store.compact(&room.project_id, &state).await {
                tracing::error!("compacting {} failed: {e}", room.project_id);
                return;
            }
        }
        // The project may have been closed and opened again since: never drop the newer room
        if rooms.get(&room.project_id).is_some_and(|current| Arc::ptr_eq(current, room)) {
            rooms.remove(&room.project_id);
        }
        tracing::debug!("unloaded project {}", room.project_id);
    }

    /// Full document state (from memory if open, otherwise from storage)
    pub async fn encode_state(&self, project_id: &str) -> Result<Vec<u8>> {
        // Own statement: inside `if let` the lock on all rooms would be held while encoding
        let open = self.rooms.lock().await.get(project_id).cloned();
        if let Some(room) = open {
            let inner = room.inner.lock().await;
            return Ok(full_state(inner.awareness.doc()));
        }
        let stored = self.store.load_doc(project_id).await?;
        Ok(full_state(&doc_from_stored(stored.state.as_deref(), &stored.updates)))
    }

    /// Disconnects everyone from a project (e.g. after it was deleted) and drops the room
    pub async fn close(&self, project_id: &str) {
        let closed = self.rooms.lock().await.remove(project_id);
        if let Some(room) = closed {
            let mut inner = room.inner.lock().await;
            for peer in inner.peers.values() {
                let _ = peer.tx.send(Outgoing::Close);
            }
            inner.peers.clear();
            // Deleted: the scheduled unload has nothing left to persist
            inner.pending_updates = 0;
            inner.generation += 1;
        }
    }

    /// Compacts all open rooms (graceful shutdown)
    pub async fn flush(&self) {
        let rooms: Vec<Arc<Room>> = self.rooms.lock().await.values().cloned().collect();
        for room in rooms {
            let mut inner = room.inner.lock().await;
            if inner.pending_updates > 0 {
                let state = full_state(inner.awareness.doc());
                if self.store.compact(&room.project_id, &state).await.is_ok() {
                    inner.pending_updates = 0;
                }
            }
        }
    }

    /// Number of live document connections per project (for the project list)
    pub async fn peer_counts(&self) -> HashMap<String, usize> {
        let rooms: Vec<Arc<Room>> = self.rooms.lock().await.values().cloned().collect();
        let mut counts = HashMap::new();
        for room in rooms {
            let n = room.inner.lock().await.peers.len();
            if n > 0 {
                counts.insert(room.project_id.clone(), n);
            }
        }
        counts
    }
}

impl RoomInner {
    fn send_to(&self, peer_id: u64, msg: Outgoing) {
        if let Some(peer) = self.peers.get(&peer_id) {
            let _ = peer.tx.send(msg);
        }
    }

    fn broadcast_except(&self, sender: u64, msg: &Outgoing) {
        for (id, peer) in &self.peers {
            if *id != sender {
                let _ = peer.tx.send(msg.clone());
            }
        }
    }
}

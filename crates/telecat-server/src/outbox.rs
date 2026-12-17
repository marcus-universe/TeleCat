//! Per-connection send queue with an upper bound.
//!
//! A peer that stops reading (frozen tab, dead Wi-Fi, suspended laptop) would otherwise let its
//! queue grow without limit while others keep scrolling/typing. Once the queue holds too much,
//! the connection is closed instead; the client reconnects and resyncs (Yjs makes that lossless).

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use tokio::sync::{mpsc, Notify};

/// Queued bytes per connection before it is dropped
const MAX_QUEUED_BYTES: usize = 32 * 1024 * 1024;
/// Queued messages per connection before it is dropped (~5 min of 20 Hz scroll updates)
const MAX_QUEUED_MESSAGES: usize = 6000;

pub enum Outgoing {
    Binary(Vec<u8>),
    Close,
}

struct Shared {
    bytes: AtomicUsize,
    messages: AtomicUsize,
    overflow: Notify,
}

#[derive(Clone)]
pub struct Outbox {
    tx: mpsc::UnboundedSender<Outgoing>,
    shared: Arc<Shared>,
}

pub struct Inbox {
    rx: mpsc::UnboundedReceiver<Outgoing>,
    shared: Arc<Shared>,
}

pub fn channel() -> (Outbox, Inbox) {
    let (tx, rx) = mpsc::unbounded_channel();
    let shared = Arc::new(Shared { bytes: AtomicUsize::new(0), messages: AtomicUsize::new(0), overflow: Notify::new() });
    (Outbox { tx, shared: shared.clone() }, Inbox { rx, shared })
}

impl Outbox {
    /// Queues a message; returns false if the connection is gone or was dropped for overflowing
    pub fn send(&self, msg: Outgoing) -> bool {
        if let Outgoing::Binary(data) = &msg {
            let len = data.len();
            let bytes = self.shared.bytes.fetch_add(len, Ordering::AcqRel) + len;
            let messages = self.shared.messages.fetch_add(1, Ordering::AcqRel) + 1;
            if bytes > MAX_QUEUED_BYTES || messages > MAX_QUEUED_MESSAGES {
                self.shared.bytes.fetch_sub(len, Ordering::AcqRel);
                self.shared.messages.fetch_sub(1, Ordering::AcqRel);
                self.shared.overflow.notify_one();
                return false;
            }
        }
        self.tx.send(msg).is_ok()
    }
}

impl Inbox {
    pub async fn recv(&mut self) -> Option<Outgoing> {
        let msg = self.rx.recv().await;
        if let Some(Outgoing::Binary(data)) = &msg {
            self.shared.bytes.fetch_sub(data.len(), Ordering::AcqRel);
            self.shared.messages.fetch_sub(1, Ordering::AcqRel);
        }
        msg
    }

    /// Signal that fires once a sender hit the queue limit (the reader is too slow / gone)
    pub fn overflow(&self) -> Overflow {
        Overflow(self.shared.clone())
    }
}

pub struct Overflow(Arc<Shared>);

impl Overflow {
    pub async fn wait(&self) {
        self.0.overflow.notified().await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn overflow_signals_and_rejects() {
        let (tx, mut rx) = channel();
        for _ in 0..MAX_QUEUED_MESSAGES {
            assert!(tx.send(Outgoing::Binary(vec![1])));
        }
        assert!(!tx.send(Outgoing::Binary(vec![1])));
        tokio::time::timeout(std::time::Duration::from_millis(100), rx.overflow().wait()).await.expect("overflow signalled");
        // Draining frees room again
        rx.recv().await;
        assert!(tx.send(Outgoing::Binary(vec![1])));
        // Close always goes through
        assert!(tx.send(Outgoing::Close));
    }
}

//! TeleCat sync server.
//!
//! The same code runs as the Docker binary (Postgres, serves the web UI) and embedded in the
//! desktop app (SQLite, always on 127.0.0.1, optionally shared to the LAN with mDNS).

pub mod auth;
pub mod discovery;
mod http;
pub mod osc;
pub mod outbox;
pub mod rooms;
pub mod sessions;
pub mod store;

use anyhow::{Context, Result};
use axum::Router;
use serde::Serialize;
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::Arc;
use tokio::net::TcpListener;
use tokio::sync::{oneshot, watch, Mutex, RwLock};

pub use discovery::DiscoveredServer;
use osc::Osc;
pub use osc::{OscConfig, OscStatus};
use rooms::Rooms;
use sessions::Sessions;
use store::Store;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
pub const MDNS_SERVICE: &str = "_telecat._tcp.local.";

pub struct ServerConfig {
    /// `sqlite://…` or `postgres://…`
    pub database_url: String,
    /// Directory with the built web UI (index.html); served with SPA fallback when set
    pub static_dir: Option<PathBuf>,
    /// Display name shown in other clients' server lists
    pub name: String,
    /// Plain password from the environment (Docker). Overrides a stored password.
    pub password: Option<String>,
    /// Requests from 127.0.0.1/::1 skip the password (embedded desktop server)
    pub trust_loopback: bool,
}

pub struct AppState {
    pub store: Store,
    pub rooms: Rooms,
    pub sessions: Sessions,
    pub password_hash: RwLock<Option<String>>,
    pub static_dir: Option<PathBuf>,
    pub server_id: String,
    pub name: RwLock<String>,
    pub trust_loopback: bool,
    /// Incremented when LAN sharing stops: LAN websocket peers disconnect
    pub lan_epoch: watch::Sender<u64>,
    lan_port: RwLock<Option<u16>>,
    pub osc: Osc,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerInfo {
    /// Always "TeleCat" (discovery fingerprint)
    pub name: &'static str,
    pub version: &'static str,
    pub server_id: String,
    pub server_name: String,
    pub auth: bool,
    pub shared: bool,
    pub lan_port: Option<u16>,
    pub addresses: Vec<String>,
}

impl AppState {
    pub async fn is_authorized(&self, addr: &SocketAddr, token: Option<String>) -> bool {
        if self.password_hash.read().await.is_none() {
            return true;
        }
        if self.trust_loopback && addr.ip().to_canonical().is_loopback() {
            return true;
        }
        match token.filter(|t| !t.is_empty()) {
            Some(token) => self.store.token_exists(&auth::token_hash(&token)).await.unwrap_or(false),
            None => false,
        }
    }

    pub async fn info(&self) -> ServerInfo {
        let lan_port = *self.lan_port.read().await;
        ServerInfo {
            name: "TeleCat",
            version: VERSION,
            server_id: self.server_id.clone(),
            server_name: self.name.read().await.clone(),
            auth: self.password_hash.read().await.is_some(),
            shared: lan_port.is_some(),
            lan_port,
            addresses: discovery::lan_addresses().iter().map(IpAddr::to_string).collect(),
        }
    }
}

struct LanListener {
    shutdown: oneshot::Sender<()>,
    mdns: Option<mdns_sd::ServiceDaemon>,
}

/// Handle to a running server
pub struct TelecatServer {
    pub state: Arc<AppState>,
    lan: Mutex<Option<LanListener>>,
}

impl TelecatServer {
    pub async fn new(config: ServerConfig) -> Result<Arc<Self>> {
        let store = Store::connect(&config.database_url).await?;
        let server_id = match store.get_setting("server_id").await? {
            Some(id) => id,
            None => {
                let id = uuid::Uuid::new_v4().to_string();
                store.set_setting("server_id", Some(&id)).await?;
                id
            }
        };
        let password_hash = match config.password.as_deref().filter(|p| !p.is_empty()) {
            Some(password) => Some(auth::hash_password(password)?),
            None => auth::load_password_hash(&store).await?,
        };
        let name = match store.get_setting("server_name").await? {
            Some(name) if config.password.is_none() && !name.is_empty() => name,
            _ => config.name.clone(),
        };
        let state = Arc::new(AppState {
            rooms: Rooms::new(store.clone()),
            sessions: Sessions::new(store.clone()),
            store,
            password_hash: RwLock::new(password_hash),
            static_dir: config.static_dir,
            server_id,
            name: RwLock::new(name),
            trust_loopback: config.trust_loopback,
            lan_epoch: watch::channel(0).0,
            lan_port: RwLock::new(None),
            osc: Osc::default(),
        });
        Ok(Arc::new(TelecatServer { state, lan: Mutex::new(None) }))
    }

    pub fn router(&self) -> Router {
        http::router(self.state.clone())
    }

    /// Binds a listener for [`Self::serve`] and returns it with its actual address (port 0 = any free port)
    pub async fn bind(&self, addr: SocketAddr) -> Result<(TcpListener, SocketAddr)> {
        let listener = TcpListener::bind(addr).await.with_context(|| format!("binding {addr}"))?;
        let local = listener.local_addr()?;
        Ok((listener, local))
    }

    /// Serves until `shutdown` completes
    pub async fn serve(&self, listener: TcpListener, shutdown: impl std::future::Future<Output = ()> + Send + 'static) -> Result<()> {
        let app = self.router().into_make_service_with_connect_info::<SocketAddr>();
        axum::serve(listener, app).with_graceful_shutdown(shutdown).await?;
        Ok(())
    }

    /// Shares this server in the LAN (0.0.0.0:`port`) and announces it via mDNS, or stops sharing
    pub async fn set_shared(self: &Arc<Self>, enabled: bool, port: u16) -> Result<ServerInfo> {
        let mut lan = self.lan.lock().await;
        if let Some(current) = lan.take() {
            let _ = current.shutdown.send(());
            if let Some(mdns) = current.mdns {
                let _ = mdns.shutdown();
            }
            *self.state.lan_port.write().await = None;
            self.state.lan_epoch.send_modify(|epoch| *epoch += 1);
        }
        if enabled {
            // Preferred port first; if another program holds it, the next free one (mDNS announces it)
            let mut attempt = None;
            for candidate in port..port.saturating_add(10) {
                match self.bind(SocketAddr::from(([0, 0, 0, 0], candidate))).await {
                    Ok(bound) => {
                        attempt = Some(Ok(bound));
                        break;
                    }
                    Err(e) => {
                        tracing::warn!("LAN port {candidate} unavailable: {e:#}");
                        attempt.get_or_insert(Err(e));
                    }
                }
            }
            let (listener, bound) = attempt.unwrap_or_else(|| Err(anyhow::anyhow!("no LAN port available")))?;
            let (tx, rx) = oneshot::channel::<()>();
            let server = self.clone();
            tokio::spawn(async move {
                if let Err(e) = server.serve(listener, async { let _ = rx.await; }).await {
                    tracing::error!("LAN listener stopped: {e:#}");
                }
            });
            *self.state.lan_port.write().await = Some(bound.port());
            let name = self.state.name.read().await.clone();
            let auth = self.state.password_hash.read().await.is_some();
            let mdns = discovery::announce(&self.state.server_id, &name, bound.port(), auth)
                .map_err(|e| tracing::warn!("mDNS announcement failed (server still reachable): {e:#}"))
                .ok();
            *lan = Some(LanListener { shutdown: tx, mdns });
        }
        drop(lan);
        Ok(self.state.info().await)
    }

    /// Switches OSC on or off, or changes its ports
    pub async fn set_osc(&self, config: OscConfig) -> Result<()> {
        self.state.osc.apply(&self.state, config).await
    }

    pub async fn osc_status(&self) -> OscStatus {
        self.state.osc.status(&self.state.sessions).await
    }

    /// Sets/clears the password (desktop UI); invalidates all issued tokens
    pub async fn set_password(&self, password: Option<&str>) -> Result<()> {
        let hash = match password.filter(|p| !p.is_empty()) {
            Some(p) => Some(auth::hash_password(p)?),
            None => None,
        };
        auth::save_password_hash(&self.state.store, hash.as_deref()).await?;
        *self.state.password_hash.write().await = hash;
        Ok(())
    }

    pub async fn set_name(&self, name: &str) -> Result<()> {
        let name = name.trim();
        self.state.store.set_setting("server_name", Some(name)).await?;
        *self.state.name.write().await = name.to_string();
        Ok(())
    }

    pub async fn info(&self) -> ServerInfo {
        self.state.info().await
    }

    /// Persists all open documents (call before exit)
    pub async fn flush(&self) {
        self.state.rooms.flush().await;
    }
}

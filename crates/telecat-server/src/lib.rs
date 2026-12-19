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
pub mod web_ui;

use anyhow::{Context, Result};
use axum::Router;
use serde::Serialize;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::{oneshot, watch, Mutex, RwLock};

pub use discovery::DiscoveredServer;
use osc::Osc;
pub use osc::{OscConfig, OscStatus};
use rooms::Rooms;
use sessions::Sessions;
use store::Store;
pub use web_ui::WebUi;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
pub const MDNS_SERVICE: &str = "_telecat._tcp.local.";

pub struct ServerConfig {
    /// `sqlite://…` or `postgres://…`
    pub database_url: String,
    /// Pages for browsers; without them the server only answers the API
    pub web_ui: Option<WebUi>,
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
    pub web_ui: Option<WebUi>,
    pub server_id: String,
    pub name: RwLock<String>,
    pub trust_loopback: bool,
    /// Incremented when LAN sharing stops: LAN websocket peers disconnect
    pub lan_epoch: watch::Sender<u64>,
    lan_port: RwLock<Option<u16>>,
    local_host: RwLock<Option<String>>,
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
    /// `telecat1234.local` while it is announced via mDNS
    pub local_host: Option<String>,
    pub addresses: Vec<String>,
}

impl AppState {
    pub async fn is_authorized(&self, addr: &SocketAddr, token: Option<&str>) -> bool {
        if self.password_hash.read().await.is_none() {
            return true;
        }
        if self.trust_loopback && addr.ip().to_canonical().is_loopback() {
            return true;
        }
        match token.filter(|t| !t.is_empty()) {
            Some(token) => self.store.token_exists(&auth::token_hash(token)).await.unwrap_or(false),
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
            local_host: self.local_host.read().await.clone(),
            addresses: discovery::lan_addresses().iter().map(IpAddr::to_string).collect(),
        }
    }
}

struct LanListener {
    shutdown: oneshot::Sender<()>,
    task: tokio::task::JoinHandle<()>,
}

/// Handle to a running server
pub struct TelecatServer {
    pub state: Arc<AppState>,
    lan: Mutex<Option<LanListener>>,
    mdns: Mutex<Option<mdns_sd::ServiceDaemon>>,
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
            web_ui: config.web_ui,
            server_id,
            name: RwLock::new(name),
            trust_loopback: config.trust_loopback,
            lan_epoch: watch::channel(0).0,
            lan_port: RwLock::new(None),
            local_host: RwLock::new(None),
            osc: Osc::default(),
        });
        Ok(Arc::new(TelecatServer { state, lan: Mutex::new(None), mdns: Mutex::new(None) }))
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
            self.stop_announcing().await;
            let _ = current.shutdown.send(());
            *self.state.lan_port.write().await = None;
            self.state.lan_epoch.send_modify(|epoch| *epoch += 1);
            // Frees the port, which may be opened again right away
            let abort = current.task.abort_handle();
            if tokio::time::timeout(Duration::from_secs(2), current.task).await.is_err() {
                abort.abort();
            }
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
            let task = tokio::spawn(async move {
                if let Err(e) = server.serve(listener, async { let _ = rx.await; }).await {
                    tracing::error!("LAN listener stopped: {e:#}");
                }
            });
            *self.state.lan_port.write().await = Some(bound.port());
            *lan = Some(LanListener { shutdown: tx, task });
            self.announce(bound.port()).await;
        }
        drop(lan);
        Ok(self.state.info().await)
    }

    /// Announces the server via mDNS with its current name and id (replaces an earlier announcement)
    pub async fn announce(&self, port: u16) {
        self.stop_announcing().await;
        let state = &self.state;
        let name = state.name.read().await.clone();
        let auth = state.password_hash.read().await.is_some();
        let announced = async {
            let id = self.local_id().await?;
            let daemon = discovery::announce(&state.server_id, &name, &id, port, auth)?;
            anyhow::Ok((daemon, discovery::local_host(&id)))
        };
        match announced.await {
            Ok((daemon, host)) => {
                *self.mdns.lock().await = Some(daemon);
                *state.local_host.write().await = Some(host);
            }
            Err(e) => tracing::warn!("mDNS announcement failed (server still reachable): {e:#}"),
        }
    }

    async fn stop_announcing(&self) {
        *self.state.local_host.write().await = None;
        if let Some(daemon) = self.mdns.lock().await.take() {
            let _ = daemon.shutdown();
        }
    }

    /// Id in `telecat<id>.local`; the first time a random one that nobody else in the LAN uses
    async fn local_id(&self) -> Result<String> {
        if let Some(id) = self.state.store.get_setting("local_id").await?.filter(|id| discovery::is_local_id(id)) {
            return Ok(id);
        }
        let used = discovery::used_local_ids(Duration::from_millis(1000), &self.state.server_id).await;
        let id = discovery::random_local_id(&used);
        self.set_local_id(&id).await?;
        Ok(id)
    }

    /// Takes effect with the next announcement
    pub async fn set_local_id(&self, id: &str) -> Result<()> {
        anyhow::ensure!(discovery::is_local_id(id), "the id needs four digits");
        self.state.store.set_setting("local_id", Some(id)).await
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

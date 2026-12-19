//! Embedded TeleCat sync server: always on 127.0.0.1 for this app, optionally shared to the LAN.

use serde::Deserialize;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use telecat_server::discovery::UsedLocalId;
use telecat_server::web_ui::{Asset, WebUi};
use telecat_server::{discovery, osc, DiscoveredServer, OscConfig, OscStatus, ServerConfig, ServerInfo, TelecatServer};
use tokio::sync::OnceCell;

/// Preferred local port; a free one is used when it is taken (e.g. a second app instance)
const LOCAL_PORT: u16 = 4010;
/// Default port for sharing in the LAN (same as the Docker server, so scans find both)
const LAN_PORT: u16 = 4000;

#[derive(Default)]
pub struct EmbeddedServer {
    server: OnceCell<Arc<TelecatServer>>,
    local_port: OnceCell<u16>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddedInfo {
    #[serde(flatten)]
    info: ServerInfo,
    local_url: String,
    /// Port chosen for sharing; `lanPort` differs when another program holds it
    share_port: u16,
}

impl EmbeddedServer {
    async fn get(&self) -> Result<&Arc<TelecatServer>, String> {
        // The server starts during setup; wait briefly if the UI asks very early
        for _ in 0..100 {
            if let Some(server) = self.server.get() {
                return Ok(server);
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        Err("sync server not running".into())
    }

    async fn info(&self) -> Result<EmbeddedInfo, String> {
        let server = self.get().await?;
        let port = *self.local_port.get().ok_or("sync server not running")?;
        Ok(EmbeddedInfo {
            info: server.info().await,
            local_url: format!("http://127.0.0.1:{port}"),
            share_port: share_port(server).await,
        })
    }

    /// Persist open documents (async variant of `flush_blocking`)
    pub async fn flush(&self) {
        if let Some(server) = self.server.get() {
            server.flush().await;
        }
    }
}

async fn share_port(server: &TelecatServer) -> u16 {
    let stored = server.state.store.get_setting("lan_port").await.ok().flatten();
    stored.and_then(|p| p.parse().ok()).filter(|p| *p != 0).unwrap_or(LAN_PORT)
}

fn host_name() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "TeleCat".into())
}

/// The pages other devices open in their browser: the same ones this app shows
fn web_ui(app: &AppHandle) -> WebUi {
    // `tauri dev` builds no pages into the app, they come from the dev server
    if let Some(url) = app.config().build.dev_url.as_ref().filter(|_| tauri::is_dev()) {
        return WebUi::DevServer(url.to_string());
    }
    let assets = app.asset_resolver();
    WebUi::Embedded(Arc::new(move |path| {
        let asset = assets.get(path.to_string())?;
        Some(Asset { bytes: asset.bytes, mime_type: asset.mime_type })
    }))
}

/// Starts the embedded server (called from setup)
pub fn start(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = start_inner(&app).await {
            eprintln!("[telecat] sync server failed to start: {e:#}");
        }
    });
}

async fn start_inner(app: &AppHandle) -> anyhow::Result<()> {
    let dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&dir)?;
    let db = dir.join("telecat-sync.sqlite");
    let server = TelecatServer::new(ServerConfig {
        database_url: format!("sqlite:{}", db.to_string_lossy().replace('\\', "/")),
        web_ui: Some(web_ui(app)),
        name: host_name(),
        password: None,
        trust_loopback: true,
    })
    .await?;

    let (listener, bound) = match server.bind(SocketAddr::from(([127, 0, 0, 1], LOCAL_PORT))).await {
        Ok(bound) => bound,
        Err(_) => server.bind(SocketAddr::from(([127, 0, 0, 1], 0))).await?,
    };
    let state = app.state::<EmbeddedServer>();
    let _ = state.local_port.set(bound.port());
    let _ = state.server.set(server.clone());

    // Restore LAN sharing from the last session
    if server.state.store.get_setting("lan_shared").await?.as_deref() == Some("1") {
        if let Err(e) = server.set_shared(true, share_port(&server).await).await {
            eprintln!("[telecat] could not restore LAN sharing: {e:#}");
        }
    }

    let osc = stored_osc(&server).await?;
    if osc.enabled {
        // The reason (e.g. port taken) is shown in the settings
        if let Err(e) = server.set_osc(osc).await {
            eprintln!("[telecat] could not start OSC: {e:#}");
        }
    }

    server.serve(listener, std::future::pending()).await
}

async fn stored_osc(server: &TelecatServer) -> anyhow::Result<OscConfig> {
    let store = &server.state.store;
    Ok(OscConfig {
        enabled: store.get_setting("osc_enabled").await?.as_deref() == Some("1"),
        port: store.get_setting("osc_port").await?.and_then(|p| p.parse().ok()).unwrap_or(osc::DEFAULT_PORT),
        feedback: store.get_setting("osc_feedback").await?.filter(|f| !f.is_empty()),
    })
}

/// Persist open documents before the app exits
pub fn flush_blocking(app: &AppHandle) {
    let state = app.state::<EmbeddedServer>();
    if let Some(server) = state.server.get() {
        tauri::async_runtime::block_on(server.flush());
    }
}

#[tauri::command]
pub async fn server_info(state: State<'_, EmbeddedServer>) -> Result<EmbeddedInfo, String> {
    state.info().await
}

#[tauri::command]
pub async fn server_set_shared(state: State<'_, EmbeddedServer>, enabled: bool) -> Result<EmbeddedInfo, String> {
    let server = state.get().await?;
    server.set_shared(enabled, share_port(server).await).await.map_err(|e| format!("{e:#}"))?;
    server
        .state
        .store
        .set_setting("lan_shared", Some(if enabled { "1" } else { "0" }))
        .await
        .map_err(|e| e.to_string())?;
    state.info().await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerSettings {
    name: Option<String>,
    /// Some("") removes the password, None leaves it unchanged
    password: Option<String>,
    /// Port for sharing in the LAN
    port: Option<u16>,
    /// Four digits for `telecat<id>.local`
    local_id: Option<String>,
}

#[tauri::command]
pub async fn server_configure(state: State<'_, EmbeddedServer>, settings: ServerSettings) -> Result<EmbeddedInfo, String> {
    let server = state.get().await?;
    if let Some(name) = settings.name.as_deref().filter(|n| !n.trim().is_empty()) {
        server.set_name(name).await.map_err(|e| e.to_string())?;
    }
    if let Some(password) = settings.password.as_deref() {
        server.set_password(Some(password).filter(|p| !p.is_empty())).await.map_err(|e| e.to_string())?;
    }
    if let Some(id) = settings.local_id.as_deref() {
        server.set_local_id(id).await.map_err(|e| e.to_string())?;
    }
    if let Some(port) = settings.port {
        if port == 0 {
            return Err("invalid port".into());
        }
        server.state.store.set_setting("lan_port", Some(&port.to_string())).await.map_err(|e| e.to_string())?;
    }
    if let Some(port) = server.info().await.lan_port {
        if settings.password.is_some() || settings.port.is_some() {
            // Also disconnects everyone who is connected over the network
            server.set_shared(true, share_port(server).await).await.map_err(|e| format!("{e:#}"))?;
        } else {
            server.announce(port).await;
        }
    }
    state.info().await
}

/// Ids of `telecat<id>.local` that other servers in the LAN use right now
#[tauri::command]
pub async fn used_local_ids(state: State<'_, EmbeddedServer>) -> Result<Vec<UsedLocalId>, String> {
    let server = state.get().await?;
    Ok(discovery::used_local_ids(Duration::from_millis(1500), &server.state.server_id).await)
}

#[tauri::command]
pub async fn osc_status(state: State<'_, EmbeddedServer>) -> Result<OscStatus, String> {
    let server = state.get().await?;
    let mut status = server.osc_status().await;
    if !status.enabled {
        // Switched off: show the ports it would use
        let stored = stored_osc(server).await.map_err(|e| e.to_string())?;
        status.port = stored.port;
        status.feedback = stored.feedback;
    }
    Ok(status)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OscSettings {
    enabled: bool,
    port: u16,
    feedback: Option<String>,
}

/// Stores and applies the OSC settings. Problems are part of the returned status.
#[tauri::command]
pub async fn osc_configure(state: State<'_, EmbeddedServer>, settings: OscSettings) -> Result<OscStatus, String> {
    let server = state.get().await?;
    let config = OscConfig {
        enabled: settings.enabled,
        port: if settings.port == 0 { osc::DEFAULT_PORT } else { settings.port },
        feedback: settings.feedback.map(|f| f.trim().to_string()).filter(|f| !f.is_empty()),
    };
    let port = config.port.to_string();
    for (key, value) in [
        ("osc_enabled", if config.enabled { "1" } else { "0" }),
        ("osc_port", port.as_str()),
        ("osc_feedback", config.feedback.as_deref().unwrap_or_default()),
    ] {
        server.state.store.set_setting(key, Some(value)).await.map_err(|e| e.to_string())?;
    }
    let _ = server.set_osc(config).await;
    Ok(server.osc_status().await)
}

#[tauri::command]
pub async fn discover_servers(state: State<'_, EmbeddedServer>, timeout_ms: Option<u64>, ports: Option<Vec<u16>>) -> Result<Vec<DiscoveredServer>, String> {
    let own = state.get().await.ok().map(|s| s.state.server_id.clone());
    let ports = ports.filter(|p| !p.is_empty()).unwrap_or_else(|| vec![LAN_PORT]);
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(2500).clamp(500, 10_000));
    Ok(discovery::discover(timeout, &ports, own.as_deref()).await)
}

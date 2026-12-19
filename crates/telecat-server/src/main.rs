//! Standalone TeleCat sync server (Docker / development).
//!
//! Environment:
//! - `DATABASE_URL`      postgres://… or sqlite://… (default: sqlite://data/telecat.sqlite)
//! - `TELECAT_PORT`      listen port (default 4000), `TELECAT_HOST` (default 0.0.0.0)
//! - `TELECAT_STATIC_DIR` built web UI to serve (optional)
//! - `TELECAT_NAME`      name shown in other clients (default "TeleCat Server")
//! - `TELECAT_PASSWORD`  optional password
//! - `TELECAT_MDNS`      "1" to announce via mDNS (needs host networking in Docker)
//! - `TELECAT_LOCAL_ID`  four digits: with mDNS the server is also reachable as telecat<id>.local
//!   (default: a random id, kept in the database)
//! - `TELECAT_OSC_PORT`  UDP port for OSC control (off when not set)
//! - `TELECAT_OSC_FEEDBACK` host:port that receives the prompter state via OSC (optional)

use std::net::SocketAddr;
use telecat_server::{OscConfig, ServerConfig, TelecatServer, WebUi};

fn env(key: &str) -> Option<String> {
    std::env::var(key).ok().filter(|v| !v.trim().is_empty())
}

/// `telecat-server healthcheck`: exit 0 if the local server answers /api/health (Docker HEALTHCHECK
/// in a scratch image without curl)
async fn healthcheck() -> ! {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let port: u16 = env("TELECAT_PORT").and_then(|p| p.parse().ok()).unwrap_or(4000);
    let ok = async {
        let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.ok()?;
        stream.write_all(b"GET /api/health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n").await.ok()?;
        let mut buf = [0u8; 12];
        stream.read_exact(&mut buf).await.ok()?;
        Some(buf.ends_with(b"200"))
    };
    let healthy = tokio::time::timeout(std::time::Duration::from_secs(3), ok).await.ok().flatten().unwrap_or(false);
    std::process::exit(if healthy { 0 } else { 1 });
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    if std::env::args().nth(1).as_deref() == Some("healthcheck") {
        healthcheck().await;
    }

    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();

    let database_url = env("DATABASE_URL").unwrap_or_else(|| {
        std::fs::create_dir_all("data").ok();
        "sqlite://data/telecat.sqlite".into()
    });
    let port: u16 = env("TELECAT_PORT").and_then(|p| p.parse().ok()).unwrap_or(4000);
    let host = env("TELECAT_HOST").unwrap_or_else(|| "0.0.0.0".into());

    let server = TelecatServer::new(ServerConfig {
        database_url,
        web_ui: env("TELECAT_STATIC_DIR").map(|dir| WebUi::Dir(dir.into())),
        name: env("TELECAT_NAME").unwrap_or_else(|| "TeleCat Server".into()),
        password: env("TELECAT_PASSWORD"),
        trust_loopback: env("TELECAT_TRUST_LOOPBACK").is_some_and(|v| v == "1"),
    })
    .await?;

    let addr: SocketAddr = format!("{host}:{port}").parse()?;
    let (listener, bound) = server.bind(addr).await?;
    let info = server.info().await;
    tracing::info!("TeleCat server {} \"{}\" listening on {bound} (password: {})", info.version, info.server_name, if info.auth { "yes" } else { "no" });

    if env("TELECAT_MDNS").is_some_and(|v| v == "1") {
        if let Some(id) = env("TELECAT_LOCAL_ID") {
            if let Err(e) = server.set_local_id(id.trim()).await {
                tracing::error!("TELECAT_LOCAL_ID: {e:#}");
            }
        }
        server.announce(bound.port()).await;
        if let Some(host) = server.info().await.local_host {
            tracing::info!("announced as http://{host}:{}", bound.port());
        }
    }

    if let Some(value) = env("TELECAT_OSC_PORT") {
        match value.trim().parse::<u16>() {
            // "0" keeps it off, e.g. as the default of a compose file
            Ok(0) => {}
            Ok(port) => {
                let config = OscConfig { enabled: true, port, feedback: env("TELECAT_OSC_FEEDBACK") };
                if let Err(e) = server.set_osc(config).await {
                    tracing::error!("OSC could not be started: {e:#}");
                }
            }
            Err(_) => tracing::error!("TELECAT_OSC_PORT is not a port: {value}"),
        }
    }

    #[cfg(unix)]
    let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
    let shutdown = async move {
        let ctrl_c = tokio::signal::ctrl_c();
        #[cfg(unix)]
        {
            tokio::select! { _ = ctrl_c => {}, _ = term.recv() => {} }
        }
        #[cfg(not(unix))]
        {
            let _ = ctrl_c.await;
        }
        tracing::info!("shutting down");
    };
    server.serve(listener, shutdown).await?;
    server.flush().await;
    Ok(())
}

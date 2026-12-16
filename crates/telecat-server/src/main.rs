//! Standalone TeleCat sync server (Docker / development).
//!
//! Environment:
//! - `DATABASE_URL`      postgres://… or sqlite://… (default: sqlite://data/telecat.sqlite)
//! - `TELECAT_PORT`      listen port (default 4000), `TELECAT_HOST` (default 0.0.0.0)
//! - `TELECAT_STATIC_DIR` built web UI to serve (optional)
//! - `TELECAT_NAME`      name shown in other clients (default "TeleCat Server")
//! - `TELECAT_PASSWORD`  optional password
//! - `TELECAT_MDNS`      "1" to announce via mDNS (needs host networking in Docker)

use std::net::SocketAddr;
use telecat_server::{discovery, ServerConfig, TelecatServer};

fn env(key: &str) -> Option<String> {
    std::env::var(key).ok().filter(|v| !v.trim().is_empty())
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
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
        static_dir: env("TELECAT_STATIC_DIR").map(Into::into),
        name: env("TELECAT_NAME").unwrap_or_else(|| "TeleCat Server".into()),
        password: env("TELECAT_PASSWORD"),
        trust_loopback: env("TELECAT_TRUST_LOOPBACK").is_some_and(|v| v == "1"),
    })
    .await?;

    let addr: SocketAddr = format!("{host}:{port}").parse()?;
    let (listener, bound) = server.bind(addr).await?;
    let info = server.info().await;
    tracing::info!("TeleCat server {} \"{}\" listening on {bound} (password: {})", info.version, info.server_name, if info.auth { "yes" } else { "no" });

    let _mdns = if env("TELECAT_MDNS").is_some_and(|v| v == "1") {
        discovery::announce(&info.server_id, &info.server_name, bound.port(), info.auth)
            .map_err(|e| tracing::warn!("mDNS announcement failed: {e:#}"))
            .ok()
    } else {
        None
    };

    let shutdown = async {
        let ctrl_c = tokio::signal::ctrl_c();
        #[cfg(unix)]
        {
            let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("SIGTERM handler");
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

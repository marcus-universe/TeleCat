//! Finding TeleCat servers in the LAN: mDNS (`_telecat._tcp`) plus an HTTP probe of the local
//! /24 subnets (finds Docker servers in bridge networks where multicast does not pass).

use crate::MDNS_SERVICE;
use anyhow::Result;
use futures_util::stream::{self, StreamExt};
use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredServer {
    pub url: String,
    pub server_id: String,
    pub server_name: String,
    pub version: String,
    pub auth: bool,
    /// "mdns" or "scan"
    pub source: String,
}

/// Private, non-loopback IPv4 addresses of this machine
pub fn lan_addresses() -> Vec<IpAddr> {
    if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|iface| !iface.is_loopback())
        .map(|iface| iface.ip())
        .filter(|ip| matches!(ip, IpAddr::V4(v4) if v4.is_private()))
        .collect()
}

pub fn announce(server_id: &str, name: &str, port: u16, auth: bool) -> Result<ServiceDaemon> {
    let daemon = ServiceDaemon::new()?;
    let host = format!("telecat-{}.local.", &server_id[..8.min(server_id.len())]);
    let properties = [
        ("id", server_id.to_string()),
        ("name", name.to_string()),
        ("auth", if auth { "1" } else { "0" }.to_string()),
        ("version", crate::VERSION.to_string()),
    ];
    let info = ServiceInfo::new(MDNS_SERVICE, name, &host, "", port, &properties[..])?.enable_addr_auto();
    daemon.register(info)?;
    Ok(daemon)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiscoverResponse {
    name: String,
    #[serde(default)]
    server_id: String,
    #[serde(default)]
    server_name: String,
    #[serde(default)]
    version: String,
    #[serde(default)]
    auth: bool,
}

/// Minimal HTTP/1.1 GET of `/api/discover` (no TLS, LAN only)
async fn probe(addr: SocketAddr, timeout: Duration) -> Option<DiscoverResponse> {
    let fut = async {
        let mut stream = TcpStream::connect(addr).await.ok()?;
        let request = format!("GET /api/discover HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\nAccept: application/json\r\n\r\n");
        stream.write_all(request.as_bytes()).await.ok()?;
        let mut buf = Vec::with_capacity(1024);
        stream.take(16 * 1024).read_to_end(&mut buf).await.ok()?;
        let text = String::from_utf8_lossy(&buf);
        let (head, body) = text.split_once("\r\n\r\n")?;
        if !head.starts_with("HTTP/1.1 200") && !head.starts_with("HTTP/1.0 200") {
            return None;
        }
        let body = if head.to_ascii_lowercase().contains("transfer-encoding: chunked") {
            // single small chunk: "<len>\r\n<data>\r\n0\r\n\r\n"
            body.split_once("\r\n").map(|(_, rest)| rest).unwrap_or(body)
        } else {
            body
        };
        let end = body.rfind('}')? + 1;
        let parsed: DiscoverResponse = serde_json::from_str(&body[..end]).ok()?;
        (parsed.name == "TeleCat").then_some(parsed)
    };
    tokio::time::timeout(timeout, fut).await.ok().flatten()
}

fn to_server(addr: SocketAddr, r: DiscoverResponse, source: &str) -> DiscoveredServer {
    DiscoveredServer {
        url: format!("http://{addr}"),
        server_id: r.server_id,
        server_name: if r.server_name.is_empty() { addr.ip().to_string() } else { r.server_name },
        version: r.version,
        auth: r.auth,
        source: source.into(),
    }
}

async fn browse_mdns(timeout: Duration) -> Vec<SocketAddr> {
    let Ok(daemon) = ServiceDaemon::new() else { return Vec::new() };
    let Ok(receiver) = daemon.browse(MDNS_SERVICE) else { return Vec::new() };
    let mut found = Vec::new();
    let deadline = tokio::time::Instant::now() + timeout;
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            break;
        }
        match tokio::time::timeout(remaining, receiver.recv_async()).await {
            Ok(Ok(ServiceEvent::ServiceResolved(service))) => {
                let port = service.get_port();
                for ip in service.get_addresses_v4() {
                    found.push(SocketAddr::from((ip, port)));
                }
            }
            Ok(Ok(_)) => {}
            _ => break,
        }
    }
    let _ = daemon.stop_browse(MDNS_SERVICE);
    let _ = daemon.shutdown();
    found
}

/// mDNS browse + subnet probe on `ports`, run in parallel; de-duplicated by server id
pub async fn discover(timeout: Duration, ports: &[u16], own_server_id: Option<&str>) -> Vec<DiscoveredServer> {
    let mdns = async {
        let addrs = browse_mdns(timeout).await;
        let mut servers = Vec::new();
        for addr in addrs {
            if let Some(r) = probe(addr, Duration::from_millis(1200)).await {
                servers.push(to_server(addr, r, "mdns"));
            }
        }
        servers
    };

    let sweep = async {
        let mut targets: Vec<SocketAddr> = Vec::new();
        for ip in lan_addresses() {
            if let IpAddr::V4(v4) = ip {
                let [a, b, c, _] = v4.octets();
                for host in 1..=254u8 {
                    for port in ports {
                        targets.push(SocketAddr::from((Ipv4Addr::new(a, b, c, host), *port)));
                    }
                }
            }
        }
        let per_host = timeout.min(Duration::from_millis(900));
        stream::iter(targets)
            .map(|addr| async move { probe(addr, per_host).await.map(|r| to_server(addr, r, "scan")) })
            .buffer_unordered(128)
            .filter_map(|r| async move { r })
            .collect::<Vec<_>>()
            .await
    };

    let (from_mdns, from_sweep) = tokio::join!(mdns, sweep);
    let mut by_id: HashMap<String, DiscoveredServer> = HashMap::new();
    for server in from_mdns.into_iter().chain(from_sweep) {
        if own_server_id.is_some_and(|own| own == server.server_id) {
            continue;
        }
        let key = if server.server_id.is_empty() { server.url.clone() } else { server.server_id.clone() };
        by_id.entry(key).or_insert(server);
    }
    let mut list: Vec<_> = by_id.into_values().collect();
    list.sort_by(|a, b| a.server_name.cmp(&b.server_name));
    list
}

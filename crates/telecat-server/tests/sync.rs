//! End-to-end: real server on a random port, two y-protocol clients, REST + auth.

use futures_util::{SinkExt, StreamExt};
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;
use telecat_server::{ServerConfig, TelecatServer};
use tokio_tungstenite::tungstenite::Message as WsMessage;
use yrs::encoding::read::Cursor;
use yrs::sync::{Message, MessageReader, SyncMessage};
use yrs::updates::decoder::{Decode, DecoderV1};
use yrs::updates::encoder::Encode;
use yrs::{Doc, GetString, ReadTxn, StateVector, Text, Transact, Update};

async fn start(password: Option<&str>, db: &str) -> (Arc<TelecatServer>, SocketAddr) {
    let server = TelecatServer::new(ServerConfig {
        database_url: db.into(),
        static_dir: None,
        name: "Test".into(),
        password: password.map(Into::into),
        trust_loopback: false,
    })
    .await
    .unwrap();
    let (listener, addr) = server.bind("127.0.0.1:0".parse().unwrap()).await.unwrap();
    let s = server.clone();
    tokio::spawn(async move { s.serve(listener, std::future::pending()).await.unwrap() });
    (server, addr)
}

async fn http(addr: SocketAddr, method: &str, path: &str, body: Option<&str>, token: Option<&str>) -> (u16, String) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut stream = tokio::net::TcpStream::connect(addr).await.unwrap();
    let body = body.unwrap_or("");
    let auth = token.map(|t| format!("Authorization: Bearer {t}\r\n")).unwrap_or_default();
    let req = format!("{method} {path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Type: application/json\r\n{auth}Content-Length: {}\r\n\r\n{body}", body.len());
    stream.write_all(req.as_bytes()).await.unwrap();
    let mut buf = String::new();
    stream.read_to_string(&mut buf).await.unwrap();
    let status: u16 = buf[9..12].parse().unwrap();
    let body = buf.split_once("\r\n\r\n").map(|(_, b)| b.to_string()).unwrap_or_default();
    (status, body)
}

struct Client {
    doc: Doc,
    ws: tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>,
}

impl Client {
    async fn connect(addr: SocketAddr, project: &str, token: Option<&str>) -> Client {
        let q = token.map(|t| format!("?token={t}")).unwrap_or_default();
        let (ws, _) = tokio_tungstenite::connect_async(format!("ws://{addr}/sync/{project}{q}")).await.unwrap();
        let mut c = Client { doc: Doc::new(), ws };
        let sv = c.doc.transact().state_vector();
        c.send(Message::Sync(SyncMessage::SyncStep1(sv))).await;
        c
    }
    async fn send(&mut self, msg: Message) {
        self.ws.send(WsMessage::Binary(msg.encode_v1().into())).await.unwrap();
    }
    /// Processes incoming messages for a while (applies updates, answers SyncStep1)
    async fn pump(&mut self, dur: Duration) {
        let deadline = tokio::time::Instant::now() + dur;
        while let Ok(Some(Ok(frame))) = tokio::time::timeout_at(deadline, self.ws.next()).await {
            let WsMessage::Binary(data) = frame else { continue };
            let mut dec = DecoderV1::new(Cursor::new(&data));
            let msgs: Vec<Message> = MessageReader::new(&mut dec).map_while(Result::ok).collect();
            for msg in msgs {
                match msg {
                    Message::Sync(SyncMessage::SyncStep1(sv)) => {
                        let u = self.doc.transact().encode_state_as_update_v1(&sv);
                        self.send(Message::Sync(SyncMessage::SyncStep2(u))).await;
                    }
                    Message::Sync(SyncMessage::SyncStep2(u)) | Message::Sync(SyncMessage::Update(u)) => {
                        self.doc.transact_mut().apply_update(Update::decode_v1(&u).unwrap()).unwrap();
                    }
                    _ => {}
                }
            }
        }
    }
    async fn insert(&mut self, at: u32, text: &str) {
        let t = self.doc.get_or_insert_text("t");
        let before = self.doc.transact().state_vector();
        t.insert(&mut self.doc.transact_mut(), at, text);
        let update = self.doc.transact().encode_state_as_update_v1(&before);
        self.send(Message::Sync(SyncMessage::Update(update))).await;
    }
    fn text(&self) -> String {
        let t = self.doc.get_or_insert_text("t");
        t.get_string(&self.doc.transact())
    }
}

#[tokio::test]
async fn two_clients_sync_and_persist() {
    let (server, addr) = start(None, "sqlite::memory:").await;
    let (status, body) = http(addr, "POST", "/api/projects", Some(r#"{"name":"Demo"}"#), None).await;
    assert_eq!(status, 201, "{body}");
    let id = serde_json::from_str::<serde_json::Value>(&body).unwrap()["id"].as_str().unwrap().to_string();

    let mut a = Client::connect(addr, &id, None).await;
    let mut b = Client::connect(addr, &id, None).await;
    a.pump(Duration::from_millis(150)).await;
    b.pump(Duration::from_millis(150)).await;

    a.insert(0, "Hallo ").await;
    b.insert(0, "Welt").await;
    for _ in 0..3 {
        a.pump(Duration::from_millis(100)).await;
        b.pump(Duration::from_millis(100)).await;
    }
    assert_eq!(a.text(), b.text(), "clients converge");
    assert_eq!(a.text().len(), "Hallo Welt".len());

    // Server state equals the clients' state (REST export)
    let (status, body) = http(addr, "GET", &format!("/api/projects/{id}/state"), None, None).await;
    assert_eq!(status, 200);
    use base64::Engine;
    let state = base64::engine::general_purpose::STANDARD
        .decode(serde_json::from_str::<serde_json::Value>(&body).unwrap()["state"].as_str().unwrap())
        .unwrap();
    let doc = Doc::new();
    doc.transact_mut().apply_update(Update::decode_v1(&state).unwrap()).unwrap();
    assert_eq!(doc.get_or_insert_text("t").get_string(&doc.transact()), a.text());

    // A late joiner receives everything
    let mut c = Client::connect(addr, &id, None).await;
    c.pump(Duration::from_millis(200)).await;
    assert_eq!(c.text(), a.text());

    // Flushing compacts; content survives
    server.flush().await;
    let (_, body2) = http(addr, "GET", &format!("/api/projects/{id}/state"), None, None).await;
    assert!(!body2.is_empty());
    let _ = StateVector::default();
}

#[tokio::test]
async fn password_protects_api_and_sync() {
    let (_server, addr) = start(Some("geheim"), "sqlite::memory:").await;
    let (status, body) = http(addr, "GET", "/api/discover", None, None).await;
    assert_eq!(status, 200);
    assert!(body.contains("\"auth\":true"), "{body}");

    let (status, _) = http(addr, "GET", "/api/projects", None, None).await;
    assert_eq!(status, 401);
    let (status, _) = http(addr, "POST", "/api/auth", Some(r#"{"password":"falsch"}"#), None).await;
    assert_eq!(status, 401);
    let (status, body) = http(addr, "POST", "/api/auth", Some(r#"{"password":"geheim"}"#), None).await;
    assert_eq!(status, 200);
    let token = serde_json::from_str::<serde_json::Value>(&body).unwrap()["token"].as_str().unwrap().to_string();
    let (status, _) = http(addr, "GET", "/api/projects", None, Some(&token)).await;
    assert_eq!(status, 200);

    // WebSocket without token is rejected
    let (status, body) = http(addr, "POST", "/api/projects", Some(r#"{"name":"X"}"#), Some(&token)).await;
    assert_eq!(status, 201, "{body}");
    let id = serde_json::from_str::<serde_json::Value>(&body).unwrap()["id"].as_str().unwrap().to_string();
    assert!(tokio_tungstenite::connect_async(format!("ws://{addr}/sync/{id}")).await.is_err());
    let mut ok = Client::connect(addr, &id, Some(&token)).await;
    ok.pump(Duration::from_millis(100)).await;
}

#[tokio::test]
async fn sqlite_file_persists_across_restart() {
    let dir = std::env::temp_dir().join(format!("telecat-test-{}", uuid_like()));
    std::fs::create_dir_all(&dir).unwrap();
    let db = format!("sqlite://{}", dir.join("t.sqlite").to_string_lossy().replace('\\', "/"));
    let id;
    {
        let (server, addr) = start(None, &db).await;
        let (_, body) = http(addr, "POST", "/api/projects", Some(r#"{"name":"Persist"}"#), None).await;
        id = serde_json::from_str::<serde_json::Value>(&body).unwrap()["id"].as_str().unwrap().to_string();
        let mut a = Client::connect(addr, &id, None).await;
        a.pump(Duration::from_millis(100)).await;
        a.insert(0, "bleibt").await;
        a.pump(Duration::from_millis(150)).await;
        server.flush().await;
    }
    let (_server, addr) = start(None, &db).await;
    let mut b = Client::connect(addr, &id, None).await;
    b.pump(Duration::from_millis(200)).await;
    assert_eq!(b.text(), "bleibt");
}

fn uuid_like() -> String {
    format!("{:x}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos())
}

#[tokio::test]
async fn presets_crud() {
    let (_server, addr) = start(Some("secret"), "sqlite::memory:").await;
    let (status, _) = http(addr, "GET", "/api/presets", None, None).await;
    assert_eq!(status, 401);
    let (_, body) = http(addr, "POST", "/api/auth", Some(r#"{"password":"secret"}"#), None).await;
    let token = serde_json::from_str::<serde_json::Value>(&body).unwrap()["token"].as_str().unwrap().to_string();
    let t = Some(token.as_str());

    let (status, body) = http(addr, "POST", "/api/presets", Some(r#"{"name":" Studio A ","data":{"speed":80,"rotation":90}}"#), t).await;
    assert_eq!(status, 201, "{body}");
    let created: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(created["name"], "Studio A");
    assert_eq!(created["data"]["rotation"], 90);
    let id = created["id"].as_str().unwrap();

    let (status, _) = http(addr, "POST", "/api/presets", Some(r#"{"name":"","data":{}}"#), t).await;
    assert_eq!(status, 400);
    let (status, _) = http(addr, "POST", "/api/presets", Some(r#"{"name":"x","data":[1]}"#), t).await;
    assert_eq!(status, 400);

    let (status, body) = http(addr, "PUT", &format!("/api/presets/{id}"), Some(r#"{"name":"Studio B","data":{"speed":60}}"#), t).await;
    assert_eq!(status, 200, "{body}");
    let (status, _) = http(addr, "PUT", "/api/presets/nope", Some(r#"{"name":"x","data":{}}"#), t).await;
    assert_eq!(status, 404);

    let (_, body) = http(addr, "GET", "/api/presets", None, t).await;
    let list: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(list.as_array().unwrap().len(), 1);
    assert_eq!(list[0]["name"], "Studio B");
    assert_eq!(list[0]["data"]["speed"], 60);

    let (status, _) = http(addr, "DELETE", &format!("/api/presets/{id}"), None, t).await;
    assert_eq!(status, 204);
    let (status, _) = http(addr, "DELETE", &format!("/api/presets/{id}"), None, t).await;
    assert_eq!(status, 404);
}

type Ws = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

async fn session(addr: SocketAddr, join: serde_json::Value) -> Ws {
    let (mut ws, _) = tokio_tungstenite::connect_async(format!("ws://{addr}/ws")).await.unwrap();
    ws.send(WsMessage::Text(join.to_string().into())).await.unwrap();
    ws
}

/// Next message of the given type within a second, skipping others
async fn next_of(ws: &mut Ws, kind: &str) -> Option<serde_json::Value> {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(1);
    while let Ok(Some(Ok(frame))) = tokio::time::timeout_at(deadline, ws.next()).await {
        let WsMessage::Text(text) = frame else { continue };
        let value: serde_json::Value = serde_json::from_str(&text).unwrap();
        if value["type"] == kind {
            return Some(value);
        }
    }
    None
}

async fn drain(ws: &mut Ws) {
    while let Ok(Some(Ok(_))) = tokio::time::timeout(Duration::from_millis(150), ws.next()).await {}
}

#[tokio::test]
async fn remote_control_targets_and_status() {
    let (_server, addr) = start(None, "sqlite::memory:").await;
    let join = |id: &str, role: &str| serde_json::json!({ "type": "session:join", "instanceId": id, "instanceName": id, "role": role, "projectId": "p1" });
    let mut a = session(addr, join("a", "host")).await;
    let mut b = session(addr, join("b", "host")).await;
    let mut c = session(addr, join("c", "host")).await;
    let mut remote = session(addr, serde_json::json!({ "type": "session:join", "instanceId": "r", "instanceName": "Companion", "role": "control", "client": "companion" })).await;
    for ws in [&mut a, &mut b, &mut c, &mut remote] {
        drain(ws).await;
    }

    // Status of an instance reaches the remote inside clients:list, not the other instances
    a.send(WsMessage::Text(serde_json::json!({ "type": "session:status", "status": { "playing": true, "speed": 42 } }).to_string().into())).await.unwrap();
    let list = next_of(&mut remote, "clients:list").await.expect("clients:list");
    let entry = list["clients"].as_array().unwrap().iter().find(|c| c["instanceId"] == "a").unwrap();
    assert_eq!(entry["status"]["speed"], 42);
    assert!(list["clients"].as_array().unwrap().iter().all(|c| c["role"] != "control"));
    assert!(next_of(&mut b, "clients:list").await.is_none());

    // Several targets: a and b get it, c does not; routing fields are stripped
    let cmd = serde_json::json!({ "type": "control:command", "command": "play", "targetInstanceIds": ["a", "b"] });
    remote.send(WsMessage::Text(cmd.to_string().into())).await.unwrap();
    let got = next_of(&mut a, "control:command").await.expect("a gets the command");
    assert_eq!(got["command"], "play");
    assert!(got.get("targetInstanceIds").is_none());
    assert!(next_of(&mut b, "control:command").await.is_some());
    assert!(next_of(&mut c, "control:command").await.is_none());

    // sendToAll reaches every instance, not the remote itself
    let cmd = serde_json::json!({ "type": "control:command", "command": "stop", "sendToAll": true });
    remote.send(WsMessage::Text(cmd.to_string().into())).await.unwrap();
    for ws in [&mut a, &mut b, &mut c] {
        assert_eq!(next_of(ws, "control:command").await.expect("all get it")["command"], "stop");
    }
    assert!(next_of(&mut remote, "control:command").await.is_none());

    // The kind of client is listed for the sessions overview
    let (_, body) = http(addr, "GET", "/api/network/sessions", None, None).await;
    let sessions: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert!(sessions.as_array().unwrap().iter().any(|s| s["client"] == "companion"));
}

/// Inline photos make a project larger than axum's 2 MB default body limit
#[tokio::test]
async fn create_project_accepts_states_with_large_images() {
    use base64::Engine;
    let (_server, addr) = start(None, "sqlite::memory:").await;
    let doc = Doc::new();
    let text = doc.get_or_insert_text("t");
    text.insert(&mut doc.transact_mut(), 0, &"x".repeat(5 * 1024 * 1024));
    let update = doc.transact().encode_state_as_update_v1(&StateVector::default());
    let state = base64::engine::general_purpose::STANDARD.encode(update);
    let body = serde_json::json!({ "id": "big", "name": "Big", "state": state }).to_string();
    assert_eq!(http(addr, "POST", "/api/projects", Some(&body), None).await.0, 201);
}

/// OSC datagram → control message for the prompter, and its status → OSC feedback
#[tokio::test]
async fn osc_controls_instances_and_reports_back() {
    use rosc::{OscMessage, OscPacket, OscType};
    use telecat_server::OscConfig;
    use tokio::net::UdpSocket;

    async fn receive(socket: &UdpSocket, addr: &str) -> Option<OscType> {
        let mut buf = [0u8; 2048];
        let deadline = tokio::time::Instant::now() + Duration::from_secs(1);
        while let Ok(Ok((len, _))) = tokio::time::timeout_at(deadline, socket.recv_from(&mut buf)).await {
            if let Ok((_, OscPacket::Message(mut message))) = rosc::decoder::decode_udp(&buf[..len]) {
                if message.addr == addr {
                    return message.args.pop();
                }
            }
        }
        None
    }
    let encode = |addr: &str, args: Vec<OscType>| rosc::encoder::encode(&OscPacket::Message(OscMessage { addr: addr.into(), args })).unwrap();

    let (server, addr) = start(None, "sqlite::memory:").await;
    let desk = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    // A port that was free a moment ago
    let port = UdpSocket::bind("0.0.0.0:0").await.unwrap().local_addr().unwrap().port();
    let config = OscConfig { enabled: true, port, feedback: Some(desk.local_addr().unwrap().to_string()) };
    server.set_osc(config.clone()).await.unwrap();
    // Applying again must not trip over its own port
    server.set_osc(config.clone()).await.unwrap();

    let mut a = session(addr, serde_json::json!({ "type": "session:join", "instanceId": "a", "instanceName": "Studio A", "role": "host", "projectId": "p1" })).await;
    drain(&mut a).await;
    desk.send_to(b"garbage", ("127.0.0.1", port)).await.unwrap();
    desk.send_to(&encode("/telecat/instance/studio_a/speed", vec![OscType::Int(60)]), ("127.0.0.1", port)).await.unwrap();
    let got = next_of(&mut a, "control:command").await.expect("command arrives");
    assert_eq!((got["command"].as_str(), got["value"].as_f64()), (Some("setSpeed"), Some(60.0)));

    a.send(WsMessage::Text(serde_json::json!({ "type": "session:status", "status": { "playing": true, "speed": 60 } }).to_string().into())).await.unwrap();
    assert_eq!(receive(&desk, "/telecat/instance/studio_a/playing").await, Some(OscType::Int(1)));

    let (_, body) = http(addr, "GET", "/api/osc", None, None).await;
    let status: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(status["running"], true);
    assert_eq!(status["instances"][0]["slug"], "studio_a");
    assert_eq!(status["lastMessage"]["known"], true);

    // Switched off: the port is free again
    server.set_osc(OscConfig { enabled: false, ..config }).await.unwrap();
    UdpSocket::bind(("0.0.0.0", port)).await.expect("port released");
}

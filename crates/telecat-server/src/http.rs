//! REST + WebSocket routes, auth middleware and static web UI.

use crate::auth;
use crate::rooms::{self, Outgoing};
use crate::AppState;
use axum::body::Bytes;
use axum::extract::ws::{Message as WsMessage, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, DefaultBodyLimit, Path, Query, Request, State};
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::json;
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tower_http::cors::CorsLayer;
use tower_http::services::{ServeDir, ServeFile};

type AppResult<T> = Result<T, AppError>;

pub struct AppError(StatusCode, String);

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}

impl From<anyhow::Error> for AppError {
    fn from(e: anyhow::Error) -> Self {
        tracing::error!("{e:#}");
        AppError(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error".into())
    }
}

fn not_found() -> AppError {
    AppError(StatusCode::NOT_FOUND, "Project not found".into())
}

/// Upper bound for a new project: its initial state (base64) contains all inline images.
/// Every other route keeps axum's 2 MB default.
const MAX_PROJECT_BYTES: usize = 64 * 1024 * 1024;

pub fn router(state: Arc<AppState>) -> Router {
    let protected = Router::new()
        .route("/api/projects", get(list_projects).post(create_project).layer(DefaultBodyLimit::max(MAX_PROJECT_BYTES)))
        .route("/api/projects/{id}", get(get_project).patch(rename_project).delete(delete_project))
        .route("/api/projects/{id}/state", get(get_state))
        .route("/api/presets", get(list_presets).post(create_preset))
        .route("/api/presets/{id}", axum::routing::put(update_preset).delete(delete_preset))
        .route("/api/network/sessions", get(list_sessions))
        .route("/api/network/sessions/{instance_id}", axum::routing::delete(kick_session))
        .route("/api/osc", get(osc_status))
        .route("/sync/{id}", get(sync_ws))
        .route("/ws", get(session_ws))
        .route_layer(middleware::from_fn_with_state(state.clone(), require_auth));

    let mut app = Router::new()
        .route("/api/health", get(|| async { Json(json!({ "ok": true })) }))
        .route("/api/discover", get(discover))
        .route("/api/auth", post(login))
        .merge(protected)
        .layer(CorsLayer::very_permissive())
        .with_state(state.clone());

    if let Some(dir) = &state.static_dir {
        // SPA: unknown paths fall back to index.html
        let index = dir.join("index.html");
        app = app.fallback_service(ServeDir::new(dir).fallback(ServeFile::new(index)));
    }
    app
}

// ---------- auth ----------

fn bearer(headers: &HeaderMap) -> Option<String> {
    headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::to_string)
}

async fn require_auth(
    State(state): State<Arc<AppState>>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Query(query): Query<HashMap<String, String>>,
    request: Request,
    next: Next,
) -> Response {
    if state.is_authorized(&addr, bearer(request.headers()).or_else(|| query.get("token").cloned())).await {
        next.run(request).await
    } else {
        AppError(StatusCode::UNAUTHORIZED, "Password required".into()).into_response()
    }
}

#[derive(Deserialize)]
struct LoginBody {
    password: String,
}

async fn login(State(state): State<Arc<AppState>>, Json(body): Json<LoginBody>) -> AppResult<Json<serde_json::Value>> {
    let Some(hash) = state.password_hash.read().await.clone() else {
        // No password set: nothing to log in to, any (empty) token works
        return Ok(Json(json!({ "token": "" })));
    };
    // Argon2 is slow on purpose: keep it off the threads that serve the live connections
    let valid = tokio::task::spawn_blocking(move || auth::verify_password(&body.password, &hash)).await.unwrap_or(false);
    if !valid {
        // Slow down guessing
        tokio::time::sleep(Duration::from_millis(600)).await;
        return Err(AppError(StatusCode::UNAUTHORIZED, "Wrong password".into()));
    }
    let token = auth::new_token();
    state.store.insert_token(&auth::token_hash(&token)).await?;
    Ok(Json(json!({ "token": token })))
}

async fn discover(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    Json(serde_json::to_value(state.info().await).unwrap_or_default())
}

// ---------- projects ----------

async fn list_projects(State(state): State<Arc<AppState>>) -> AppResult<Json<serde_json::Value>> {
    let projects = state.store.list_projects().await?;
    let peers = state.rooms.peer_counts().await;
    let sessions = state.sessions.counts_by_project().await;
    let list: Vec<_> = projects
        .into_iter()
        .map(|p| {
            let mut value = serde_json::to_value(&p).unwrap_or_default();
            value["connections"] = json!(peers.get(&p.id).copied().unwrap_or(0));
            value["sessions"] = json!(sessions.get(&p.id).copied().unwrap_or(0));
            value
        })
        .collect();
    Ok(Json(json!(list)))
}

#[derive(Deserialize)]
struct CreateBody {
    id: Option<String>,
    name: Option<String>,
    /// Base64 Yjs v1 update with the initial document (import / copy from another server)
    state: Option<String>,
}

async fn create_project(State(state): State<Arc<AppState>>, Json(body): Json<CreateBody>) -> AppResult<Response> {
    let initial = match body.state.as_deref().filter(|s| !s.is_empty()) {
        Some(encoded) => {
            let bytes = BASE64
                .decode(encoded)
                .map_err(|_| AppError(StatusCode::BAD_REQUEST, "state is not base64".into()))?;
            if !rooms::validate_update(&bytes) {
                return Err(AppError(StatusCode::BAD_REQUEST, "state is not a Yjs update".into()));
            }
            Some(bytes)
        }
        None => None,
    };
    let id = body
        .id
        .filter(|id| !id.is_empty() && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'))
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    if state.store.get_project(&id).await?.is_some() {
        return Err(AppError(StatusCode::CONFLICT, "Project id already exists".into()));
    }
    let name = body.name.map(|n| n.trim().to_string()).filter(|n| !n.is_empty()).unwrap_or_else(|| "TeleCat".into());
    let project = state.store.create_project(&id, &name, initial.as_deref()).await?;
    Ok((StatusCode::CREATED, Json(project)).into_response())
}

async fn get_project(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> AppResult<Json<serde_json::Value>> {
    let project = state.store.get_project(&id).await?.ok_or_else(not_found)?;
    Ok(Json(serde_json::to_value(project).unwrap_or_default()))
}

#[derive(Deserialize)]
struct RenameBody {
    name: String,
}

async fn rename_project(State(state): State<Arc<AppState>>, Path(id): Path<String>, Json(body): Json<RenameBody>) -> AppResult<Json<serde_json::Value>> {
    let name = body.name.trim();
    if name.is_empty() {
        return Err(AppError(StatusCode::BAD_REQUEST, "Name must not be empty".into()));
    }
    if !state.store.rename_project(&id, name).await? {
        return Err(not_found());
    }
    let project = state.store.get_project(&id).await?.ok_or_else(not_found)?;
    Ok(Json(serde_json::to_value(project).unwrap_or_default()))
}

async fn delete_project(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> AppResult<StatusCode> {
    state.rooms.close(&id).await;
    if !state.store.delete_project(&id).await? {
        return Err(not_found());
    }
    Ok(StatusCode::NO_CONTENT)
}

// ---------- presets ----------

/// Upper bound for one preset: it only holds a handful of settings
const MAX_PRESET_BYTES: usize = 64 * 1024;

#[derive(Deserialize)]
struct PresetBody {
    name: String,
    data: serde_json::Value,
}

fn checked_preset(body: &PresetBody) -> AppResult<&str> {
    let name = body.name.trim();
    if name.is_empty() || name.chars().count() > 120 {
        return Err(AppError(StatusCode::BAD_REQUEST, "Name must have 1 to 120 characters".into()));
    }
    if !body.data.is_object() || body.data.to_string().len() > MAX_PRESET_BYTES {
        return Err(AppError(StatusCode::BAD_REQUEST, "Invalid preset data".into()));
    }
    Ok(name)
}

async fn list_presets(State(state): State<Arc<AppState>>) -> AppResult<Json<serde_json::Value>> {
    Ok(Json(serde_json::to_value(state.store.list_presets().await?).unwrap_or_default()))
}

async fn create_preset(State(state): State<Arc<AppState>>, Json(body): Json<PresetBody>) -> AppResult<(StatusCode, Json<serde_json::Value>)> {
    let name = checked_preset(&body)?;
    let preset = state.store.save_preset(&uuid::Uuid::new_v4().to_string(), name, &body.data).await?;
    Ok((StatusCode::CREATED, Json(serde_json::to_value(preset).unwrap_or_default())))
}

async fn update_preset(State(state): State<Arc<AppState>>, Path(id): Path<String>, Json(body): Json<PresetBody>) -> AppResult<Json<serde_json::Value>> {
    let name = checked_preset(&body)?;
    if !state.store.preset_exists(&id).await? {
        return Err(AppError(StatusCode::NOT_FOUND, "Preset not found".into()));
    }
    let preset = state.store.save_preset(&id, name, &body.data).await?;
    Ok(Json(serde_json::to_value(preset).unwrap_or_default()))
}

async fn delete_preset(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> AppResult<StatusCode> {
    if !state.store.delete_preset(&id).await? {
        return Err(AppError(StatusCode::NOT_FOUND, "Preset not found".into()));
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn get_state(State(state): State<Arc<AppState>>, Path(id): Path<String>) -> AppResult<Json<serde_json::Value>> {
    let project = state.store.get_project(&id).await?.ok_or_else(not_found)?;
    let bytes = state.rooms.encode_state(&id).await?;
    Ok(Json(json!({ "project": project, "state": BASE64.encode(bytes) })))
}

// ---------- sessions ----------

async fn list_sessions(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    Json(json!(state.sessions.list().await))
}

async fn kick_session(State(state): State<Arc<AppState>>, Path(instance_id): Path<String>) -> StatusCode {
    if state.sessions.kick(&instance_id).await {
        StatusCode::NO_CONTENT
    } else {
        StatusCode::NOT_FOUND
    }
}

/// Read only: OSC on a server is set up by whoever runs it
async fn osc_status(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    Json(json!(state.osc.status(&state.sessions).await))
}

// ---------- websockets ----------

async fn sync_ws(
    ws: WebSocketUpgrade,
    State(state): State<Arc<AppState>>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(id): Path<String>,
) -> AppResult<Response> {
    if state.store.get_project(&id).await?.is_none() {
        return Err(not_found());
    }
    Ok(ws.on_upgrade(move |socket| run_sync_socket(socket, state, addr, id)))
}

/// Server pings this often; browsers answer automatically
const PING_EVERY: Duration = Duration::from_secs(20);
/// Nothing received for this long (not even a pong): the connection is dead (sleep, Wi-Fi lost)
const IDLE_TIMEOUT: Duration = Duration::from_secs(65);
/// A single frame that cannot be written for this long means the peer stopped reading
const SEND_TIMEOUT: Duration = Duration::from_secs(15);

struct Keepalive {
    interval: tokio::time::Interval,
    last_seen: Instant,
}

impl Keepalive {
    fn new() -> Self {
        let mut interval = tokio::time::interval_at(tokio::time::Instant::now() + PING_EVERY, PING_EVERY);
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        Keepalive { interval, last_seen: Instant::now() }
    }
    fn seen(&mut self) {
        self.last_seen = Instant::now();
    }
    async fn tick(&mut self) {
        self.interval.tick().await;
    }
    fn timed_out(&self) -> bool {
        self.last_seen.elapsed() > IDLE_TIMEOUT
    }
}

async fn send_frame<S>(sink: &mut S, msg: WsMessage) -> bool
where
    S: futures_util::Sink<WsMessage> + Unpin,
{
    matches!(tokio::time::timeout(SEND_TIMEOUT, sink.send(msg)).await, Ok(Ok(())))
}

async fn run_sync_socket(socket: WebSocket, state: Arc<AppState>, addr: SocketAddr, project_id: String) {
    let (tx, mut rx) = crate::outbox::channel();
    let (room, peer_id) = match state.rooms.join(&project_id, tx).await {
        Ok(joined) => joined,
        Err(e) => {
            tracing::error!("joining {project_id} failed: {e:#}");
            return;
        }
    };
    let (mut sink, mut stream) = socket.split();
    let mut lan_closed = state.lan_epoch.subscribe();
    let remote = !addr.ip().is_loopback();
    let mut keepalive = Keepalive::new();
    let overflow = rx.overflow();
    loop {
        tokio::select! {
            out = rx.recv() => match out {
                Some(Outgoing::Binary(data)) => {
                    if !send_frame(&mut sink, WsMessage::Binary(Bytes::from(data))).await { break; }
                }
                Some(Outgoing::Close) | None => break,
            },
            incoming = stream.next() => {
                keepalive.seen();
                match incoming {
                    Some(Ok(WsMessage::Binary(data))) => {
                        if let Err(e) = state.rooms.handle(&room, peer_id, &data).await {
                            tracing::error!("sync message for {project_id} failed: {e:#}");
                        }
                    }
                    Some(Ok(WsMessage::Ping(p))) => { if !send_frame(&mut sink, WsMessage::Pong(p)).await { break; } }
                    Some(Ok(WsMessage::Close(_))) | None | Some(Err(_)) => break,
                    _ => {}
                }
            },
            _ = keepalive.tick() => {
                if keepalive.timed_out() || !send_frame(&mut sink, WsMessage::Ping(Bytes::new())).await { break; }
            },
            _ = overflow.wait() => {
                tracing::warn!("{addr} is not reading ({project_id}); closing its connection");
                break;
            },
            // Sharing switched off: LAN peers are disconnected, local ones stay
            _ = lan_closed.changed(), if remote => break,
        }
    }
    let _ = tokio::time::timeout(SEND_TIMEOUT, sink.send(WsMessage::Close(None))).await;
    state.rooms.leave(&room, peer_id).await;
}

async fn session_ws(
    ws: WebSocketUpgrade,
    State(state): State<Arc<AppState>>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Response {
    let ip = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(',').next())
        .map(|v| v.trim().to_string())
        .unwrap_or_else(|| addr.ip().to_canonical().to_string());
    ws.on_upgrade(move |socket| run_session_socket(socket, state, addr, ip))
}

async fn run_session_socket(socket: WebSocket, state: Arc<AppState>, addr: SocketAddr, ip: String) {
    let (tx, mut rx) = crate::outbox::channel();
    let conn_id = state.sessions.connect(tx, ip).await;
    let (mut sink, mut stream) = socket.split();
    let mut lan_closed = state.lan_epoch.subscribe();
    let remote = !addr.ip().is_loopback();
    let mut keepalive = Keepalive::new();
    let overflow = rx.overflow();
    loop {
        tokio::select! {
            out = rx.recv() => match out {
                Some(Outgoing::Binary(data)) => {
                    let text = String::from_utf8(data).unwrap_or_default();
                    if !send_frame(&mut sink, WsMessage::Text(text.into())).await { break; }
                }
                Some(Outgoing::Close) | None => break,
            },
            incoming = stream.next() => {
                keepalive.seen();
                match incoming {
                    Some(Ok(WsMessage::Text(text))) => state.sessions.handle(conn_id, text.as_str()).await,
                    Some(Ok(WsMessage::Ping(p))) => { if !send_frame(&mut sink, WsMessage::Pong(p)).await { break; } }
                    Some(Ok(WsMessage::Close(_))) | None | Some(Err(_)) => break,
                    _ => {}
                }
            },
            _ = keepalive.tick() => {
                if keepalive.timed_out() || !send_frame(&mut sink, WsMessage::Ping(Bytes::new())).await { break; }
            },
            _ = overflow.wait() => {
                tracing::warn!("{addr} is not reading its session channel; closing it");
                break;
            },
            _ = lan_closed.changed(), if remote => break,
        }
    }
    let _ = tokio::time::timeout(SEND_TIMEOUT, sink.send(WsMessage::Close(None))).await;
    state.sessions.disconnect(conn_id).await;
}

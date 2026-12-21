//! OSC (Open Sound Control) over UDP: lighting desks, TouchOSC, QLab, Ableton … control the
//! prompter and, if wanted, receive its state.
//!
//! An OSC message is translated into the same `control:*` messages that the remote page and the
//! Companion module send, so it reaches every instance (and its projectors) on this server.
//!
//! Addresses: `/telecat[/instance/<name>][/projector/<n>]/<command>`. Without `instance` every
//! instance is meant. `<name>` is written like in Companion variables: lower case, everything
//! else as `_`. Messages with the value 0 are button releases and do nothing.
//!
//! OSC has no authentication: whoever can reach the port can control the prompter (but not read
//! or change texts). It is therefore off until it is switched on.

use crate::sessions::{SessionInfo, Sessions};
use crate::store::now_ms;
use crate::AppState;
use anyhow::{Context, Result};
use rosc::{OscMessage, OscPacket, OscType};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;
use tokio::net::UdpSocket;
use tokio::sync::{Mutex, RwLock};
use tokio::task::JoinHandle;

pub const DEFAULT_PORT: u16 = 8000;
const SPEED_MIN: f64 = 0.0;
const SPEED_MAX: f64 = 300.0;
/// Control messages are tiny; the limit also bounds how deep bundles can be nested
const MAX_PACKET: usize = 8 * 1024;

/// Commands a projector has no use for: it never shows the editor
const MAIN_ONLY: [&str; 1] = ["togglePreview"];

// ---------- configuration and status ----------

#[derive(Clone, Debug, PartialEq)]
pub struct OscConfig {
    pub enabled: bool,
    pub port: u16,
    /// `host:port` that receives the state of the prompter
    pub feedback: Option<String>,
}

impl Default for OscConfig {
    fn default() -> Self {
        OscConfig { enabled: false, port: DEFAULT_PORT, feedback: None }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LastMessage {
    pub address: String,
    pub from: String,
    pub at: i64,
    /// false = not a TeleCat address, or a value it cannot use
    pub known: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OscInstance {
    pub name: String,
    /// How the instance is written in an OSC address
    pub slug: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OscStatus {
    pub enabled: bool,
    pub running: bool,
    pub port: u16,
    pub feedback: Option<String>,
    pub error: Option<String>,
    pub last_message: Option<LastMessage>,
    pub instances: Vec<OscInstance>,
}

#[derive(Default)]
pub struct Osc {
    config: RwLock<OscConfig>,
    error: RwLock<Option<String>>,
    last: RwLock<Option<LastMessage>>,
    task: Mutex<Option<JoinHandle<()>>>,
}

impl Osc {
    /// Applies a configuration; a failure (port taken, bad feedback address) is kept for the status
    pub async fn apply(&self, state: &Arc<AppState>, config: OscConfig) -> Result<()> {
        let mut task = self.task.lock().await;
        if let Some(old) = task.take() {
            old.abort();
            // The port is free again only once the task is gone
            let _ = old.await;
        }
        *self.config.write().await = config.clone();
        *self.last.write().await = None;
        let started = if config.enabled { start(state.clone(), &config).await.map(Some) } else { Ok(None) };
        match started {
            Ok(handle) => {
                *task = handle;
                *self.error.write().await = None;
                Ok(())
            }
            Err(e) => {
                *self.error.write().await = Some(format!("{e:#}"));
                Err(e)
            }
        }
    }

    pub async fn status(&self, sessions: &Sessions) -> OscStatus {
        let config = self.config.read().await.clone();
        let mut seen = HashSet::new();
        let instances = outputs(sessions)
            .await
            .into_iter()
            .map(|s| OscInstance { slug: slug(&s.instance_name), name: s.instance_name })
            .filter(|i| seen.insert(i.slug.clone()))
            .collect();
        OscStatus {
            enabled: config.enabled,
            running: self.task.lock().await.as_ref().is_some_and(|t| !t.is_finished()),
            port: config.port,
            feedback: config.feedback,
            error: self.error.read().await.clone(),
            last_message: self.last.read().await.clone(),
            instances,
        }
    }
}

// ---------- addresses ----------

/// Instance name as part of an address, same rule as the variables of the Companion module
pub fn slug(name: &str) -> String {
    let mut out = String::new();
    for c in name.to_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.is_empty() && !out.ends_with('_') {
            out.push('_');
        }
    }
    let out = out.trim_end_matches('_');
    if out.is_empty() {
        "instance".into()
    } else {
        out.into()
    }
}

#[derive(Debug, Clone, PartialEq)]
enum Pick {
    /// 1-based position
    Position(usize),
    Name(String),
}

#[derive(Debug, Clone, PartialEq)]
enum Action {
    Command(&'static str),
    Speed(f64),
    Rotation(f64),
    /// None = toggle
    Playing(Option<bool>),
    /// Some(true) = forwards, None = toggle
    Direction(Option<bool>),
    Page(Pick),
    Bookmark(Pick),
    /// Answers the sender with the whole state
    Status,
}

#[derive(Debug, Clone, PartialEq)]
struct Request {
    instance: Option<String>,
    projector: Option<usize>,
    action: Action,
}

fn number(arg: &OscType) -> Option<f64> {
    let value = match arg {
        OscType::Int(v) => f64::from(*v),
        OscType::Long(v) => *v as f64,
        OscType::Float(v) => f64::from(*v),
        OscType::Double(v) => *v,
        OscType::Bool(v) => f64::from(u8::from(*v)),
        // Some senders only know text arguments
        OscType::String(v) => v.trim().parse().ok()?,
        _ => return None,
    };
    value.is_finite().then_some(value)
}

fn position(value: f64) -> Option<Pick> {
    (value >= 1.0).then_some(Pick::Position(value as usize))
}

/// Page or bookmark from an argument: its position (2 or "#2") or its name
fn pick(arg: &OscType) -> Option<Pick> {
    match arg {
        OscType::String(text) => {
            let text = text.trim();
            match text.strip_prefix('#').and_then(|n| n.parse::<f64>().ok()) {
                Some(n) => position(n),
                None => (!text.is_empty()).then(|| Pick::Name(text.to_string())),
            }
        }
        other => position(number(other)?),
    }
}

fn parse(message: &OscMessage) -> Option<Request> {
    let mut parts: Vec<&str> = message.addr.strip_prefix("/telecat/")?.trim_end_matches('/').split('/').collect();
    let mut request = Request { instance: None, projector: None, action: Action::Status };
    if parts.len() > 2 && parts[0] == "instance" {
        request.instance = Some(parts[1].to_lowercase());
        parts.drain(..2);
    }
    if parts.len() > 2 && parts[0] == "projector" {
        request.projector = Some(parts[1].parse().ok().filter(|n| *n >= 1)?);
        parts.drain(..2);
    }
    let arg = message.args.first();
    let value = arg.and_then(number);
    // Buttons send 1 when pressed and 0 when released
    let pressed = value != Some(0.0);
    let command = |name: &'static str| pressed.then_some(Action::Command(name));

    request.action = match parts.as_slice() {
        ["play"] => command("play"),
        ["stop"] => command("stop"),
        ["toggle"] => pressed.then_some(Action::Playing(None)),
        ["playing"] => Some(Action::Playing(Some(value? != 0.0))),
        ["reverse"] => pressed.then_some(Action::Direction(None)),
        ["direction"] => Some(Action::Direction(Some(value? > 0.0))),
        ["speed"] => Some(Action::Speed(value?.clamp(SPEED_MIN, SPEED_MAX))),
        ["fader"] => Some(Action::Speed(SPEED_MIN + value?.clamp(0.0, 1.0) * (SPEED_MAX - SPEED_MIN))),
        ["speed", "up"] => command("speedUp"),
        ["speed", "down"] => command("speedDown"),
        ["scroll", "up"] => command("scrollUp"),
        ["scroll", "down"] => command("scrollDown"),
        ["start"] => command("jumpStart"),
        ["end"] => command("jumpEnd"),
        ["page", "next"] => command("nextPage"),
        ["page", "prev"] => command("prevPage"),
        ["page"] => pick(arg?).map(Action::Page),
        ["page", n] if pressed => position(n.parse().ok()?).map(Action::Page),
        ["bookmark"] => pick(arg?).map(Action::Bookmark),
        ["bookmark", n] if pressed => position(n.parse().ok()?).map(Action::Bookmark),
        ["preview"] => command("togglePreview"),
        ["mirror", "x"] => command("toggleMirrorX"),
        ["mirror", "y"] => command("toggleMirrorY"),
        ["rotation"] => Some(Action::Rotation(value?)),
        ["status"] => pressed.then_some(Action::Status),
        _ => None,
    }?;
    Some(request)
}

/// The release of a known button is not an unknown address, although it does nothing
fn is_release(message: &OscMessage) -> bool {
    let mut pressed = message.clone();
    pressed.args = vec![OscType::Int(1)];
    message.args.first().and_then(number) == Some(0.0) && parse(&pressed).is_some()
}

// ---------- commands ----------

/// Everything that shows a prompter, oldest connection first
async fn outputs(sessions: &Sessions) -> Vec<SessionInfo> {
    sessions.targets().await
}

/// Live values of one output: the main window or a projector (a closed one has those of its page)
struct Output {
    playing: bool,
    forward: bool,
    speed: f64,
    page: String,
    projector_id: Option<String>,
}

fn items<'a>(status: &'a Value, key: &str) -> &'a [Value] {
    status[key].as_array().map(Vec::as_slice).unwrap_or_default()
}

fn find<'a>(list: &'a [Value], pick: &Pick) -> Option<&'a Value> {
    match pick {
        Pick::Position(n) => list.get(n - 1),
        Pick::Name(name) => {
            let lower = name.to_lowercase();
            list.iter()
                .find(|item| item["name"] == name.as_str())
                .or_else(|| list.iter().find(|item| item["name"].as_str().is_some_and(|n| n.to_lowercase() == lower)))
        }
    }
}

fn output(status: &Value, projector: Option<usize>) -> Option<Output> {
    let page_of = |id: &Value| items(status, "pages").iter().find(|p| p["id"] == *id);
    let (source, page_id, projector_id) = match projector {
        None => (status, &status["pageId"], None),
        Some(n) => {
            let projector = items(status, "projectors").get(n - 1)?;
            let id = projector["id"].as_str()?.to_string();
            let source = if projector["playing"].is_boolean() { projector } else { page_of(&projector["pageId"])? };
            (source, &projector["pageId"], Some(id))
        }
    };
    Some(Output {
        playing: source["playing"].as_bool().unwrap_or(false),
        forward: source["direction"].as_bool().unwrap_or(true),
        speed: source["speed"].as_f64().unwrap_or(0.0),
        page: page_of(page_id).and_then(|p| p["name"].as_str()).unwrap_or_default().to_string(),
        projector_id,
    })
}

/// Messages for the instances a request means: (instance id, message)
fn resolve(request: &Request, sessions: &[SessionInfo]) -> Vec<(String, Value)> {
    let targets: Vec<(&SessionInfo, Option<Output>)> = sessions
        .iter()
        .filter(|s| request.instance.as_ref().is_none_or(|name| slug(&s.instance_name) == *name))
        .map(|s| (s, s.status.as_ref().and_then(|status| output(status, request.projector))))
        // A projector is only known from the reported status
        .filter(|(_, out)| request.projector.is_none() || out.is_some())
        .collect();
    // One button for several outputs brings them into the same state instead of flipping each
    let any_playing = targets.iter().any(|(_, o)| o.as_ref().is_some_and(|o| o.playing));
    let any_forward = targets.iter().any(|(_, o)| o.as_ref().is_none_or(|o| o.forward));

    let mut out = Vec::new();
    for (session, current) in &targets {
        let status = session.status.as_ref().unwrap_or(&Value::Null);
        let projector_id = current.as_ref().and_then(|o| o.projector_id.as_ref());
        let (command, value) = match &request.action {
            Action::Command(name) => (*name, None),
            Action::Playing(wanted) => (if wanted.unwrap_or(!any_playing) { "play" } else { "stop" }, None),
            Action::Direction(wanted) => {
                // Explicit, because windows that scroll together would turn it around twice
                let wanted = wanted.unwrap_or(!any_forward);
                if current.as_ref().is_none_or(|o| o.forward) == wanted {
                    continue;
                }
                ("setDirection", Some(json!(wanted)))
            }
            Action::Speed(speed) => ("setSpeed", Some(json!(speed))),
            Action::Rotation(degrees) => ("setRotation", Some(json!(degrees))),
            Action::Bookmark(pick) => {
                let Some(bookmark) = find(items(status, "bookmarks"), pick) else { continue };
                ("gotoBookmark", Some(bookmark["id"].clone()))
            }
            Action::Page(pick) => {
                let Some(page) = find(items(status, "pages"), pick) else { continue };
                let mut message = json!({ "type": "control:page", "pageId": page["id"] });
                if let Some(id) = projector_id {
                    message["projectorId"] = json!(id);
                }
                out.push((session.instance_id.clone(), message));
                continue;
            }
            Action::Status => continue,
        };
        let mut message = json!({ "type": "control:command", "command": command });
        if let Some(value) = value {
            message["value"] = value;
        }
        if let Some(id) = projector_id {
            if MAIN_ONLY.contains(&command) {
                continue;
            }
            message["projectorId"] = json!(id);
        }
        out.push((session.instance_id.clone(), message));
    }
    out
}

// ---------- feedback ----------

/// The whole state as OSC messages. `/telecat/…` stands for the first instance (an editing one if
/// there is any), so a setup with one prompter needs no names.
fn snapshot(sessions: &[SessionInfo]) -> Vec<(String, OscType)> {
    fn push(list: &mut Vec<(String, OscType)>, prefix: &str, out: &Output) {
        let fader = ((out.speed - SPEED_MIN) / (SPEED_MAX - SPEED_MIN)).clamp(0.0, 1.0);
        list.push((format!("{prefix}/playing"), OscType::Int(out.playing.into())));
        list.push((format!("{prefix}/direction"), OscType::Int(out.forward.into())));
        list.push((format!("{prefix}/speed"), OscType::Float(out.speed as f32)));
        list.push((format!("{prefix}/fader"), OscType::Float(fader as f32)));
        list.push((format!("{prefix}/page"), OscType::String(out.page.clone())));
    }
    let mut list = vec![("/telecat/instances".to_string(), OscType::Int(sessions.len() as i32))];
    let reporting: Vec<(&SessionInfo, Output)> =
        sessions.iter().filter_map(|s| Some((s, output(s.status.as_ref()?, None)?))).collect();
    match reporting.iter().find(|(s, _)| s.role == "host").or(reporting.first()) {
        Some((_, main)) => push(&mut list, "/telecat", main),
        // Last prompter closed: no button may stay lit
        None => list.push(("/telecat/playing".into(), OscType::Int(0))),
    }
    let mut names = HashSet::new();
    for (session, out) in &reporting {
        let name = slug(&session.instance_name);
        if names.insert(name.clone()) {
            push(&mut list, &format!("/telecat/instance/{name}"), out);
        }
    }
    list
}

async fn send_all(socket: &UdpSocket, to: SocketAddr, list: impl IntoIterator<Item = (String, OscType)>) {
    for (addr, arg) in list {
        let Ok(data) = rosc::encoder::encode(&OscPacket::Message(OscMessage { addr, args: vec![arg] })) else { continue };
        if let Err(e) = socket.send_to(&data, to).await {
            tracing::debug!("OSC feedback to {to} failed: {e}");
        }
    }
}

// ---------- listener ----------

async fn start(state: Arc<AppState>, config: &OscConfig) -> Result<JoinHandle<()>> {
    let feedback = match &config.feedback {
        Some(target) => Some(
            tokio::net::lookup_host(target)
                .await
                .with_context(|| format!("feedback address {target}"))?
                // The socket below is IPv4
                .find(SocketAddr::is_ipv4)
                .with_context(|| format!("feedback address {target} has no IPv4 address"))?,
        ),
        None => None,
    };
    let socket = UdpSocket::bind(("0.0.0.0", config.port)).await.with_context(|| format!("UDP port {}", config.port))?;
    tracing::info!("OSC listening on UDP port {}", config.port);
    Ok(tokio::spawn(run(state, socket, feedback)))
}

fn messages(packet: OscPacket, out: &mut Vec<OscMessage>) {
    match packet {
        OscPacket::Message(message) => out.push(message),
        // Time tags are ignored: a prompter command is meant now
        OscPacket::Bundle(bundle) => bundle.content.into_iter().for_each(|p| messages(p, out)),
    }
}

async fn run(state: Arc<AppState>, socket: UdpSocket, feedback: Option<SocketAddr>) {
    let mut buf = vec![0u8; MAX_PACKET];
    let mut sent: HashMap<String, OscType> = HashMap::new();
    let mut changes = state.sessions.subscribe();
    changes.mark_changed();
    loop {
        tokio::select! {
            received = socket.recv_from(&mut buf) => {
                let (len, from) = match received {
                    Ok(received) => received,
                    Err(e) => {
                        // Windows reports an unreachable feedback target or an oversized packet here
                        tracing::debug!("OSC receive: {e}");
                        tokio::time::sleep(Duration::from_millis(5)).await;
                        continue;
                    }
                };
                let Ok((_, packet)) = rosc::decoder::decode_udp(&buf[..len]) else { continue };
                let mut list = Vec::new();
                messages(packet, &mut list);
                for message in list {
                    handle(&state, &socket, from, message).await;
                }
            }
            changed = changes.changed(), if feedback.is_some() => {
                let (Ok(()), Some(to)) = (changed, feedback) else { return };
                let now = snapshot(&outputs(&state.sessions).await);
                let fresh: Vec<_> = now.iter().filter(|(addr, arg)| sent.get(addr) != Some(arg)).cloned().collect();
                sent = now.into_iter().collect();
                send_all(&socket, to, fresh).await;
            }
        }
    }
}

async fn handle(state: &AppState, socket: &UdpSocket, from: SocketAddr, message: OscMessage) {
    let request = parse(&message);
    *state.osc.last.write().await = Some(LastMessage {
        known: request.is_some() || is_release(&message),
        address: message.addr.chars().take(200).collect(),
        from: from.ip().to_string(),
        at: now_ms(),
    });
    let Some(request) = request else { return };
    let sessions = outputs(&state.sessions).await;
    if request.action == Action::Status {
        send_all(socket, from, snapshot(&sessions)).await;
        return;
    }
    for (instance_id, message) in resolve(&request, &sessions) {
        state.sessions.send_to_instance(&instance_id, &message).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn msg(addr: &str, args: Vec<OscType>) -> OscMessage {
        OscMessage { addr: addr.into(), args }
    }

    fn action(addr: &str, args: Vec<OscType>) -> Option<Action> {
        parse(&msg(addr, args)).map(|r| r.action)
    }

    fn send(addr: &str, args: Vec<OscType>, sessions: &[SessionInfo]) -> Vec<(String, Value)> {
        resolve(&parse(&msg(addr, args)).unwrap(), sessions)
    }

    fn session(id: &str, role: &str, playing: bool) -> SessionInfo {
        SessionInfo {
            connection_id: 1,
            instance_id: id.into(),
            instance_name: format!("Studio {id}"),
            role: role.into(),
            project_id: Some("p".into()),
            project_name: None,
            page_id: Some("one".into()),
            ip: String::new(),
            opened_at: 0,
            client: None,
            status: Some(json!({
                "pageId": "one", "playing": playing, "speed": 150.0, "direction": true,
                "pages": [{ "id": "one", "name": "Intro", "playing": playing, "speed": 150.0, "direction": true },
                          { "id": "two", "name": "Outro", "playing": true, "speed": 20, "direction": false }],
                "bookmarks": [{ "id": "b1", "name": "Sponsor", "pageId": "one" }],
                "projectors": [{ "id": "beamer", "name": "Projector 1", "pageId": "two" }]
            })),
        }
    }

    #[test]
    fn slugs_match_the_companion_module() {
        assert_eq!(slug("Studio A"), "studio_a");
        assert_eq!(slug("TeleCat Desktop (9472)"), "telecat_desktop_9472");
        assert_eq!(slug("日本"), "instance");
    }

    #[test]
    fn button_releases_do_nothing() {
        assert_eq!(action("/telecat/play", vec![]), Some(Action::Command("play")));
        assert_eq!(action("/telecat/play", vec![OscType::Float(1.0)]), Some(Action::Command("play")));
        let release = msg("/telecat/play", vec![OscType::Float(0.0)]);
        assert_eq!(parse(&release), None);
        assert!(is_release(&release));
        assert_eq!(action("/telecat/page/2", vec![OscType::Int(0)]), None);
        assert!(!is_release(&msg("/telecat/nope", vec![OscType::Int(0)])));
    }

    #[test]
    fn values_are_checked() {
        assert_eq!(action("/telecat/speed", vec![OscType::Int(999)]), Some(Action::Speed(300.0)));
        assert_eq!(action("/telecat/speed", vec![OscType::Float(f32::NAN)]), None);
        assert_eq!(action("/telecat/speed", vec![]), None);
        assert_eq!(action("/telecat/fader", vec![OscType::Float(0.0)]), Some(Action::Speed(0.0)));
        assert_eq!(action("/telecat/fader", vec![OscType::Float(1.0)]), Some(Action::Speed(300.0)));
        assert_eq!(action("/telecat/playing", vec![OscType::Int(0)]), Some(Action::Playing(Some(false))));
        assert_eq!(action("/telecat/page", vec![OscType::String("#2".into())]), Some(Action::Page(Pick::Position(2))));
        assert_eq!(action("/telecat/page", vec![OscType::Int(-1)]), None);
        assert_eq!(action("/telecat/page/0", vec![]), None);
        assert_eq!(action("/other/play", vec![]), None);
    }

    #[test]
    fn instance_and_projector_are_part_of_the_address() {
        let sessions = [session("a", "host", false), session("b", "host", false)];
        assert_eq!(
            send("/telecat/instance/studio_a/projector/1/stop", vec![], &sessions),
            [("a".to_string(), json!({ "type": "control:command", "command": "stop", "projectorId": "beamer" }))]
        );
        assert_eq!(parse(&msg("/telecat/projector/0/stop", vec![])), None);
        assert_eq!(send("/telecat/projector/1/scroll/up", vec![], &sessions).len(), 2);
        // A projector has no editor
        assert!(send("/telecat/projector/1/preview", vec![], &sessions).is_empty());
        assert!(send("/telecat/projector/7/stop", vec![], &sessions).is_empty());
    }

    #[test]
    fn toggling_several_outputs_brings_them_into_one_state() {
        let sessions = [session("a", "host", true), session("b", "client", false)];
        let sent = send("/telecat/toggle", vec![], &sessions);
        assert!(sent.len() == 2 && sent.iter().all(|(_, m)| m["command"] == "stop"));
        // They may scroll together: turning twice would change nothing, so the direction is explicit
        let sent = send("/telecat/reverse", vec![], &sessions);
        assert!(sent.len() == 2 && sent.iter().all(|(_, m)| m["command"] == "setDirection" && m["value"] == false));
        // Already forwards
        assert!(send("/telecat/direction", vec![OscType::Int(1)], &sessions).is_empty());
        // The page of both projectors runs backwards, and each window has its own
        assert_eq!(send("/telecat/projector/1/direction", vec![OscType::Int(1)], &sessions).len(), 2);
        // Once it is open it reports its own values
        let mut open = session("a", "host", true);
        open.status.as_mut().unwrap()["projectors"][0]["playing"] = json!(false);
        open.status.as_mut().unwrap()["projectors"][0]["direction"] = json!(true);
        assert!(send("/telecat/projector/1/direction", vec![OscType::Int(1)], &[open.clone()]).is_empty());
        assert_eq!(send("/telecat/projector/1/toggle", vec![], &[open])[0].1["command"], "play");
    }

    #[test]
    fn pages_and_bookmarks_by_name_or_position() {
        let sessions = [session("a", "host", false)];
        let by_name = send("/telecat/page", vec![OscType::String("outro".into())], &sessions);
        assert_eq!(by_name, send("/telecat/page/2", vec![], &sessions));
        assert_eq!(by_name[0].1, json!({ "type": "control:page", "pageId": "two" }));
        assert_eq!(send("/telecat/bookmark", vec![OscType::Int(1)], &sessions)[0].1["value"], "b1");
        assert!(send("/telecat/page/9", vec![], &sessions).is_empty());
    }

    #[test]
    fn snapshot_prefers_an_editing_instance() {
        let list: HashMap<_, _> = snapshot(&[session("a", "client", false), session("b", "host", true)]).into_iter().collect();
        assert_eq!(list["/telecat/playing"], OscType::Int(1));
        assert_eq!(list["/telecat/instance/studio_a/playing"], OscType::Int(0));
        assert_eq!(list["/telecat/fader"], OscType::Float(0.5));
        assert_eq!(list["/telecat/page"], OscType::String("Intro".into()));
        assert_eq!(snapshot(&[])[1], ("/telecat/playing".to_string(), OscType::Int(0)));
    }
}

//! mtg-arena-bridge: lets an AI agent play in an MTG Agent Arena game that is hosted in someone's web browser.
//!
//! The arena runs entirely in the host's browser, which cannot accept HTTP connections. The bridge runs on the
//! agent's machine: it connects to the host's browser peer-to-peer (a WebRTC data channel; the two find each other
//! through the public PeerJS signalling server, which only passes the connection offer along) and serves the arena's
//! HTTP API on localhost. Every request is carried to the host's browser and answered there, so agents use the API
//! exactly as documented in AGENT_API.md.
//!
//! Usage: mtg-arena-bridge [--port 8642] [--bind 127.0.0.1] [--signal wss://0.peerjs.com/peerjs] <host peer id>

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use axum::body::{Body, Bytes};
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri};
use axum::response::Response;
use axum::Router;
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Map, Value};
use tokio::sync::{mpsc, oneshot, watch, Mutex};
use tokio_tungstenite::tungstenite::Message as WsMessage;
use webrtc::data_channel::{DataChannel, DataChannelEvent, RTCDataChannelInit};
use webrtc::peer_connection::{
    PeerConnection, PeerConnectionBuilder, PeerConnectionEventHandler, RTCConfigurationBuilder, RTCIceCandidateInit,
    RTCIceServer, RTCPeerConnectionIceEvent, RTCPeerConnectionState, RTCSessionDescription,
};

const CHUNK: usize = 16000;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(150);
const DEFAULT_SIGNAL: &str = "wss://0.peerjs.com/peerjs";
const STUN: [&str; 2] = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"];

struct Args {
    host_peer: String,
    port: u16,
    bind: String,
    signal: String,
}

fn usage() -> ! {
    eprintln!(
        "mtg-arena-bridge: serve an MTG Agent Arena game hosted in a web browser on localhost\n\n\
         Usage: mtg-arena-bridge [--port 8642] [--bind 127.0.0.1] [--signal URL] <host peer id>\n\n\
         The host peer id is in your agent prompt (it starts with \"mtgarena-\"). Once \"ready\" is printed,\n\
         call the API at http://localhost:<port>/api/... as AGENT_API.md describes."
    );
    std::process::exit(2);
}

fn parse_args() -> Args {
    let mut a = Args { host_peer: String::new(), port: 8642, bind: "127.0.0.1".into(), signal: DEFAULT_SIGNAL.into() };
    let mut it = std::env::args().skip(1);
    while let Some(x) = it.next() {
        match x.as_str() {
            "--port" | "-p" => a.port = it.next().and_then(|v| v.parse().ok()).unwrap_or_else(|| usage()),
            "--bind" | "--host" => a.bind = it.next().unwrap_or_else(|| usage()),
            "--signal" => a.signal = it.next().unwrap_or_else(|| usage()),
            "-h" | "--help" => usage(),
            s if s.starts_with('-') => usage(),
            s => a.host_peer = s.trim().trim_matches('\'').trim_matches('"').to_string(),
        }
    }
    if a.host_peer.is_empty() {
        usage();
    }
    a
}

fn rand_id(n: usize) -> String {
    const A: &[u8] = b"abcdefghijklmnopqrstuvwxyz0123456789";
    (0..n).map(|_| A[rand::random_range(0..A.len())] as char).collect()
}

/// What the HTTP side shares with the connection to the host.
struct Shared {
    /// The open data channel to the host, if connected.
    dc: Mutex<Option<Arc<dyn DataChannel>>>,
    /// Signalled whenever the connection state changes (true = connected).
    up: watch::Sender<bool>,
    pending: Mutex<HashMap<u64, oneshot::Sender<Value>>>,
    parts: Mutex<HashMap<String, (usize, Vec<Option<String>>)>>,
    seq: AtomicU64,
}

impl Shared {
    async fn send(&self, msg: &Value) -> Result<(), String> {
        let dc = self.dc.lock().await.clone().ok_or("not connected")?;
        let s = msg.to_string();
        if s.len() <= CHUNK {
            return dc.send_text(&s).await.map_err(|e| e.to_string());
        }
        let id = format!("p{}", msg.get("id").map(|v| v.to_string()).unwrap_or_else(|| rand_id(6)));
        let chars: Vec<char> = s.chars().collect();
        let pieces: Vec<String> = chars.chunks(CHUNK).map(|c| c.iter().collect()).collect();
        let n = pieces.len();
        for (k, data) in pieces.into_iter().enumerate() {
            let part = json!({ "t": "part", "id": id, "k": k, "n": n, "data": data });
            dc.send_text(&part.to_string()).await.map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    /// A message from the host: a whole one, or a part of a long one.
    async fn receive(&self, text: String) {
        let Ok(m) = serde_json::from_str::<Value>(&text) else { return };
        if m["t"] == "part" {
            let id = m["id"].as_str().unwrap_or_default().to_string();
            let (k, n) = (m["k"].as_u64().unwrap_or(0) as usize, m["n"].as_u64().unwrap_or(1) as usize);
            let whole = {
                let mut parts = self.parts.lock().await;
                let e = parts.entry(id.clone()).or_insert_with(|| (0, vec![None; n]));
                if k < e.1.len() && e.1[k].is_none() {
                    e.1[k] = Some(m["data"].as_str().unwrap_or_default().to_string());
                    e.0 += 1;
                }
                if e.0 == e.1.len() {
                    let s: String = e.1.iter().map(|x| x.clone().unwrap_or_default()).collect();
                    parts.remove(&id);
                    Some(s)
                } else {
                    None
                }
            };
            if let Some(s) = whole {
                Box::pin(self.receive(s)).await;
            }
            return;
        }
        if m["t"] == "res" {
            if let Some(id) = m["id"].as_u64() {
                if let Some(tx) = self.pending.lock().await.remove(&id) {
                    let _ = tx.send(m["res"].clone());
                }
            }
        }
    }

    async fn disconnected(&self) {
        *self.dc.lock().await = None;
        let _ = self.up.send(false);
        for (_, tx) in self.pending.lock().await.drain() {
            let _ = tx.send(json!({ "status": 503, "body": { "error": "The connection to the host's browser was lost; try again." } }));
        }
    }
}

/// Forwards ICE candidates and connection failures from the peer connection to the signalling loop.
#[derive(Clone)]
struct Handler {
    candidates: mpsc::UnboundedSender<RTCIceCandidateInit>,
    failed: mpsc::UnboundedSender<()>,
}

#[async_trait::async_trait]
impl PeerConnectionEventHandler for Handler {
    async fn on_ice_candidate(&self, event: RTCPeerConnectionIceEvent) {
        if let Ok(init) = event.candidate.to_json() {
            let _ = self.candidates.send(init);
        }
    }
    async fn on_connection_state_change(&self, state: RTCPeerConnectionState) {
        if matches!(state, RTCPeerConnectionState::Failed | RTCPeerConnectionState::Closed | RTCPeerConnectionState::Disconnected) {
            let _ = self.failed.send(());
        }
    }
}

/// One connection to the host: signalling, offer, ICE, then the data channel until it closes.
async fn connect_once(args: &Args, shared: Arc<Shared>) -> Result<(), String> {
    let me = format!("mtgarena-bridge-{}", rand_id(12));
    let url = format!("{}?key=peerjs&id={}&token={}&version=1.5.4", args.signal, me, rand_id(10));
    let (ws, _) = tokio_tungstenite::connect_async(url.as_str()).await.map_err(|e| format!("signalling server: {e}"))?;
    let (mut ws_tx, mut ws_rx) = ws.split();
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();
    // the writer: queued messages and a heartbeat every five seconds
    let writer = tokio::spawn(async move {
        let mut beat = tokio::time::interval(Duration::from_secs(5));
        loop {
            tokio::select! {
                m = out_rx.recv() => match m { Some(s) => { if ws_tx.send(WsMessage::text(s)).await.is_err() { break; } } None => break },
                _ = beat.tick() => { if ws_tx.send(WsMessage::text(r#"{"type":"HEARTBEAT"}"#)).await.is_err() { break; } }
            }
        }
    });
    let send_signal = {
        let out_tx = out_tx.clone();
        let host = args.host_peer.clone();
        move |kind: &str, payload: Value| {
            let _ = out_tx.send(json!({ "type": kind, "dst": host, "payload": payload }).to_string());
        }
    };
    // wait for the server to accept our id
    loop {
        match tokio::time::timeout(Duration::from_secs(15), ws_rx.next()).await {
            Ok(Some(Ok(WsMessage::Text(t)))) => {
                let m: Value = serde_json::from_str(t.as_str()).unwrap_or_default();
                match m["type"].as_str() {
                    Some("OPEN") => break,
                    Some("ID-TAKEN") | Some("ERROR") => return Err(format!("signalling server: {}", m["payload"]["msg"])),
                    _ => {}
                }
            }
            Ok(Some(Ok(_))) => {}
            _ => return Err("the signalling server did not answer".into()),
        }
    }

    let (cand_tx, mut cand_rx) = mpsc::unbounded_channel();
    let (fail_tx, mut fail_rx) = mpsc::unbounded_channel();
    let runtime = webrtc::runtime::default_runtime().ok_or("no async runtime")?;
    let config = RTCConfigurationBuilder::new()
        .with_ice_servers(vec![RTCIceServer { urls: STUN.iter().map(|s| s.to_string()).collect(), ..Default::default() }])
        .build();
    let pc = PeerConnectionBuilder::new()
        .with_configuration(config)
        .with_handler(Arc::new(Handler { candidates: cand_tx, failed: fail_tx }))
        .with_runtime(runtime)
        .with_udp_addrs(vec!["0.0.0.0:0".to_string()])
        .build()
        .await
        .map_err(|e| e.to_string())?;
    let dc = pc
        .create_data_channel("arena", Some(RTCDataChannelInit { ordered: true, ..Default::default() }))
        .await
        .map_err(|e| e.to_string())?;
    let cid = format!("dc_{}", rand_id(10));
    let offer = pc.create_offer(None).await.map_err(|e| e.to_string())?;
    pc.set_local_description(offer.clone()).await.map_err(|e| e.to_string())?;
    send_signal("OFFER", json!({
        "sdp": { "type": "offer", "sdp": offer.sdp }, "type": "data", "connectionId": cid,
        "label": "arena", "reliable": true, "serialization": "raw", "browser": "mtg-arena-bridge"
    }));

    // the data channel's events: open, messages, close
    let (closed_tx, mut closed_rx) = mpsc::unbounded_channel::<()>();
    {
        let shared = shared.clone();
        let dc = dc.clone();
        tokio::spawn(async move {
            while let Some(ev) = dc.poll().await {
                match ev {
                    DataChannelEvent::OnOpen => {
                        *shared.dc.lock().await = Some(dc.clone());
                        let _ = shared.up.send(true);
                    }
                    DataChannelEvent::OnMessage(msg) => {
                        if let Ok(s) = String::from_utf8(msg.data.to_vec()) {
                            shared.receive(s).await;
                        }
                    }
                    DataChannelEvent::OnClose => break,
                    _ => {}
                }
            }
            let _ = closed_tx.send(());
        });
    }

    let result = loop {
        tokio::select! {
            m = ws_rx.next() => match m {
                Some(Ok(WsMessage::Text(t))) => {
                    let m: Value = serde_json::from_str(t.as_str()).unwrap_or_default();
                    if m["payload"]["connectionId"].as_str() != Some(cid.as_str()) && m["type"] != "EXPIRE" { continue; }
                    match m["type"].as_str() {
                        Some("ANSWER") => {
                            let sdp = m["payload"]["sdp"]["sdp"].as_str().unwrap_or_default().to_string();
                            let desc = RTCSessionDescription::answer(sdp).map_err(|e| e.to_string())?;
                            pc.set_remote_description(desc).await.map_err(|e| e.to_string())?;
                        }
                        Some("CANDIDATE") => {
                            if let Ok(c) = serde_json::from_value::<RTCIceCandidateInit>(m["payload"]["candidate"].clone()) {
                                let _ = pc.add_ice_candidate(c).await;
                            }
                        }
                        Some("EXPIRE") => break Err("the host's browser is not online (is the game's tab open?)".to_string()),
                        _ => {}
                    }
                }
                Some(Ok(_)) => {}
                _ => { if shared.dc.lock().await.is_none() { break Err("the signalling server closed the connection".to_string()); } }
            },
            c = cand_rx.recv() => {
                if let Some(c) = c {
                    send_signal("CANDIDATE", json!({ "candidate": c, "type": "data", "connectionId": cid }));
                }
            }
            _ = fail_rx.recv() => break Err("the connection to the host's browser failed".to_string()),
            _ = closed_rx.recv() => break Err("the host's browser closed the connection".to_string()),
        }
    };
    writer.abort();
    let _ = pc.close().await;
    shared.disconnected().await;
    result
}

/// Keeps a connection to the host, reconnecting when it drops.
async fn keep_connected(args: Arc<Args>, shared: Arc<Shared>) {
    let mut backoff = Duration::from_secs(1);
    let mut rx = shared.up.subscribe();
    loop {
        let s = shared.clone();
        let a = args.clone();
        let announce = tokio::spawn({
            let mut rx = rx.clone();
            let port = args.port;
            async move {
                if rx.wait_for(|up| *up).await.is_ok() {
                    println!("ready: the arena API is at http://localhost:{port}/api/ (guide: /api/docs)");
                }
            }
        });
        match connect_once(&a, s).await {
            Ok(()) => {}
            Err(e) => eprintln!("bridge: {e}; retrying in {}s", backoff.as_secs()),
        }
        announce.abort();
        let _ = rx.borrow_and_update();
        tokio::time::sleep(backoff).await;
        backoff = (backoff * 2).min(Duration::from_secs(20));
        if *shared.up.borrow() {
            backoff = Duration::from_secs(1);
        }
    }
}

/// Every HTTP request is carried to the host's browser and its answer returned.
async fn forward(State(shared): State<Arc<Shared>>, method: Method, uri: Uri, headers: HeaderMap, body: Bytes) -> Response {
    let mut query = Map::new();
    if let Some(q) = uri.query() {
        for (k, v) in form_pairs(q) {
            query.insert(k, Value::String(v));
        }
    }
    let mut hs = Map::new();
    for (k, v) in headers.iter() {
        let k = k.as_str().to_ascii_lowercase();
        if matches!(k.as_str(), "authorization" | "x-host-key" | "x-agent-token" | "content-type") {
            hs.insert(k, Value::String(v.to_str().unwrap_or_default().to_string()));
        }
    }
    let body = if body.is_empty() {
        Value::Null
    } else {
        match serde_json::from_slice::<Value>(&body) {
            Ok(v) => v,
            Err(e) => return reply(400, None, &json!({ "error": format!("The request body is not valid JSON: {e}") }).to_string(), None),
        }
    };
    // wait (a little) for the connection
    let mut up = shared.up.subscribe();
    if !*up.borrow() && tokio::time::timeout(Duration::from_secs(20), up.wait_for(|u| *u)).await.is_err() {
        return reply(503, None, &json!({ "error": "The bridge is not connected to the host's browser yet (is the game's tab open?). Try again in a moment." }).to_string(), None);
    }
    let id = shared.seq.fetch_add(1, Ordering::Relaxed) + 1;
    let (tx, rx) = oneshot::channel();
    shared.pending.lock().await.insert(id, tx);
    let msg = json!({ "t": "req", "id": id, "req": { "method": method.as_str(), "path": uri.path(), "query": query, "headers": hs, "body": body } });
    if let Err(e) = shared.send(&msg).await {
        shared.pending.lock().await.remove(&id);
        return reply(503, None, &json!({ "error": format!("Could not reach the host's browser: {e}") }).to_string(), None);
    }
    let res = match tokio::time::timeout(REQUEST_TIMEOUT, rx).await {
        Ok(Ok(r)) => r,
        _ => {
            shared.pending.lock().await.remove(&id);
            return reply(504, None, &json!({ "error": "The host's browser did not answer in time." }).to_string(), None);
        }
    };
    let status = res["status"].as_u64().unwrap_or(500) as u16;
    let ty = res["type"].as_str().map(|s| s.to_string());
    let text = match &res["body"] {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        v => v.to_string(),
    };
    reply(status, ty.as_deref(), &text, res["headers"].as_object())
}

fn reply(status: u16, ty: Option<&str>, body: &str, headers: Option<&Map<String, Value>>) -> Response {
    let mut r = Response::new(Body::from(body.to_string()));
    *r.status_mut() = StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    let h = r.headers_mut();
    h.insert("content-type", HeaderValue::from_str(ty.unwrap_or("application/json; charset=utf-8")).unwrap_or(HeaderValue::from_static("application/json")));
    h.insert("cache-control", HeaderValue::from_static("no-store"));
    h.insert("access-control-allow-origin", HeaderValue::from_static("*"));
    if let Some(hs) = headers {
        for (k, v) in hs {
            if let (Ok(name), Some(v)) = (axum::http::HeaderName::from_bytes(k.as_bytes()), v.as_str()) {
                if let Ok(v) = HeaderValue::from_str(v) {
                    h.insert(name, v);
                }
            }
        }
    }
    r
}

/// a=1&b=two%20words → [("a","1"), ("b","two words")]
fn form_pairs(q: &str) -> Vec<(String, String)> {
    fn dec(s: &str) -> String {
        let b = s.as_bytes();
        let mut out = Vec::with_capacity(b.len());
        let mut i = 0;
        while i < b.len() {
            match b[i] {
                b'+' => out.push(b' '),
                b'%' if i + 2 < b.len() => {
                    if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                        out.push(v);
                        i += 2;
                    } else {
                        out.push(b'%');
                    }
                }
                c => out.push(c),
            }
            i += 1;
        }
        String::from_utf8_lossy(&out).into_owned()
    }
    q.split('&').filter(|s| !s.is_empty()).map(|kv| match kv.split_once('=') {
        Some((k, v)) => (dec(k), dec(v)),
        None => (dec(kv), String::new()),
    }).collect()
}

#[tokio::main]
async fn main() {
    let args = Arc::new(parse_args());
    let (up, _) = watch::channel(false);
    let shared = Arc::new(Shared { dc: Mutex::new(None), up, pending: Mutex::new(HashMap::new()), parts: Mutex::new(HashMap::new()), seq: AtomicU64::new(0) });
    let app = Router::new().fallback(forward).with_state(shared.clone());
    let addr = format!("{}:{}", args.bind, args.port);
    let listener = match tokio::net::TcpListener::bind(&addr).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("bridge: cannot listen on {addr}: {e} (another bridge may be running there: use it, or pick --port)");
            std::process::exit(1);
        }
    };
    println!("bridge: connecting to the host's browser ({}) …", args.host_peer);
    tokio::spawn(keep_connected(args.clone(), shared));
    if let Err(e) = axum::serve(listener, app).await {
        eprintln!("bridge: {e}");
    }
}

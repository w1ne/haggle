//! Shared test helpers: a mock Gemini Live server, the bridge, and a phone.
#![allow(dead_code, clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::collections::HashMap;
use std::f32::consts::PI;
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use futures_util::{SinkExt as _, StreamExt as _};
use pariti_bridge::audio::mulaw;
use pariti_bridge::{Config, serve};
use serde_json::{Value, json};
use tokio::net::{TcpListener, TcpSocket, TcpStream};
use tokio::sync::mpsc;
use tokio::time::{Instant, timeout};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, client_async, connect_async};

pub const SECRET: &str = "test-voice-secret";
pub const API_KEY: &str = "test-gemini-key";
pub const WAIT: Duration = Duration::from_secs(5);

// ---- Mock Gemini

/// A Live API server on localhost. Answers `setup` with `setupComplete`; everything
/// else is up to the test.
pub struct MockGemini {
    pub url: String,
    connections: mpsc::UnboundedReceiver<MockConnection>,
}

pub struct MockConnection {
    /// The query string of the WebSocket request (holds the key).
    pub query: String,
    received: mpsc::UnboundedReceiver<Value>,
    to_bridge: mpsc::UnboundedSender<Message>,
}

impl MockGemini {
    pub async fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}/ws/live", listener.local_addr().unwrap());
        let (sender, connections) = mpsc::unbounded_channel();
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                let sender = sender.clone();
                tokio::spawn(serve_connection(stream, sender));
            }
        });
        Self { url, connections }
    }

    pub async fn next_connection(&mut self) -> MockConnection {
        timeout(WAIT, self.connections.recv())
            .await
            .expect("no connection to the mock Gemini")
            .unwrap()
    }
}

async fn serve_connection(stream: TcpStream, connections: mpsc::UnboundedSender<MockConnection>) {
    let mut query = String::new();
    let callback = |request: &tokio_tungstenite::tungstenite::handshake::server::Request,
                    response| {
        query = request.uri().query().unwrap_or_default().to_owned();
        Ok(response)
    };
    let mut socket = tokio_tungstenite::accept_hdr_async(stream, callback)
        .await
        .unwrap();
    let (received_sender, received) = mpsc::unbounded_channel();
    let (to_bridge, mut outgoing) = mpsc::unbounded_channel::<Message>();
    connections
        .send(MockConnection {
            query,
            received,
            to_bridge,
        })
        .unwrap();
    loop {
        tokio::select! {
            frame = socket.next() => {
                let Some(Ok(frame)) = frame else { break };
                let text = match frame {
                    Message::Text(text) => text.to_string(),
                    Message::Binary(bytes) => String::from_utf8(bytes.to_vec()).unwrap(),
                    Message::Close(_) => break,
                    _ => continue,
                };
                let value: Value = serde_json::from_str(&text).unwrap();
                if value.get("setup").is_some() {
                    socket.send(Message::text(r#"{"setupComplete":{}}"#)).await.unwrap();
                }
                let _ = received_sender.send(value);
            }
            message = outgoing.recv() => {
                let Some(message) = message else { break };
                if socket.send(message).await.is_err() { break; }
            }
        }
    }
}

impl MockConnection {
    pub fn send(&self, value: &Value) {
        self.to_bridge
            .send(Message::text(value.to_string()))
            .unwrap();
    }

    /// The next message from the bridge.
    pub async fn next_message(&mut self) -> Value {
        timeout(WAIT, self.received.recv())
            .await
            .expect("no message from the bridge")
            .expect("the bridge closed the model socket")
    }

    /// The next message that is not `realtimeInput.audio`.
    pub async fn next_control_message(&mut self) -> Value {
        loop {
            let message = self.next_message().await;
            if !is_audio(&message) {
                return message;
            }
        }
    }

    /// A message within `wait`, or `None`.
    pub async fn try_next_message(&mut self, wait: Duration) -> Option<Value> {
        timeout(wait, self.received.recv()).await.ok().flatten()
    }

    /// True when the bridge closes the socket within `wait`.
    pub async fn closes_within(&mut self, wait: Duration) -> bool {
        let deadline = Instant::now() + wait;
        while let Ok(message) = timeout(deadline - Instant::now(), self.received.recv()).await {
            if message.is_none() {
                return true;
            }
        }
        false
    }

    pub fn send_audio(&self, milliseconds: usize) {
        self.send(&model_audio(milliseconds));
    }
}

pub fn is_audio(message: &Value) -> bool {
    message["realtimeInput"].get("audio").is_some()
}

pub fn model_audio(milliseconds: usize) -> Value {
    json!({"serverContent": {"modelTurn": {"parts": [
        {"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": pcm_24k_tone_base64(milliseconds)}}
    ]}}})
}

/// Model audio in which every sample is `level`, so a test can tell answers apart.
pub fn model_audio_level(milliseconds: usize, level: i16) -> Value {
    let bytes: Vec<u8> = (0..milliseconds * 24)
        .flat_map(|_| level.to_le_bytes())
        .collect();
    json!({"serverContent": {"modelTurn": {"parts": [
        {"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": STANDARD.encode(bytes)}}
    ]}}})
}

/// A 1 kHz tone at 24 kHz, little-endian PCM16, base64.
#[allow(clippy::cast_precision_loss, clippy::cast_possible_truncation)]
pub fn pcm_24k_tone_base64(milliseconds: usize) -> String {
    let bytes: Vec<u8> = (0..milliseconds * 24)
        .flat_map(|index| {
            let time = index as f32 / 24_000.0;
            let sample = (8_000.0 * (2.0 * PI * 1_000.0 * time).sin()) as i16;
            sample.to_le_bytes()
        })
        .collect();
    STANDARD.encode(bytes)
}

// ---- Bridge

pub struct Bridge {
    pub http: String,
    pub ws: String,
    pub client: reqwest::Client,
}

pub async fn start_bridge(gemini_url: &str, extra: &[(&str, &str)]) -> Bridge {
    let mut variables: HashMap<String, String> = HashMap::from([
        ("VOICE_SECRET".to_owned(), SECRET.to_owned()),
        ("GEMINI_API_KEY".to_owned(), API_KEY.to_owned()),
        ("GEMINI_WS_URL".to_owned(), gemini_url.to_owned()),
    ]);
    for (name, value) in extra {
        variables.insert((*name).to_owned(), (*value).to_owned());
    }
    let config = Config::from_lookup(|name| variables.get(name).cloned()).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { serve(config, listener).await.unwrap() });
    Bridge {
        http: format!("http://{address}"),
        ws: format!("ws://{address}"),
        client: reqwest::Client::new(),
    }
}

impl Bridge {
    pub async fn post_call(&self) -> String {
        let response = self
            .client
            .post(format!("{}/call", self.http))
            .header("x-voice-secret", SECRET)
            .json(&json!({"to": "", "customer": "Anna", "job": "Price for painting a room."}))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 200);
        let body: Value = response.json().await.unwrap();
        body["id"].as_str().unwrap().to_owned()
    }

    pub async fn get_json(&self, path: &str) -> Value {
        let response = self
            .client
            .get(format!("{}{path}", self.http))
            .header("x-voice-secret", SECRET)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 200, "GET {path}");
        response.json().await.unwrap()
    }

    /// Polls `GET /calls/{id}` until the status is `status`.
    pub async fn wait_for_status(&self, id: &str, status: &str) -> Value {
        let deadline = Instant::now() + WAIT;
        loop {
            let call = self.get_json(&format!("/calls/{id}")).await;
            if call["status"] == status {
                return call;
            }
            assert!(
                Instant::now() < deadline,
                "status stayed {}",
                call["status"]
            );
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    /// Polls `GET /stats` until `check` passes.
    pub async fn wait_for_stats(&self, check: impl Fn(&Value) -> bool) -> Value {
        let deadline = Instant::now() + WAIT;
        loop {
            let stats = self.get_json("/stats").await;
            if check(&stats) {
                return stats;
            }
            assert!(Instant::now() < deadline, "stats never matched: {stats}");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }
}

// ---- Phone

pub struct Phone {
    socket: WebSocketStream<MaybeTlsStream<TcpStream>>,
}

#[derive(Debug)]
pub enum PhoneEvent {
    Message(Value),
    Closed,
    Silent,
}

impl Phone {
    /// Connects to `/media` and sends `connected` and `start` for `id`.
    pub async fn attach(bridge: &Bridge, id: &str) -> Self {
        let (socket, _) = connect_async(format!("{}/media", bridge.ws)).await.unwrap();
        Self::start(socket, id).await
    }

    /// Like [`Phone::attach`], with a small TCP receive buffer, so the bridge's writes
    /// block soon when the test stops reading.
    pub async fn attach_with_receive_buffer(bridge: &Bridge, id: &str, bytes: u32) -> Self {
        let address = bridge.ws.trim_start_matches("ws://").parse().unwrap();
        let tcp = TcpSocket::new_v4().unwrap();
        tcp.set_recv_buffer_size(bytes).unwrap();
        let stream = tcp.connect(address).await.unwrap();
        let (socket, _) = client_async(
            format!("{}/media", bridge.ws),
            MaybeTlsStream::Plain(stream),
        )
        .await
        .unwrap();
        Self::start(socket, id).await
    }

    async fn start(socket: WebSocketStream<MaybeTlsStream<TcpStream>>, id: &str) -> Self {
        let mut phone = Self { socket };
        phone
            .send(&json!({"event": "connected", "protocol": "Call", "version": "1.0.0"}))
            .await;
        phone
            .send(&json!({"event": "start", "streamSid": "MZtest", "start": {
                "streamSid": "MZtest", "callSid": "CA00000000000000000000000000000001", "tracks": ["inbound"],
                "customParameters": {"id": id}
            }}))
            .await;
        phone
    }

    pub async fn send(&mut self, value: &Value) {
        self.socket
            .send(Message::text(value.to_string()))
            .await
            .unwrap();
    }

    /// One 20 ms frame of a square wave at `level` (0 for silence).
    pub async fn send_frame(&mut self, level: i16) {
        let samples: Vec<i16> = (0..160)
            .map(|index| if index % 2 == 0 { level } else { -level })
            .collect();
        let mut codes = Vec::new();
        mulaw::encode_into(&samples, &mut codes);
        self.send(&json!({"event": "media", "streamSid": "MZtest",
            "media": {"track": "inbound", "payload": STANDARD.encode(codes)}}))
            .await;
    }

    pub async fn send_frames(&mut self, level: i16, count: usize) {
        for _ in 0..count {
            self.send_frame(level).await;
        }
    }

    pub async fn echo_mark(&mut self, name: &str) {
        self.send(&json!({"event": "mark", "streamSid": "MZtest", "mark": {"name": name}}))
            .await;
    }

    pub async fn next_event(&mut self, wait: Duration) -> PhoneEvent {
        loop {
            match timeout(wait, self.socket.next()).await {
                Err(_) => return PhoneEvent::Silent,
                Ok(None | Some(Err(_) | Ok(Message::Close(_)))) => return PhoneEvent::Closed,
                Ok(Some(Ok(Message::Text(text)))) => {
                    return PhoneEvent::Message(serde_json::from_str(text.as_str()).unwrap());
                }
                Ok(Some(Ok(_))) => {}
            }
        }
    }

    /// The next message, which must arrive.
    pub async fn next_message(&mut self) -> Value {
        match self.next_event(WAIT).await {
            PhoneEvent::Message(value) => value,
            other => panic!("expected a message from the bridge, got {other:?}"),
        }
    }
}

/// The mu-law bytes of a `media` message.
pub fn media_payload(message: &Value) -> Vec<u8> {
    assert_eq!(message["event"], "media", "not media: {message}");
    STANDARD
        .decode(message["media"]["payload"].as_str().unwrap())
        .unwrap()
}

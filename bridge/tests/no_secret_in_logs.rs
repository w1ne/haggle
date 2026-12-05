//! Runs the `pariti-bridge` binary with `RUST_LOG=trace` and checks that no secret
//! reaches its output, also not through the log records of dependencies.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

mod common;

use std::io::{BufRead as _, BufReader, Read};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use common::{MockGemini, WAIT};
use serde_json::json;
use tokio::sync::mpsc;
use tokio::time::timeout;

const LEAK_API_KEY: &str = "LEAKCHECK-gemini-key-7f3a9c41";
const LEAK_VOICE_SECRET: &str = "LEAKCHECK-voice-secret-51d2e8b0";

/// Copies a pipe into `output` and sends each line on `lines`.
fn collect(
    pipe: impl Read + Send + 'static,
    output: Arc<Mutex<Vec<u8>>>,
    lines: mpsc::UnboundedSender<String>,
) -> JoinHandle<()> {
    std::thread::spawn(move || {
        let mut reader = BufReader::new(pipe);
        let mut line = Vec::new();
        while reader.read_until(b'\n', &mut line).unwrap_or(0) > 0 {
            output.lock().unwrap().extend_from_slice(&line);
            let _ = lines.send(String::from_utf8_lossy(&line).into_owned());
            line.clear();
        }
    })
}

/// The address in the bridge's "listening on <address>" line.
async fn listening_address(lines: &mut mpsc::UnboundedReceiver<String>) -> String {
    loop {
        let line = timeout(WAIT, lines.recv())
            .await
            .expect("the bridge did not say where it listens")
            .expect("the bridge output ended before it listened");
        if let Some((_, rest)) = line.split_once("listening on ") {
            return rest
                .chars()
                .take_while(|character| {
                    character.is_ascii_digit() || matches!(character, '.' | ':')
                })
                .collect();
        }
    }
}

/// Kills the bridge also when an assertion fails first.
struct BridgeProcess(Child);

impl Drop for BridgeProcess {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn start_bridge_binary(gemini_url: &str) -> BridgeProcess {
    let child = Command::new(env!("CARGO_BIN_EXE_pariti-bridge"))
        .env_clear()
        .env("RUST_LOG", "trace")
        .env("NO_COLOR", "1")
        .env("LISTEN_ADDR", "127.0.0.1:0")
        .env("VOICE_SECRET", LEAK_VOICE_SECRET)
        .env("GEMINI_API_KEY", LEAK_API_KEY)
        .env("GEMINI_WS_URL", gemini_url)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    BridgeProcess(child)
}

#[tokio::test]
async fn trace_output_holds_no_secret() {
    let mut mock = MockGemini::start().await;
    let mut bridge = start_bridge_binary(&mock.url);
    let child = &mut bridge.0;
    let output = Arc::new(Mutex::new(Vec::new()));
    let (line_sender, mut lines) = mpsc::unbounded_channel();
    let readers = [
        collect(
            child.stdout.take().unwrap(),
            Arc::clone(&output),
            line_sender.clone(),
        ),
        collect(
            child.stderr.take().unwrap(),
            Arc::clone(&output),
            line_sender,
        ),
    ];

    let address = listening_address(&mut lines).await;
    let response = reqwest::Client::new()
        .post(format!("http://{address}/call"))
        .header("x-voice-secret", LEAK_VOICE_SECRET)
        .json(&json!({"to": "", "customer": "Anna", "job": "Price for painting a room."}))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);

    let mut model = mock.next_connection().await;
    assert!(
        model.query.contains(LEAK_API_KEY),
        "the handshake carried the key"
    );
    assert!(model.next_message().await.get("setup").is_some());
    assert!(model.next_message().await.get("clientContent").is_some());
    // Time for the trace lines of the handshake and the first messages to be written.
    tokio::time::sleep(Duration::from_millis(300)).await;

    drop(bridge);
    for reader in readers {
        reader.join().unwrap();
    }
    let output = String::from_utf8_lossy(&output.lock().unwrap()).into_owned();
    assert!(
        output.contains("call created"),
        "the bridge logged nothing useful:\n{output}"
    );
    for (name, secret) in [
        ("GEMINI_API_KEY", LEAK_API_KEY),
        ("VOICE_SECRET", LEAK_VOICE_SECRET),
    ] {
        let leaked: Vec<&str> = output
            .lines()
            .filter(|line| line.contains(secret))
            .collect();
        assert!(
            leaked.is_empty(),
            "{name} is in the output:\n{}",
            leaked.join("\n")
        );
    }
}

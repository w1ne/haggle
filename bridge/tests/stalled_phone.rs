//! A phone stream that stops reading must not stall the call task.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

mod common;

use std::time::Duration;

use common::{MockGemini, Phone, model_audio, start_bridge};
use tokio::time::Instant;

/// Seconds of model audio sent at once: far more than the socket buffers between the
/// bridge and a phone that reads nothing can take.
const AUDIO_SECONDS: usize = 300;

#[tokio::test]
async fn a_phone_that_stops_reading_ends_the_call_after_the_write_deadline() {
    let mut mock = MockGemini::start().await;
    let bridge = start_bridge(&mock.url, &[]).await;
    let id = bridge.post_call().await;
    let mut model = mock.next_connection().await;
    assert!(model.next_message().await.get("setup").is_some());
    assert!(model.next_message().await.get("clientContent").is_some());
    let _phone = Phone::attach_with_receive_buffer(&bridge, &id, 4_096).await;
    bridge.wait_for_status(&id, "talking").await;

    // Gemini streams much faster than real time; the phone never reads.
    let second = model_audio(1_000);
    for _ in 0..AUDIO_SECONDS {
        model.send(&second);
    }
    let started = Instant::now();
    loop {
        let call = bridge.get_json(&format!("/calls/{id}")).await;
        if call["status"] == "ended" {
            break;
        }
        assert!(
            started.elapsed() < Duration::from_secs(15),
            "the call task is stuck: status {}",
            call["status"]
        );
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    // The write deadline is 5 s; the rest is the time to fill the buffers.
    assert!(
        started.elapsed() >= Duration::from_secs(5),
        "ended after {:?}, before the write deadline",
        started.elapsed()
    );
    assert!(
        model.closes_within(Duration::from_secs(3)).await,
        "the model session is closed"
    );
}

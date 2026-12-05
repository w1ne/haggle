//! End-to-end tests in `early` turn mode: the bridge finds the end of speech, the
//! answer is held until the commit point.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

mod common;

use std::time::Duration;

use common::{
    Bridge, MockConnection, MockGemini, Phone, PhoneEvent, is_audio, media_payload,
    model_audio_level, start_bridge,
};
use haggle_bridge::audio::mulaw;
use serde_json::{Value, json};

const LOUD: i16 = 3_000;
/// 20 ms phone frames: `EarlyEnd` comes at 150 ms of silence (8 frames), the commit
/// point at the default `COMMIT_MS` of 500 ms (25 frames).
const FRAMES_TO_EARLY_END: usize = 8;
const FRAMES_TO_COMMIT: usize = 25;

async fn attached_call() -> (MockConnection, Phone, Bridge) {
    let mut mock = MockGemini::start().await;
    let bridge = start_bridge(&mock.url, &[("TURN_MODE", "early")]).await;
    let id = bridge.post_call().await;
    let mut model = mock.next_connection().await;
    let setup = model.next_message().await;
    assert_eq!(
        setup["setup"]["realtimeInputConfig"],
        json!({"automaticActivityDetection": {"disabled": true}})
    );
    assert!(model.next_message().await.get("clientContent").is_some());
    // The greeting turn ends with no audio, so no answer is owed when the callee speaks.
    model.send(&json!({"serverContent": {"turnComplete": true}}));
    let phone = Phone::attach(&bridge, &id).await;
    bridge
        .wait_for_stats(|stats| stats["counters"]["turns"] == 1)
        .await;
    (model, phone, bridge)
}

fn is_activity(message: &Value, kind: &str) -> bool {
    message["realtimeInput"].get(kind).is_some()
}

/// Messages up to and including the first one that matches `kind`.
async fn messages_until(model: &mut MockConnection, kind: &str) -> Vec<Value> {
    let mut messages = Vec::new();
    loop {
        let message = model.next_message().await;
        let done = is_activity(&message, kind);
        messages.push(message);
        if done {
            return messages;
        }
    }
}

/// Speech, then silence until the bridge sends `activityEnd`. Checks the order
/// `activityStart`, audio, `activityEnd`.
async fn speak_until_early_end(
    model: &mut MockConnection,
    phone: &mut Phone,
    speech_frames: usize,
) {
    phone.send_frames(LOUD, speech_frames).await;
    phone.send_frames(0, FRAMES_TO_EARLY_END).await;
    let messages = messages_until(model, "activityEnd").await;
    let start = messages
        .iter()
        .position(|message| is_activity(message, "activityStart"))
        .expect("activityStart");
    assert!(
        messages[..start].iter().all(|message| !is_audio(message)),
        "no audio before activityStart"
    );
    let audio = messages[start + 1..messages.len() - 1]
        .iter()
        .filter(|message| is_audio(message))
        .count();
    assert!(
        audio >= 2,
        "audio between activityStart and activityEnd, got {audio}"
    );
}

#[tokio::test]
async fn the_answer_is_held_until_the_commit_point() {
    let (mut model, mut phone, bridge) = attached_call().await;
    phone.send_frames(0, 10).await;
    assert!(
        model
            .try_next_message(Duration::from_millis(200))
            .await
            .is_none(),
        "silence is not sent"
    );

    speak_until_early_end(&mut model, &mut phone, 15).await;
    model.send_audio(100);
    model.send(&json!({"serverContent": {"turnComplete": true}}));
    assert!(matches!(
        phone.next_event(Duration::from_millis(300)).await,
        PhoneEvent::Silent
    ));

    phone
        .send_frames(0, FRAMES_TO_COMMIT - FRAMES_TO_EARLY_END - 1)
        .await;
    assert!(matches!(
        phone.next_event(Duration::from_millis(200)).await,
        PhoneEvent::Silent
    ));
    phone.send_frame(0).await;
    let media = phone.next_message().await;
    assert_eq!(media_payload(&media).len(), 800);
    assert_eq!(phone.next_message().await["event"], "mark");

    // The model is not asked again: no audio was sent after activityEnd.
    assert!(
        model
            .try_next_message(Duration::from_millis(100))
            .await
            .is_none()
    );
    let stats = bridge
        .wait_for_stats(|stats| stats["stages"]["answer_gap"]["count"] == 1)
        .await;
    assert_eq!(stats["counters"]["false_starts"], 0);
}

#[tokio::test]
async fn resumed_speech_drops_the_held_answer_and_counts_a_false_start() {
    let (mut model, mut phone, bridge) = attached_call().await;
    speak_until_early_end(&mut model, &mut phone, 15).await;
    model.send_audio(100);
    tokio::time::sleep(Duration::from_millis(100)).await;

    // The callee goes on before the commit point.
    phone.send_frames(LOUD, 5).await;
    let messages = messages_until(&mut model, "activityStart").await;
    assert!(is_activity(messages.last().unwrap(), "activityStart"));
    // More audio of the cancelled answer must not reach the phone either.
    model.send_audio(100);
    model.send(&json!({"serverContent": {"interrupted": true}}));
    tokio::time::sleep(Duration::from_millis(100)).await;

    phone.send_frames(0, FRAMES_TO_COMMIT + 2).await;
    messages_until(&mut model, "activityEnd").await;
    loop {
        match phone.next_event(Duration::from_millis(400)).await {
            PhoneEvent::Silent => break,
            PhoneEvent::Message(message) => assert_ne!(
                message["event"], "media",
                "no reply audio may reach the phone"
            ),
            PhoneEvent::Closed => panic!("phone closed"),
        }
    }
    bridge
        .wait_for_stats(|stats| stats["counters"]["false_starts"] == 1)
        .await;
}

#[tokio::test]
async fn speaking_over_the_agent_clears_the_phone() {
    let (mut model, mut phone, _bridge) = attached_call().await;
    // The greeting plays: the mark is not echoed yet.
    model.send_audio(500);
    assert_eq!(phone.next_message().await["event"], "media");
    assert_eq!(phone.next_message().await["event"], "mark");

    phone.send_frames(LOUD, 4).await;
    let clear = phone.next_message().await;
    assert_eq!(clear["event"], "clear");
    let messages = messages_until(&mut model, "activityStart").await;
    assert!(is_activity(messages.last().unwrap(), "activityStart"));
}

#[tokio::test]
async fn a_cancelled_answer_without_interrupted_never_plays_and_the_next_one_does() {
    const OLD: i16 = 4_000;
    const NEW: i16 = -4_000;
    let (mut model, mut phone, _bridge) = attached_call().await;
    // First turn: the answer is held, then plays at the commit point.
    speak_until_early_end(&mut model, &mut phone, 15).await;
    model.send(&model_audio_level(200, OLD));
    phone
        .send_frames(0, FRAMES_TO_COMMIT - FRAMES_TO_EARLY_END)
        .await;
    assert_eq!(media_payload(&phone.next_message().await).len(), 1_600);
    assert_eq!(phone.next_message().await["event"], "mark");

    // The callee speaks over it. The mock sends no `interrupted`: the old answer goes
    // on past the second early end, then ends, then the new answer comes.
    speak_until_early_end(&mut model, &mut phone, 15).await;
    assert_eq!(phone.next_message().await["event"], "clear");
    model.send(&model_audio_level(200, OLD));
    model.send(&model_audio_level(200, OLD));
    model.send(&json!({"serverContent": {"turnComplete": true}}));
    model.send(&model_audio_level(100, NEW));
    assert!(matches!(
        phone.next_event(Duration::from_millis(300)).await,
        PhoneEvent::Silent
    ));

    phone
        .send_frames(0, FRAMES_TO_COMMIT - FRAMES_TO_EARLY_END)
        .await;
    let media = media_payload(&phone.next_message().await);
    assert_eq!(media.len(), 800, "only the new answer, 100 ms");
    let samples: Vec<i16> = media.iter().map(|&code| mulaw::decode(code)).collect();
    assert!(
        samples.iter().all(|&sample| sample < 1_000),
        "no sample of the old answer"
    );
    assert!(
        samples.iter().filter(|&&sample| sample < -3_000).count() > 600,
        "the new answer"
    );
    assert_eq!(phone.next_message().await["event"], "mark");
    assert!(matches!(
        phone.next_event(Duration::from_millis(300)).await,
        PhoneEvent::Silent
    ));
}

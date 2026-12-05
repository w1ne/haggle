//! End-to-end tests in `server` turn mode, with a mock Gemini and the test as the phone.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

mod common;

use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use common::{
    Bridge, MockConnection, MockGemini, Phone, PhoneEvent, is_audio, media_payload, model_audio,
    start_bridge,
};
use haggle_bridge::audio::mulaw;
use serde_json::{Value, json};
use tokio::time::Instant;

async fn bridge_and_mock(extra: &[(&str, &str)]) -> (MockGemini, Bridge) {
    let mock = MockGemini::start().await;
    let bridge = start_bridge(&mock.url, extra).await;
    (mock, bridge)
}

#[tokio::test]
async fn a_call_from_greeting_to_hang_up() {
    let (mut mock, bridge) = bridge_and_mock(&[]).await;
    let id = bridge.post_call().await;
    let mut model = mock.next_connection().await;
    assert_eq!(model.query, format!("key={}", common::API_KEY));
    check_outbound_setup(&model.next_message().await);
    let kickoff = model.next_message().await;
    assert_eq!(kickoff["clientContent"]["turnComplete"], true);

    // Audio, transcript and turnComplete in one message, sent before the phone attaches.
    let mut greeting = model_audio(100);
    greeting["serverContent"]["outputTranscription"] = json!({"text": "Jó napot."});
    greeting["serverContent"]["turnComplete"] = json!(true);
    model.send(&greeting);

    let mut phone = Phone::attach(&bridge, &id).await;
    let mark_name = receive_greeting(&mut phone).await;
    check_phone_audio_reaches_the_model(&mut phone, &mut model).await;
    let outcome_sent = Instant::now();
    report_outcome_after_a_short_exchange(&mut model).await;

    // The greeting has not finished playing: the phone stays connected.
    assert!(matches!(
        phone.next_event(Duration::from_millis(400)).await,
        PhoneEvent::Silent
    ));
    phone.echo_mark(&mark_name).await;
    let started = Instant::now();
    assert!(matches!(
        phone.next_event(Duration::from_secs(2)).await,
        PhoneEvent::Closed
    ));
    assert!(started.elapsed() < Duration::from_secs(2));
    // No `turnComplete` came after the tool call: the bridge waited 1.5 s for more audio.
    assert!(
        outcome_sent.elapsed() >= Duration::from_millis(1_500),
        "hung up {:?} after report_outcome",
        outcome_sent.elapsed()
    );
    assert!(model.closes_within(Duration::from_secs(2)).await);
    check_final_record(&bridge, &id).await;
}

fn check_outbound_setup(setup: &Value) {
    assert_eq!(setup["setup"]["model"], "models/gemini-4-live");
    assert_eq!(
        setup["setup"]["generationConfig"]["speechConfig"]["languageCode"],
        "hu-HU"
    );
    assert_eq!(
        setup["setup"]["realtimeInputConfig"]["automaticActivityDetection"]["silenceDurationMs"],
        350
    );
    let tool = &setup["setup"]["tools"][0]["functionDeclarations"][0];
    assert_eq!(tool["name"], "report_outcome");
}

/// Checks the greeting `media` and returns the name of the `mark` after it.
async fn receive_greeting(phone: &mut Phone) -> String {
    let media = phone.next_message().await;
    let audio = media_payload(&media);
    assert_eq!(audio.len(), 800, "100 ms at 8 kHz");
    let peak = audio
        .iter()
        .map(|&code| mulaw::decode(code).unsigned_abs())
        .max()
        .unwrap();
    assert!(
        peak > 4_000,
        "the 1 kHz tone passes the filter, peak {peak}"
    );
    assert_eq!(media["streamSid"], "MZtest");
    let mark = phone.next_message().await;
    assert_eq!(mark["event"], "mark");
    mark["mark"]["name"].as_str().unwrap().to_owned()
}

async fn check_phone_audio_reaches_the_model(phone: &mut Phone, model: &mut MockConnection) {
    phone.send_frame(3_000).await;
    let audio_in = model.next_message().await;
    assert!(
        is_audio(&audio_in),
        "phone audio goes to the model: {audio_in}"
    );
    assert_eq!(
        audio_in["realtimeInput"]["audio"]["mimeType"],
        "audio/pcm;rate=8000"
    );
    let pcm = STANDARD
        .decode(audio_in["realtimeInput"]["audio"]["data"].as_str().unwrap())
        .unwrap();
    assert_eq!(pcm.len(), 320, "20 ms of 16-bit PCM at 8 kHz");
}

async fn report_outcome_after_a_short_exchange(model: &mut MockConnection) {
    model.send(&json!({"serverContent": {"inputTranscription": {"text": "Mennyibe kerül?"}}}));
    model.send(&json!({"serverContent": {"outputTranscription": {"text": "Köszönöm, "}}}));
    model.send(&json!({"serverContent": {"outputTranscription": {"text": "viszonthallásra."}}}));
    model.send(&json!({"toolCall": {"functionCalls": [{"id": "call-1", "name": "report_outcome",
        "args": {"reached_person": true, "quoted_price": 90000, "summary": "They quoted 90000 HUF."}}]}}));
    let response = model.next_control_message().await;
    assert_eq!(
        response,
        json!({"toolResponse": {"functionResponses": [
            {"id": "call-1", "name": "report_outcome", "response": {"result": "ok"}}
        ]}})
    );
}

async fn check_final_record(bridge: &Bridge, id: &str) {
    let call = bridge.wait_for_status(id, "ended").await;
    assert_eq!(
        call["transcript"],
        json!([
            {"who": "agent", "text": "Jó napot."},
            {"who": "them", "text": "Mennyibe kerül?"},
            {"who": "agent", "text": "Köszönöm, viszonthallásra."}
        ])
    );
    assert_eq!(call["outcome"]["summary"], "They quoted 90000 HUF.");
    assert_eq!(call["outcome"]["quoted_price"], 90000);

    let stats = bridge
        .wait_for_stats(|stats| stats["stages"]["greeting"]["count"] == 1)
        .await;
    assert_eq!(stats["counters"]["calls"], 1);
    assert_eq!(stats["counters"]["turns"], 1);
    assert_eq!(stats["stages"]["prewarm"]["count"], 1);
}

#[tokio::test]
async fn the_held_greeting_reaches_the_phone_right_after_start() {
    let (mut mock, bridge) = bridge_and_mock(&[]).await;
    let id = bridge.post_call().await;
    let mut model = mock.next_connection().await;
    assert!(
        model.next_message().await.get("setup").is_some(),
        "setup before the phone"
    );
    assert!(
        model.next_message().await.get("clientContent").is_some(),
        "kickoff before the phone"
    );
    model.send(&model_audio(200));

    let started = Instant::now();
    let mut phone = Phone::attach(&bridge, &id).await;
    let media = phone.next_message().await;
    let delay = started.elapsed();
    assert_eq!(media_payload(&media).len(), 1_600);
    assert!(
        delay < Duration::from_millis(500),
        "greeting after {delay:?}"
    );
    // The mock sent nothing after the attach: the greeting was made while ringing.
    assert!(
        model
            .try_next_message(Duration::from_millis(100))
            .await
            .is_none()
    );
}

#[tokio::test]
async fn without_hold_greeting_the_kickoff_waits_for_the_phone() {
    let (mut mock, bridge) = bridge_and_mock(&[("HOLD_GREETING", "false")]).await;
    let id = bridge.post_call().await;
    let mut model = mock.next_connection().await;
    assert!(model.next_message().await.get("setup").is_some());
    assert!(
        model
            .try_next_message(Duration::from_millis(300))
            .await
            .is_none()
    );

    let _phone = Phone::attach(&bridge, &id).await;
    let kickoff = model.next_message().await;
    assert_eq!(
        kickoff["clientContent"]["turns"][0]["parts"][0]["text"],
        "The call has just been answered. Start speaking now."
    );
}

#[tokio::test]
async fn interrupted_from_the_model_clears_the_phone_buffer() {
    let (mut mock, bridge) = bridge_and_mock(&[]).await;
    let id = bridge.post_call().await;
    let mut model = mock.next_connection().await;
    model.next_message().await;
    model.next_message().await;
    let mut phone = Phone::attach(&bridge, &id).await;

    model.send_audio(100);
    assert_eq!(phone.next_message().await["event"], "media");
    assert_eq!(phone.next_message().await["event"], "mark");
    model.send(&json!({"serverContent": {"interrupted": true}}));
    let clear = phone.next_message().await;
    assert_eq!(clear, json!({"event": "clear", "streamSid": "MZtest"}));
}

#[tokio::test]
async fn the_hang_up_waits_at_most_five_seconds_for_the_marks() {
    let (mut mock, bridge) = bridge_and_mock(&[]).await;
    let id = bridge.post_call().await;
    let mut model = mock.next_connection().await;
    model.next_message().await;
    model.next_message().await;
    let mut phone = Phone::attach(&bridge, &id).await;
    model.send_audio(100);
    phone.next_message().await;
    phone.next_message().await;

    model.send(
        &json!({"toolCall": {"functionCalls": [{"id": "c", "name": "report_outcome",
        "args": {"reached_person": false, "summary": "Voicemail."}}]}}),
    );
    let started = Instant::now();
    // The phone never echoes the mark.
    let event = phone.next_event(Duration::from_secs(7)).await;
    let waited = started.elapsed();
    assert!(matches!(event, PhoneEvent::Closed), "got {event:?}");
    assert!(
        waited >= Duration::from_millis(4_500) && waited < Duration::from_millis(6_500),
        "closed after {waited:?}"
    );
    bridge.wait_for_status(&id, "ended").await;
}

#[tokio::test]
async fn audio_after_the_tool_call_still_plays() {
    let (mut mock, bridge) = bridge_and_mock(&[]).await;
    let id = bridge.post_call().await;
    let mut model = mock.next_connection().await;
    model.next_message().await;
    model.next_message().await;
    let mut phone = Phone::attach(&bridge, &id).await;

    model.send(
        &json!({"toolCall": {"functionCalls": [{"id": "c", "name": "report_outcome",
        "args": {"reached_person": true, "summary": "Done."}}]}}),
    );
    assert!(
        model
            .next_control_message()
            .await
            .get("toolResponse")
            .is_some()
    );
    // The goodbye comes after the tool response, then the end of the turn.
    model.send_audio(100);
    model.send(&json!({"serverContent": {"turnComplete": true}}));
    let media = phone.next_message().await;
    assert_eq!(media_payload(&media).len(), 800);
    let mark = phone.next_message().await;
    assert_eq!(mark["event"], "mark");

    // The goodbye is still playing: the phone stays connected.
    assert!(matches!(
        phone.next_event(Duration::from_millis(300)).await,
        PhoneEvent::Silent
    ));
    phone
        .echo_mark(mark["mark"]["name"].as_str().unwrap())
        .await;
    let started = Instant::now();
    assert!(matches!(
        phone.next_event(Duration::from_secs(1)).await,
        PhoneEvent::Closed
    ));
    assert!(
        started.elapsed() < Duration::from_millis(500),
        "turnComplete came, so the call ends when the goodbye has played"
    );
    bridge.wait_for_status(&id, "ended").await;
}

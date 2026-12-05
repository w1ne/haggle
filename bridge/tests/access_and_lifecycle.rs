//! Access control, stream attachment rules, the prewarm TTL and the inbound webhook.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

mod common;

use std::collections::BTreeMap;
use std::time::Duration;

use axum::Json;
use axum::Router;
use axum::extract::Path;
use axum::routing::post;
use common::{MockGemini, Phone, PhoneEvent, SECRET, start_bridge};
use haggle_bridge::twilio::signature;
use serde_json::json;
use tokio::net::TcpListener;
use tokio::sync::mpsc;
use tokio::time::timeout;

const TWILIO: [(&str, &str); 5] = [
    ("TWILIO_ACCOUNT_SID", "ACtest"),
    ("TWILIO_AUTH_TOKEN", "test-auth-token"),
    ("TWILIO_FROM", "+15550000000"),
    ("PUBLIC_URL", "https://bridge.test"),
    // Nothing listens here: REST calls fail fast and are only logged.
    ("TWILIO_API_BASE", "http://127.0.0.1:9"),
];

#[tokio::test]
async fn health_is_open_and_the_rest_needs_the_secret() {
    let mock = MockGemini::start().await;
    let bridge = start_bridge(&mock.url, &[]).await;
    let client = &bridge.client;
    let health = client
        .get(format!("{}/healthz", bridge.http))
        .send()
        .await
        .unwrap();
    assert_eq!(health.status(), 200);

    let wrong = client
        .post(format!("{}/call", bridge.http))
        .header("x-voice-secret", "wrong")
        .json(&json!({"to": "", "customer": "a", "job": "b"}))
        .send()
        .await
        .unwrap();
    assert_eq!(wrong.status(), 401);
    for path in ["/stats", "/calls/7f1c2c43-5c1a-4b39-9d1e-0c6f4a2b8e10"] {
        let missing = client
            .get(format!("{}{path}", bridge.http))
            .send()
            .await
            .unwrap();
        assert_eq!(missing.status(), 401, "{path}");
    }
    let unknown = client
        .get(format!(
            "{}/calls/7f1c2c43-5c1a-4b39-9d1e-0c6f4a2b8e10",
            bridge.http
        ))
        .header("x-voice-secret", SECRET)
        .send()
        .await
        .unwrap();
    assert_eq!(unknown.status(), 404);
}

#[tokio::test]
async fn bad_call_bodies_are_rejected() {
    let mock = MockGemini::start().await;
    let bridge = start_bridge(&mock.url, &[]).await;
    for body in [
        json!({"to": "", "customer": "", "job": "b"}),
        json!({"to": "12345", "customer": "a", "job": "b"}),
        json!({"to": "", "customer": "a", "job": "x".repeat(3_000)}),
    ] {
        let response = bridge
            .client
            .post(format!("{}/call", bridge.http))
            .header("x-voice-secret", SECRET)
            .json(&body)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 400, "{body}");
    }
    let too_large = bridge
        .client
        .post(format!("{}/call", bridge.http))
        .header("x-voice-secret", SECRET)
        .header("content-type", "application/json")
        .body(format!(
            r#"{{"to":"","customer":"a","job":"{}"}}"#,
            "x".repeat(100_000)
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(too_large.status(), 413);
}

#[tokio::test]
async fn an_unknown_id_is_closed_and_an_id_attaches_once() {
    let mut mock = MockGemini::start().await;
    let bridge = start_bridge(&mock.url, &[]).await;

    let mut stranger = Phone::attach(&bridge, "7f1c2c43-5c1a-4b39-9d1e-0c6f4a2b8e10").await;
    assert!(matches!(
        stranger.next_event(Duration::from_secs(2)).await,
        PhoneEvent::Closed
    ));
    let mut garbage = Phone::attach(&bridge, "not-an-id").await;
    assert!(matches!(
        garbage.next_event(Duration::from_secs(2)).await,
        PhoneEvent::Closed
    ));

    let id = bridge.post_call().await;
    let mut model = mock.next_connection().await;
    model.next_message().await;
    let mut first = Phone::attach(&bridge, &id).await;
    bridge.wait_for_status(&id, "talking").await;
    let mut second = Phone::attach(&bridge, &id).await;
    assert!(matches!(
        second.next_event(Duration::from_secs(2)).await,
        PhoneEvent::Closed
    ));
    assert!(matches!(
        first.next_event(Duration::from_millis(300)).await,
        PhoneEvent::Silent
    ));
}

#[tokio::test]
async fn an_unclaimed_session_is_closed_after_the_ttl() {
    let mut mock = MockGemini::start().await;
    let bridge = start_bridge(&mock.url, &[("PREWARM_TTL_SECS", "1")]).await;
    let id = bridge.post_call().await;
    let mut model = mock.next_connection().await;
    assert!(model.next_message().await.get("setup").is_some());
    assert!(model.closes_within(Duration::from_secs(3)).await);
    let call = bridge.wait_for_status(&id, "no_answer").await;
    assert_eq!(call["transcript"], json!([]));

    let mut late = Phone::attach(&bridge, &id).await;
    assert!(matches!(
        late.next_event(Duration::from_secs(2)).await,
        PhoneEvent::Closed
    ));
}

#[tokio::test]
async fn a_failed_prewarm_marks_the_call_failed() {
    // Nothing listens on this port.
    let bridge = start_bridge("ws://127.0.0.1:9/ws", &[]).await;
    let id = bridge.post_call().await;
    bridge.wait_for_status(&id, "failed").await;
}

#[tokio::test]
async fn the_voice_webhook_checks_the_twilio_signature() {
    let mut mock = MockGemini::start().await;
    let bridge = start_bridge(&mock.url, &TWILIO).await;
    let form = [
        ("CallSid", "CA0123456789abcdef0123456789abcdef"),
        ("From", "+36301234567"),
        ("To", "+15550000000"),
    ];
    let url = format!("{}/voice", bridge.http);

    let unsigned = bridge.client.post(&url).form(&form).send().await.unwrap();
    assert_eq!(unsigned.status(), 403);
    let forged = bridge
        .client
        .post(&url)
        .header("x-twilio-signature", "AAAAAAAAAAAAAAAAAAAAAAAAAAA=")
        .form(&form)
        .send()
        .await
        .unwrap();
    assert_eq!(forged.status(), 403);

    let params: BTreeMap<String, String> = form
        .iter()
        .map(|(name, value)| ((*name).to_owned(), (*value).to_owned()))
        .collect();
    let valid = signature("test-auth-token", "https://bridge.test/voice", &params);
    let signed = bridge
        .client
        .post(&url)
        .header("x-twilio-signature", valid)
        .form(&form)
        .send()
        .await
        .unwrap();
    assert_eq!(signed.status(), 200);
    assert_eq!(signed.headers()["content-type"], "text/xml");
    let twiml = signed.text().await.unwrap();
    assert!(twiml.starts_with(
        r#"<Response><Connect><Stream url="wss://bridge.test/media"><Parameter name="id" value=""#
    ));

    let mut model = mock.next_connection().await;
    let setup = model.next_message().await;
    assert!(
        setup["setup"]["generationConfig"]
            .get("speechConfig")
            .is_none(),
        "inbound calls follow the caller's language"
    );
    let instruction = setup["setup"]["systemInstruction"]["parts"][0]["text"]
        .as_str()
        .unwrap();
    assert!(instruction.starts_with("You are Haggle"));

    let id = twiml
        .split("value=\"")
        .nth(1)
        .unwrap()
        .split('"')
        .next()
        .unwrap();
    let call = bridge.get_json(&format!("/calls/{id}")).await;
    assert_eq!(call["status"], "ringing");
}

#[tokio::test]
async fn with_twilio_a_refused_call_closes_the_prewarmed_session() {
    let mut mock = MockGemini::start().await;
    let bridge = start_bridge(&mock.url, &TWILIO).await;
    let response = bridge
        .client
        .post(format!("{}/call", bridge.http))
        .header("x-voice-secret", SECRET)
        .json(&json!({"to": "+36301234567", "customer": "Anna", "job": "Price."}))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 502);
    let mut model = mock.next_connection().await;
    assert!(model.closes_within(Duration::from_secs(3)).await);
}

const PLACED_CALL_SID: &str = "CA0123456789abcdef0123456789abcdef";

/// A Twilio REST API on localhost. It answers a call create after `delay` and reports
/// the last path segment of every hang-up.
async fn start_mock_twilio(delay: Duration) -> (String, mpsc::UnboundedReceiver<String>) {
    let (hang_up_sender, hang_ups) = mpsc::unbounded_channel();
    let app = Router::new()
        .route(
            "/2010-04-01/Accounts/{account}/Calls.json",
            post(move || async move {
                tokio::time::sleep(delay).await;
                Json(json!({"sid": PLACED_CALL_SID}))
            }),
        )
        .route(
            "/2010-04-01/Accounts/{account}/Calls/{file}",
            post(move |Path((_, file)): Path<(String, String)>| async move {
                let _ = hang_up_sender.send(file);
                Json(json!({"sid": PLACED_CALL_SID}))
            }),
        );
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (url, hang_ups)
}

#[tokio::test]
async fn a_client_that_leaves_during_post_call_does_not_orphan_the_twilio_call() {
    let mut mock = MockGemini::start().await;
    let (api_base, mut hang_ups) = start_mock_twilio(Duration::from_millis(500)).await;
    let mut settings: Vec<(&str, &str)> = TWILIO
        .iter()
        .copied()
        .filter(|(name, _)| *name != "TWILIO_API_BASE")
        .collect();
    settings.push(("TWILIO_API_BASE", &api_base));
    settings.push(("PREWARM_TTL_SECS", "1"));
    let bridge = start_bridge(&mock.url, &settings).await;

    // The client gives up while Twilio is still creating the call.
    let error = bridge
        .client
        .post(format!("{}/call", bridge.http))
        .header("x-voice-secret", SECRET)
        .timeout(Duration::from_millis(100))
        .json(&json!({"to": "+36301234567", "customer": "Anna", "job": "Price."}))
        .send()
        .await
        .unwrap_err();
    assert!(error.is_timeout(), "{error}");
    let mut model = mock.next_connection().await;
    assert!(model.next_message().await.get("setup").is_some());

    // No phone attaches. At the TTL the call ends, and the bridge hangs up the call
    // that Twilio placed after the client left.
    let hung_up = timeout(Duration::from_secs(5), hang_ups.recv())
        .await
        .expect("the bridge did not hang up the placed call")
        .unwrap();
    assert_eq!(hung_up, format!("{PLACED_CALL_SID}.json"));
}

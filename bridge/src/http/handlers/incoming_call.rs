//! `POST /voice`: Twilio asks what to do with a call to our number.

use std::collections::BTreeMap;
use std::sync::Arc;

use axum::Json;
use axum::extract::{Form, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use serde_json::json;
use tokio::time::Instant;
use tracing::{info, warn};

use crate::models::{Brief, CallId, CallStatus};
use crate::services::call::{CarrierLeg, NewCall, start_call};
use crate::services::context::AppContext;
use crate::twilio::{connect_stream, is_valid_signature};

const SIGNATURE_HEADER: &str = "x-twilio-signature";

pub(crate) async fn incoming_call(
    State(context): State<Arc<AppContext>>,
    headers: HeaderMap,
    Form(fields): Form<Vec<(String, String)>>,
) -> Response {
    let requested_at = Instant::now();
    let (Some(settings), Some(webhook_url), Some(media_url)) = (
        &context.config.twilio,
        context.config.voice_webhook_url(),
        context.config.media_stream_url(),
    ) else {
        return forbidden();
    };
    // Like `Object.fromEntries`: a repeated field keeps its last value.
    let params: BTreeMap<String, String> = fields.into_iter().collect();
    let signature = headers
        .get(SIGNATURE_HEADER)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    if !is_valid_signature(
        settings.auth_token.expose(),
        &webhook_url,
        &params,
        signature,
    ) {
        warn!("POST /voice with a wrong or missing signature");
        return forbidden();
    }
    let id = CallId::new_random();
    let call = NewCall {
        id,
        brief: Brief::inbound(params.get("From").cloned().unwrap_or_default()),
        status: CallStatus::Ringing,
        requested_at,
        carrier: CarrierLeg::known(params.get("CallSid").cloned()),
    };
    start_call(&context, call).await;
    info!(call = %id, "inbound call");
    (
        [(header::CONTENT_TYPE, "text/xml")],
        connect_stream(&media_url, id),
    )
        .into_response()
}

fn forbidden() -> Response {
    (StatusCode::FORBIDDEN, Json(json!({}))).into_response()
}

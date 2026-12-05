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
use utoipa::ToSchema;

use crate::models::{Brief, CallId, CallStatus};
use crate::services::call::{CarrierLeg, NewCall, start_call};
use crate::services::context::AppContext;
use crate::twilio::{connect_stream, is_valid_signature};

const SIGNATURE_HEADER: &str = "x-twilio-signature";

/// The form fields of Twilio's voice webhook that the bridge reads. Twilio sends more; all of
/// them are part of the signature.
#[allow(dead_code, reason = "OpenAPI mirror; only its schema is read")]
#[derive(ToSchema)]
pub(crate) struct VoiceWebhookForm {
    /// Twilio's id of the call.
    #[schema(
        rename = "CallSid",
        required = false,
        examples("CA00000000000000000000000000000000")
    )]
    call_sid: String,
    /// The caller's number.
    #[schema(rename = "From", required = false, examples("+36201234567"))]
    from: String,
}

/// The body of a `403` from `POST /voice`: an empty JSON object.
#[derive(ToSchema)]
pub(crate) struct EmptyObject {}

#[utoipa::path(
    post,
    path = "/voice",
    tag = "twilio",
    summary = "Twilio webhook for an inbound call",
    description = "Twilio calls this endpoint when someone rings the bridge's number; a client \
        does not. The bridge checks `X-Twilio-Signature` against `PUBLIC_URL` + `/voice` and \
        the form fields, creates the call, opens the model session, and answers with TwiML \
        that connects the call to `GET /media`.",
    params(("X-Twilio-Signature" = String, Header,
        description = "Twilio's signature of the request URL and the form fields.")),
    request_body(content = VoiceWebhookForm, content_type = "application/x-www-form-urlencoded"),
    responses(
        (status = 200, description = "TwiML `<Connect><Stream>` to the `/media` URL. The call id \
            is the stream's `<Parameter name=\"id\">`.", body = String, content_type = "text/xml"),
        (status = 403, description = "Wrong or missing signature, or the bridge has no Twilio \
            settings.", body = EmptyObject),
    ),
)]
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

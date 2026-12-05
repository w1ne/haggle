//! `POST /call`: start the prewarm and, with Twilio, place the call in parallel.

use std::sync::Arc;

use axum::Json;
use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse as _, Response};
use serde_json::json;
use tokio::sync::oneshot;
use tokio::time::Instant;
use tracing::{info, warn};

use crate::http::auth::has_voice_secret;
use crate::http::call_request::CallRequest;
use crate::http::responses::{error_response, unauthorized};
use crate::models::{Brief, CallId, CallStatus};
use crate::services::call::{CarrierLeg, NewCall, start_call};
use crate::services::context::AppContext;
use crate::twilio::{OutboundCall, connect_stream};

pub(crate) async fn place_call(
    State(context): State<Arc<AppContext>>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let requested_at = Instant::now();
    if !has_voice_secret(&headers, &context.config.voice_secret) {
        return unauthorized();
    }
    let request: CallRequest = match serde_json::from_slice(&body) {
        Ok(request) => request,
        Err(error) => {
            return error_response(
                StatusCode::BAD_REQUEST,
                &format!("Body must be JSON: {error}"),
            );
        }
    };
    let brief = match request.into_brief(context.config.carrier_enabled()) {
        Ok(brief) => brief,
        Err(message) => return error_response(StatusCode::BAD_REQUEST, &message),
    };
    let id = CallId::new_random();
    if let Err(response) = start_and_dial(&context, id, brief, requested_at).await {
        return response;
    }
    info!(call = %id, "call created");
    Json(json!({ "id": id.to_string() })).into_response()
}

async fn start_and_dial(
    context: &Arc<AppContext>,
    id: CallId,
    brief: Brief,
    requested_at: Instant,
) -> Result<(), Response> {
    let (Some(twilio), Some(settings), Some(media_url)) = (
        &context.twilio,
        &context.config.twilio,
        context.config.media_stream_url(),
    ) else {
        start_call(
            context,
            new_call(id, brief, requested_at, CarrierLeg::none()),
        )
        .await;
        return Ok(());
    };
    let to = brief.to.clone();
    let (sid_sender, sid_receiver) = oneshot::channel();
    let carrier = CarrierLeg::pending(sid_receiver);
    start_call(context, new_call(id, brief, requested_at, carrier)).await;
    let twiml = connect_stream(&media_url, id);
    let twilio = twilio.clone();
    let from = settings.from.clone();
    let ring_timeout_secs = context.config.ring_timeout_secs;
    // A task of its own: when the HTTP client goes away, the handler future is dropped,
    // but the call task must still learn the sid of a call that Twilio may be ringing.
    let (result_sender, result_receiver) = oneshot::channel();
    tokio::spawn(async move {
        let order = OutboundCall {
            to: &to,
            from: &from,
            twiml: &twiml,
            ring_timeout_secs,
        };
        let result = twilio.create_call(&order).await;
        match &result {
            Ok(call_sid) => {
                let _ = sid_sender.send(call_sid.clone());
            }
            Err(error) => warn!(call = %id, "Twilio did not place the call: {error}"),
        }
        let _ = result_sender.send(result.map(drop));
    });
    match result_receiver.await {
        Ok(Ok(())) => Ok(()),
        Ok(Err(error)) => Err(error_response(StatusCode::BAD_GATEWAY, &error.to_string())),
        Err(_) => Err(error_response(
            StatusCode::BAD_GATEWAY,
            "the Twilio request ended without an answer",
        )),
    }
}

fn new_call(id: CallId, brief: Brief, requested_at: Instant, carrier: CarrierLeg) -> NewCall {
    NewCall {
        id,
        brief,
        status: CallStatus::Dialing,
        requested_at,
        carrier,
    }
}

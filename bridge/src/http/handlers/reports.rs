//! `GET /healthz`, `GET /calls/{id}` and `GET /stats`.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse as _, Response};

use crate::http::auth::has_voice_secret;
use crate::http::responses::{ErrorBody, error_response, unauthorized};
use crate::models::{CallId, CallView};
use crate::services::context::AppContext;
use crate::services::metrics::StatsView;

#[utoipa::path(
    get,
    path = "/healthz",
    tag = "monitoring",
    summary = "Check that the server runs",
    responses((status = 200, description = "The server runs. The body is empty.")),
)]
pub(crate) async fn health() -> StatusCode {
    StatusCode::OK
}

#[utoipa::path(
    get,
    path = "/calls/{id}",
    tag = "calls",
    summary = "Read the status, transcript and outcome of a call",
    description = "The bridge keeps calls in progress and the most recent finished calls, in \
        memory only.",
    params(("id" = String, Path, format = "uuid",
        description = "The id from `POST /call`, or the one an inbound call got on `POST /voice`.")),
    responses(
        (status = 200, description = "The call.", body = CallView),
        (status = 401, description = "Wrong or missing `x-voice-secret`.", body = ErrorBody),
        (status = 404, description = "No call with this id, or the id is not a UUID.",
            body = ErrorBody),
    ),
    security(("voice_secret" = [])),
)]
pub(crate) async fn call_status(
    State(context): State<Arc<AppContext>>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    if !has_voice_secret(&headers, &context.config.voice_secret) {
        return unauthorized();
    }
    let Some(id) = CallId::parse(&id) else {
        return error_response(StatusCode::NOT_FOUND, "No such call.");
    };
    match context.recorder.call_view(id).await {
        Some(view) => Json(view).into_response(),
        None => error_response(StatusCode::NOT_FOUND, "No such call."),
    }
}

#[utoipa::path(
    get,
    path = "/stats",
    tag = "monitoring",
    summary = "Read latency histograms and counters",
    responses(
        (status = 200, description = "Latency per stage and counters.", body = StatsView),
        (status = 401, description = "Wrong or missing `x-voice-secret`.", body = ErrorBody),
        (status = 503, description = "The recorder task has stopped.", body = ErrorBody),
    ),
    security(("voice_secret" = [])),
)]
pub(crate) async fn stats(State(context): State<Arc<AppContext>>, headers: HeaderMap) -> Response {
    if !has_voice_secret(&headers, &context.config.voice_secret) {
        return unauthorized();
    }
    match context.recorder.stats().await {
        Some(view) => Json(view).into_response(),
        None => error_response(StatusCode::SERVICE_UNAVAILABLE, "The recorder has stopped."),
    }
}

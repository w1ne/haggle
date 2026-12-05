//! `GET /healthz`, `GET /calls/{id}` and `GET /stats`.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse as _, Response};

use crate::http::auth::has_voice_secret;
use crate::http::responses::{error_response, unauthorized};
use crate::models::CallId;
use crate::services::context::AppContext;

pub(crate) async fn health() -> StatusCode {
    StatusCode::OK
}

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

pub(crate) async fn stats(State(context): State<Arc<AppContext>>, headers: HeaderMap) -> Response {
    if !has_voice_secret(&headers, &context.config.voice_secret) {
        return unauthorized();
    }
    match context.recorder.stats().await {
        Some(view) => Json(view).into_response(),
        None => error_response(StatusCode::SERVICE_UNAVAILABLE, "The recorder has stopped."),
    }
}

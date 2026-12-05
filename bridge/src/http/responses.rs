use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse as _, Response};
use serde_json::json;
use utoipa::ToSchema;

pub(crate) fn error_response(status: StatusCode, message: &str) -> Response {
    (status, Json(json!({ "error": message }))).into_response()
}

pub(crate) fn unauthorized() -> Response {
    error_response(StatusCode::UNAUTHORIZED, "Wrong or missing secret.")
}

/// The body of every JSON error answer.
#[allow(dead_code, reason = "OpenAPI mirror; only its schema is read")]
#[derive(ToSchema)]
#[cfg_attr(test, derive(serde::Serialize))]
pub(crate) struct ErrorBody {
    /// What is wrong, in English, for a person to read.
    #[schema(examples("Wrong or missing secret."))]
    error: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn error_body_mirrors_error_response() {
        let response = error_response(StatusCode::BAD_REQUEST, "x");
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        let sent: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        let mirror = ErrorBody {
            error: "x".to_owned(),
        };
        assert_eq!(sent, serde_json::to_value(mirror).unwrap());
    }
}

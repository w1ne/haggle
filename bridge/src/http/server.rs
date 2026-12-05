use std::sync::Arc;

use axum::Router;
use axum::extract::DefaultBodyLimit;
use axum::routing::{get, post};
use axum::serve::ListenerExt as _;
use tokio::net::TcpListener;
use tracing::{info, warn};

use super::handlers::{call_status, health, incoming_call, media_stream, place_call, stats};
use crate::config::Config;
use crate::error::Error;
use crate::services::context::AppContext;

const MAX_BODY_BYTES: usize = 32 * 1_024;

/// Serves the bridge on `listener` until the listener fails.
///
/// # Errors
/// `Error` when a shared client cannot be built or the listener fails.
pub async fn serve(config: Config, listener: TcpListener) -> Result<(), Error> {
    let context = Arc::new(AppContext::start(config)?);
    info!("mode: {}", context.config.mode_summary());
    info!("listening on {}", listener.local_addr()?);
    let listener = listener.tap_io(|stream| {
        if let Err(error) = stream.set_nodelay(true) {
            warn!("TCP_NODELAY on an incoming connection: {error}");
        }
    });
    axum::serve(listener, router(context)).await?;
    Ok(())
}

fn router(context: Arc<AppContext>) -> Router {
    Router::new()
        .route("/healthz", get(health))
        .route("/call", post(place_call))
        .route("/voice", post(incoming_call))
        .route("/calls/{id}", get(call_status))
        .route("/stats", get(stats))
        .route("/media", get(media_stream))
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .with_state(context)
}

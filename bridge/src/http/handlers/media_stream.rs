//! `GET /media`: the Twilio media stream. The `start` message names the call; the
//! socket is then handed to that call's task.

use std::sync::Arc;
use std::time::Duration;

use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::response::Response;
use tokio::time::{Instant, timeout};
use tracing::{debug, info};

use crate::models::CallId;
use crate::services::call::PhoneAttach;
use crate::services::context::AppContext;
use crate::twilio::StreamEvent;

const START_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_MESSAGE_BYTES: usize = 64 * 1_024;

struct StreamStart {
    stream_sid: String,
    call_sid: Option<String>,
    call_id: Option<String>,
}

#[utoipa::path(
    get,
    path = "/media",
    tag = "twilio",
    summary = "WebSocket for Twilio Media Streams",
    description = "Twilio connects here after the TwiML `<Connect><Stream>` of `POST /call` or \
        `POST /voice`. Without a carrier, the `fake-phone` binary connects the same way. The frames are Twilio Media \
        Streams JSON messages, which OpenAPI cannot describe. The `start` message must arrive \
        within 5 seconds and carry the call id as the custom parameter `id`. The bridge closes \
        the socket for an unknown id or an id whose stream is already attached.",
    responses(
        (status = 101, description = "Switching Protocols: the WebSocket is open."),
        (status = 400, description = "Not a valid WebSocket upgrade request. axum answers in \
            plain text.", body = String, content_type = "text/plain"),
    ),
)]
pub(crate) async fn media_stream(
    State(context): State<Arc<AppContext>>,
    upgrade: WebSocketUpgrade,
) -> Response {
    upgrade
        .max_message_size(MAX_MESSAGE_BYTES)
        .on_upgrade(move |socket| attach_stream(context, socket))
}

async fn attach_stream(context: Arc<AppContext>, mut socket: WebSocket) {
    let start = match timeout(START_TIMEOUT, read_start(&mut socket)).await {
        Ok(Some(start)) => start,
        Ok(None) => return,
        Err(_) => {
            info!("media stream sent no start within {START_TIMEOUT:?}");
            close(socket).await;
            return;
        }
    };
    let started_at = Instant::now();
    let claim = start
        .call_id
        .as_deref()
        .and_then(CallId::parse)
        .and_then(|id| context.registry.claim(id));
    let Some(claim) = claim else {
        info!("media stream for an unknown or already attached call; closing");
        close(socket).await;
        return;
    };
    let attach = PhoneAttach {
        socket,
        stream_sid: start.stream_sid,
        call_sid: start.call_sid,
        started_at,
    };
    if let Err(attach) = claim.send(attach) {
        info!("the call ended before its stream attached; closing");
        close(attach.socket).await;
    }
}

/// Reads until `start`. `None` when the socket closes first.
async fn read_start(socket: &mut WebSocket) -> Option<StreamStart> {
    while let Some(Ok(message)) = socket.recv().await {
        let parsed = match message {
            Message::Text(text) => StreamEvent::parse(text.as_bytes()),
            Message::Binary(bytes) => StreamEvent::parse(&bytes),
            Message::Close(_) => return None,
            Message::Ping(_) | Message::Pong(_) => continue,
        };
        match parsed {
            Ok(StreamEvent::Start { stream_sid, start }) => {
                return Some(StreamStart {
                    stream_sid: start.stream_sid.or(stream_sid).unwrap_or_default(),
                    call_sid: start.call_sid,
                    call_id: start.custom_parameters.get("id").cloned(),
                });
            }
            Ok(_) => {}
            Err(error) => debug!("media message before start does not parse: {error}"),
        }
    }
    None
}

async fn close(mut socket: WebSocket) {
    if let Err(error) = socket.send(Message::Close(None)).await {
        debug!("closing a media stream: {error}");
    }
}

//! The phone side of a call: the Twilio media stream WebSocket.

use axum::extract::ws::{Message, WebSocket};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use tokio::time::{Instant, timeout};
use tracing::debug;

use crate::deadlines::{CLOSE_TIMEOUT, WRITE_TIMEOUT};
use crate::error::Error;
use crate::twilio::{StreamEvent, StreamMessages};

/// A stream that sent `start` and is handed to its call task.
pub(crate) struct PhoneAttach {
    pub(crate) socket: WebSocket,
    pub(crate) stream_sid: String,
    pub(crate) call_sid: Option<String>,
    /// When `start` arrived.
    pub(crate) started_at: Instant,
}

pub(crate) struct PhoneLink {
    socket: WebSocket,
    messages: StreamMessages,
    payload: String,
    marks_sent: u64,
    marks_echoed: u64,
}

impl PhoneLink {
    pub(crate) fn new(socket: WebSocket, stream_sid: &str) -> Self {
        Self {
            socket,
            messages: StreamMessages::new(stream_sid),
            payload: String::with_capacity(8_192),
            marks_sent: 0,
            marks_echoed: 0,
        }
    }

    /// The next Twilio event; `None` when the stream is closed. Messages that do not
    /// parse are skipped. Cancel-safe.
    pub(crate) async fn receive(&mut self) -> Option<StreamEvent> {
        loop {
            let parsed = match self.socket.recv().await? {
                Ok(Message::Text(text)) => StreamEvent::parse(text.as_bytes()),
                Ok(Message::Binary(bytes)) => StreamEvent::parse(&bytes),
                Ok(Message::Close(_)) | Err(_) => return None,
                Ok(Message::Ping(_) | Message::Pong(_)) => continue,
            };
            match parsed {
                Ok(event) => return Some(event),
                Err(error) => debug!("phone message does not parse: {error}"),
            }
        }
    }

    /// Sends mu-law audio, then a mark that Twilio echoes when the audio has played.
    pub(crate) async fn send_audio(&mut self, mulaw: &[u8]) -> Result<(), Error> {
        self.payload.clear();
        STANDARD.encode_string(mulaw, &mut self.payload);
        let media = self.messages.media(&self.payload);
        self.send(media).await?;
        self.marks_sent += 1;
        let mark = self.messages.mark(&format!("m{}", self.marks_sent));
        self.send(mark).await
    }

    /// Twilio drops the audio it has not played and echoes the pending marks.
    pub(crate) async fn clear(&mut self) -> Result<(), Error> {
        let clear = self.messages.clear();
        self.send(clear).await
    }

    pub(crate) fn on_mark_echoed(&mut self) {
        self.marks_echoed = (self.marks_echoed + 1).min(self.marks_sent);
    }

    /// True while agent audio sent to the phone has not finished playing.
    pub(crate) fn audio_playing(&self) -> bool {
        self.marks_echoed < self.marks_sent
    }

    pub(crate) async fn close(mut self) {
        match timeout(CLOSE_TIMEOUT, self.socket.send(Message::Close(None))).await {
            Ok(Ok(())) => {}
            Ok(Err(error)) => debug!("closing the phone socket: {error}"),
            Err(_) => debug!("closing the phone socket: no progress for {CLOSE_TIMEOUT:?}"),
        }
    }

    async fn send(&mut self, text: String) -> Result<(), Error> {
        timeout(WRITE_TIMEOUT, self.socket.send(Message::text(text)))
            .await
            .map_err(|_| Error::Phone(format!("send: no progress for {WRITE_TIMEOUT:?}")))?
            .map_err(|error| Error::Phone(format!("send: {error}")))
    }
}

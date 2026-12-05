//! One Live API WebSocket: connect, set up, send, receive.

use std::fmt::Write as _;
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures_util::{SinkExt as _, StreamExt as _};
use tokio::net::TcpStream;
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::client::IntoClientRequest as _;
use tokio_tungstenite::tungstenite::http::Uri;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::{self, Message};
use tokio_tungstenite::{Connector, MaybeTlsStream, WebSocketStream};
use tracing::{debug, warn};

use super::server_message::ServerMessage;
use crate::config::Secret;
use crate::deadlines::{CLOSE_TIMEOUT, WRITE_TIMEOUT};
use crate::error::Error;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(5);
const SETUP_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_ERROR_BODY: usize = 300;

/// Opens Live sessions. One per process: it holds the TLS configuration, so TLS
/// sessions are resumed across calls.
#[derive(Clone)]
pub struct GeminiConnector {
    /// Address without the key.
    url: String,
    host: String,
    port: u16,
    api_key: Secret,
    tls: Connector,
}

pub struct GeminiSession {
    socket: WebSocketStream<MaybeTlsStream<TcpStream>>,
    ping_sent_at: Option<Instant>,
    close_reason: Option<String>,
}

impl GeminiConnector {
    /// # Errors
    /// `Error::Config` when `ws_url` is not a `ws://` or `wss://` address with a host;
    /// `Error::Tls` when the TLS configuration cannot be built.
    pub fn new(ws_url: &str, api_key: Secret) -> Result<Self, Error> {
        let uri: Uri = ws_url
            .parse()
            .map_err(|_| Error::Config("GEMINI_WS_URL is not a valid address".to_owned()))?;
        let default_port = match uri.scheme_str() {
            Some("wss") => 443,
            Some("ws") => 80,
            _ => {
                return Err(Error::Config(
                    "GEMINI_WS_URL must use ws:// or wss://".to_owned(),
                ));
            }
        };
        let host = uri
            .host()
            .ok_or_else(|| Error::Config("GEMINI_WS_URL has no host".to_owned()))?
            .trim_start_matches('[')
            .trim_end_matches(']')
            .to_owned();
        Ok(Self {
            url: ws_url.to_owned(),
            host,
            port: uri.port_u16().unwrap_or(default_port),
            api_key,
            tls: Connector::Rustls(tls_client_config()?),
        })
    }

    /// Connects, sends `setup` and waits for `setupComplete`.
    ///
    /// # Errors
    /// `Error::Timeout` or `Error::Gemini` when a step fails. No error contains the key.
    pub async fn open(&self, setup: &str) -> Result<GeminiSession, Error> {
        let socket = self.connect_tcp().await?;
        let websocket = self.handshake(socket).await?;
        let mut session = GeminiSession {
            socket: websocket,
            ping_sent_at: None,
            close_reason: None,
        };
        session.send(setup.to_owned()).await?;
        timeout(SETUP_TIMEOUT, session.wait_for_setup_complete())
            .await
            .map_err(|_| Error::Timeout("Gemini setupComplete"))??;
        Ok(session)
    }

    async fn connect_tcp(&self) -> Result<TcpStream, Error> {
        let socket = timeout(
            CONNECT_TIMEOUT,
            TcpStream::connect((self.host.as_str(), self.port)),
        )
        .await
        .map_err(|_| Error::Timeout("Gemini TCP connect"))?
        .map_err(|error| Error::Gemini(format!("TCP connect to {}: {error}", self.host)))?;
        socket.set_nodelay(true)?;
        Ok(socket)
    }

    async fn handshake(
        &self,
        socket: TcpStream,
    ) -> Result<WebSocketStream<MaybeTlsStream<TcpStream>>, Error> {
        let separator = if self.url.contains('?') { '&' } else { '?' };
        let address = format!(
            "{}{separator}key={}",
            self.url,
            percent_encode(self.api_key.expose())
        );
        let request = address
            .into_client_request()
            .map_err(|error| self.error("bad request", &error))?;
        let config = WebSocketConfig::default();
        let (websocket, _response) = timeout(
            HANDSHAKE_TIMEOUT,
            tokio_tungstenite::client_async_tls_with_config(
                request,
                socket,
                Some(config),
                Some(self.tls.clone()),
            ),
        )
        .await
        .map_err(|_| Error::Timeout("Gemini TLS and WebSocket handshake"))?
        .map_err(|error| self.error("handshake", &describe(error)))?;
        Ok(websocket)
    }

    fn error(&self, step: &str, detail: &dyn std::fmt::Display) -> Error {
        Error::Gemini(self.api_key.redact(&format!("{step}: {detail}")))
    }
}

impl GeminiSession {
    pub(crate) async fn send(&mut self, text: String) -> Result<(), Error> {
        self.write(Message::text(text), "send").await
    }

    async fn write(&mut self, message: Message, step: &str) -> Result<(), Error> {
        timeout(WRITE_TIMEOUT, self.socket.send(message))
            .await
            .map_err(|_| Error::Timeout("write to the Gemini socket"))?
            .map_err(|error| Error::Gemini(format!("{step}: {error}")))
    }

    /// The next data message. `None` when the socket is closed or failed; see
    /// [`GeminiSession::close_reason`]. Messages that do not parse are logged and skipped.
    /// Cancel-safe.
    pub(crate) async fn next_message(&mut self) -> Option<ServerMessage> {
        loop {
            let frame = match self.socket.next().await {
                Some(Ok(frame)) => frame,
                Some(Err(error)) => {
                    self.close_reason = Some(format!("receive: {error}"));
                    return None;
                }
                None => return None,
            };
            // The docs do not say whether frames are text or binary: both are accepted.
            let parsed = match &frame {
                Message::Text(text) => ServerMessage::parse(text.as_bytes()),
                Message::Binary(bytes) => ServerMessage::parse(bytes),
                Message::Pong(_) => {
                    self.ping_sent_at = None;
                    continue;
                }
                Message::Close(close) => {
                    self.close_reason = Some(close.as_ref().map_or_else(
                        || "closed without a reason".to_owned(),
                        |frame| format!("closed: {} {}", frame.code, frame.reason),
                    ));
                    return None;
                }
                Message::Ping(_) | Message::Frame(_) => continue,
            };
            match parsed {
                Ok(message) => return Some(message),
                Err(error) => warn!("Gemini sent a message that does not parse: {error}"),
            }
        }
    }

    pub(crate) async fn ping(&mut self) -> Result<(), Error> {
        if self.ping_sent_at.is_none() {
            self.ping_sent_at = Some(Instant::now());
        }
        self.write(Message::Ping(Vec::new().into()), "ping").await
    }

    /// True when a ping is unanswered for longer than `limit`.
    pub(crate) fn pong_overdue(&self, now: Instant, limit: Duration) -> bool {
        self.ping_sent_at
            .is_some_and(|sent_at| now.duration_since(sent_at) > limit)
    }

    pub(crate) fn close_reason(&self) -> &str {
        self.close_reason.as_deref().unwrap_or("socket ended")
    }

    pub async fn close(mut self) {
        match timeout(CLOSE_TIMEOUT, self.socket.close(None)).await {
            Ok(Ok(())) => {}
            Ok(Err(error)) => debug!("closing the Gemini socket: {error}"),
            Err(_) => debug!("closing the Gemini socket: no progress for {CLOSE_TIMEOUT:?}"),
        }
    }

    async fn wait_for_setup_complete(&mut self) -> Result<(), Error> {
        while let Some(message) = self.next_message().await {
            if message.setup_complete.is_some() {
                return Ok(());
            }
            debug!("Gemini message before setupComplete ignored");
        }
        Err(Error::Gemini(format!(
            "session ended before setupComplete ({})",
            self.close_reason()
        )))
    }
}

fn tls_client_config() -> Result<Arc<rustls::ClientConfig>, Error> {
    let provider = Arc::new(rustls::crypto::aws_lc_rs::default_provider());
    let roots = rustls::RootCertStore {
        roots: webpki_roots::TLS_SERVER_ROOTS.to_vec(),
    };
    let config = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()?
        .with_root_certificates(roots)
        .with_no_client_auth();
    Ok(Arc::new(config))
}

/// The handshake error, with the start of the HTTP body when the server refused.
fn describe(error: tungstenite::Error) -> String {
    match error {
        tungstenite::Error::Http(response) => {
            let body = response
                .body()
                .as_deref()
                .map_or_else(Default::default, String::from_utf8_lossy);
            let body: String = body.chars().take(MAX_ERROR_BODY).collect();
            format!("HTTP {}: {body}", response.status())
        }
        other => other.to_string(),
    }
}

/// Percent-encodes everything except RFC 3986 unreserved characters.
fn percent_encode(text: &str) -> String {
    let mut encoded = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            encoded.push(char::from(byte));
        } else {
            let _ = write!(encoded, "%{byte:02X}");
        }
    }
    encoded
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_encode_keeps_unreserved_characters() {
        assert_eq!(percent_encode("AIza-_.~09"), "AIza-_.~09");
        assert_eq!(percent_encode("a b/&"), "a%20b%2F%26");
    }

    #[test]
    fn connector_rejects_other_schemes() {
        let secret = Secret::new("k".to_owned());
        assert!(GeminiConnector::new("https://example.com/x", secret.clone()).is_err());
        assert!(GeminiConnector::new("ws://127.0.0.1:9/x", secret).is_ok());
    }
}

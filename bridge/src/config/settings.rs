use std::fmt;
use std::net::SocketAddr;
use std::time::Duration;

use super::secret::Secret;

/// All settings of the server, read and validated once at start.
#[derive(Debug, Clone)]
pub struct Config {
    pub(crate) listen_addr: SocketAddr,
    pub(crate) public_url: Option<String>,
    pub(crate) voice_secret: Secret,
    pub(crate) gemini: GeminiSettings,
    pub(crate) call_language: String,
    pub(crate) call_language_code: String,
    pub(crate) twilio: Option<TwilioSettings>,
    pub(crate) turn: TurnSettings,
    pub(crate) hold_greeting: bool,
    pub(crate) prewarm_ttl: Duration,
    pub(crate) ring_timeout_secs: u32,
    pub(crate) max_call: Duration,
}

#[derive(Debug, Clone)]
pub(crate) struct GeminiSettings {
    pub(crate) api_key: Secret,
    pub(crate) ws_url: String,
    pub(crate) model: String,
    pub(crate) voice: Option<String>,
}

#[derive(Debug, Clone)]
pub(crate) struct TwilioSettings {
    pub(crate) account_sid: String,
    pub(crate) auth_token: Secret,
    pub(crate) from: String,
    pub(crate) api_base: String,
    pub(crate) whatsapp_from: String,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct TurnSettings {
    pub(crate) mode: TurnMode,
    pub(crate) silence_ms: u32,
    pub(crate) early_end_ms: u32,
    pub(crate) commit_ms: u32,
    pub(crate) speech_rms: u16,
}

/// Who decides that the callee has finished speaking.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TurnMode {
    /// Gemini's automatic activity detection.
    Server,
    /// The bridge's own endpoint detector, with early answer and hold.
    Early,
}

impl fmt::Display for TurnMode {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(match self {
            Self::Server => "server",
            Self::Early => "early",
        })
    }
}

impl Config {
    #[must_use]
    pub fn listen_addr(&self) -> SocketAddr {
        self.listen_addr
    }

    /// One line for the start-up log: carrier mode, turn mode and model. No secrets.
    #[must_use]
    pub fn mode_summary(&self) -> String {
        let carrier = match &self.twilio {
            Some(twilio) => format!("Twilio on (API {})", twilio.api_base),
            None => {
                "no carrier: POST /call only prewarms, connect a fake phone to /media".to_owned()
            }
        };
        format!(
            "{carrier}; turn mode {}; model {}; hold greeting {}",
            self.turn.mode, self.gemini.model, self.hold_greeting
        )
    }

    pub(crate) fn carrier_enabled(&self) -> bool {
        self.twilio.is_some()
    }

    /// `wss://` address of `/media` that goes into TwiML.
    pub(crate) fn media_stream_url(&self) -> Option<String> {
        let public_url = self.public_url.as_deref()?;
        let websocket = public_url
            .strip_prefix("https://")
            .map(|rest| format!("wss://{rest}"))
            .or_else(|| {
                public_url
                    .strip_prefix("http://")
                    .map(|rest| format!("ws://{rest}"))
            })?;
        Some(format!("{websocket}/media"))
    }

    /// The address Twilio signs for the inbound call webhook.
    pub(crate) fn voice_webhook_url(&self) -> Option<String> {
        self.public_url.as_deref().map(|url| format!("{url}/voice"))
    }
}

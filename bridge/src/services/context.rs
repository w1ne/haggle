use serde_json::Value;

use super::metrics::Metrics;
use super::outcome_tool::report_outcome_declaration;
use super::recorder::{RecorderHandle, spawn_recorder};
use super::registry::PhoneRegistry;
use crate::config::Config;
use crate::error::Error;
use crate::gemini::GeminiConnector;
use crate::twilio::TwilioClient;

/// Everything the handlers and call tasks share. Read-only after start, except the
/// registry.
pub(crate) struct AppContext {
    pub(crate) config: Config,
    pub(crate) gemini: GeminiConnector,
    pub(crate) twilio: Option<TwilioClient>,
    pub(crate) recorder: RecorderHandle,
    pub(crate) registry: PhoneRegistry,
    pub(crate) report_outcome: Value,
}

impl AppContext {
    /// Builds the shared clients and starts the recorder task.
    pub(crate) fn start(config: Config) -> Result<Self, Error> {
        let gemini = GeminiConnector::new(&config.gemini.ws_url, config.gemini.api_key.clone())?;
        let twilio = config.twilio.as_ref().map(TwilioClient::new).transpose()?;
        let recorder = spawn_recorder(Metrics::new()?);
        Ok(Self {
            config,
            gemini,
            twilio,
            recorder,
            registry: PhoneRegistry::default(),
            report_outcome: report_outcome_declaration(),
        })
    }
}

use std::net::SocketAddr;
use std::str::FromStr;
use std::time::Duration;

use super::secret::Secret;
use super::settings::{Config, GeminiSettings, TurnMode, TurnSettings, TwilioSettings};
use crate::error::Error;

/// The model used when `GEMINI_MODEL` is unset.
pub const DEFAULT_GEMINI_MODEL: &str = "gemini-4-live";

/// The Live API endpoint used when `GEMINI_WS_URL` is unset.
pub const DEFAULT_GEMINI_WS_URL: &str = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

impl Config {
    /// Reads the configuration from the process environment.
    ///
    /// # Errors
    /// Returns `Error::Config` that names every missing or invalid variable. The
    /// message never contains a variable's value.
    pub fn from_env() -> Result<Self, Error> {
        Self::from_lookup(|name| std::env::var(name).ok())
    }

    /// Reads the configuration through `lookup`, which returns the value of a variable.
    ///
    /// # Errors
    /// Same as [`Config::from_env`].
    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> Result<Self, Error> {
        let mut reader = Reader {
            lookup: &lookup,
            problems: Vec::new(),
        };
        let config = read_config(&mut reader);
        check_consistency(&config, &mut reader.problems);
        if reader.problems.is_empty() {
            Ok(config)
        } else {
            Err(Error::Config(reader.problems.join("; ")))
        }
    }
}

fn read_config(reader: &mut Reader<'_>) -> Config {
    Config {
        listen_addr: reader.parsed("LISTEN_ADDR", SocketAddr::from(([0, 0, 0, 0], 8787))),
        public_url: reader
            .optional("PUBLIC_URL")
            .map(|url| url.trim_end_matches('/').to_owned()),
        voice_secret: reader.required_secret("VOICE_SECRET"),
        gemini: read_gemini(reader),
        call_language: reader.text("CALL_LANGUAGE", "Hungarian"),
        call_language_code: reader.text("CALL_LANGUAGE_CODE", "hu-HU"),
        twilio: read_twilio(reader),
        turn: read_turn(reader),
        hold_greeting: reader.flag("HOLD_GREETING", true),
        prewarm_ttl: Duration::from_secs(reader.parsed("PREWARM_TTL_SECS", 90)),
        ring_timeout_secs: reader.parsed("RING_TIMEOUT_SECS", 30),
        max_call: Duration::from_secs(reader.parsed("MAX_CALL_SECS", 480)),
    }
}

fn read_gemini(reader: &mut Reader<'_>) -> GeminiSettings {
    GeminiSettings {
        api_key: reader.required_secret("GEMINI_API_KEY"),
        ws_url: reader.text("GEMINI_WS_URL", DEFAULT_GEMINI_WS_URL),
        model: reader.text("GEMINI_MODEL", DEFAULT_GEMINI_MODEL),
        voice: reader.optional("GEMINI_VOICE"),
    }
}

fn read_twilio(reader: &mut Reader<'_>) -> Option<TwilioSettings> {
    let account_sid = reader.optional("TWILIO_ACCOUNT_SID");
    let auth_token = reader.optional("TWILIO_AUTH_TOKEN");
    let from = reader.optional("TWILIO_FROM");
    let api_base = reader
        .text("TWILIO_API_BASE", "https://api.twilio.com")
        .trim_end_matches('/')
        .to_owned();
    let whatsapp_from = reader.text("TWILIO_WHATSAPP_FROM", "whatsapp:+14155238886");
    match (account_sid, auth_token, from) {
        (Some(account_sid), Some(auth_token), Some(from)) => Some(TwilioSettings {
            account_sid,
            auth_token: Secret::new(auth_token),
            from,
            api_base,
            whatsapp_from,
        }),
        (None, None, None) => None,
        (account_sid, auth_token, from) => {
            let missing: Vec<&str> = [
                ("TWILIO_ACCOUNT_SID", account_sid.is_none()),
                ("TWILIO_AUTH_TOKEN", auth_token.is_none()),
                ("TWILIO_FROM", from.is_none()),
            ]
            .into_iter()
            .filter_map(|(name, is_missing)| is_missing.then_some(name))
            .collect();
            reader.problems.push(format!(
                "set all three of TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM, or none; missing: {}",
                missing.join(", ")
            ));
            None
        }
    }
}

fn read_turn(reader: &mut Reader<'_>) -> TurnSettings {
    let mode = match reader.text("TURN_MODE", "server").as_str() {
        "server" => TurnMode::Server,
        "early" => TurnMode::Early,
        _ => {
            reader
                .problems
                .push("TURN_MODE must be `server` or `early`".to_owned());
            TurnMode::Server
        }
    };
    TurnSettings {
        mode,
        silence_ms: reader.parsed("SILENCE_MS", 350),
        early_end_ms: reader.parsed("EARLY_END_MS", 150),
        commit_ms: reader.parsed("COMMIT_MS", 500),
        speech_rms: reader.parsed("SPEECH_RMS", 700),
    }
}

fn check_consistency(config: &Config, problems: &mut Vec<String>) {
    let ws_url = config.gemini.ws_url.as_str();
    if !(ws_url.starts_with("wss://") || ws_url.starts_with("ws://")) {
        problems.push("GEMINI_WS_URL must start with wss:// or ws://".to_owned());
    }
    if config.twilio.is_some() {
        match config.public_url.as_deref() {
            None => problems.push("PUBLIC_URL is required when Twilio is set".to_owned()),
            Some(url) if !url.starts_with("https://") => {
                problems.push("PUBLIC_URL must start with https://".to_owned());
            }
            Some(_) => {}
        }
    }
    check_turn_numbers(&config.turn, problems);
    check_durations(config, problems);
}

fn check_turn_numbers(turn: &TurnSettings, problems: &mut Vec<String>) {
    if !(10..=10_000).contains(&turn.silence_ms) {
        problems.push("SILENCE_MS must be between 10 and 10000".to_owned());
    }
    if turn.early_end_ms < 10 {
        problems.push("EARLY_END_MS must be at least 10".to_owned());
    }
    if turn.commit_ms <= turn.early_end_ms {
        problems.push("COMMIT_MS must be greater than EARLY_END_MS".to_owned());
    }
    if turn.speech_rms == 0 {
        problems.push("SPEECH_RMS must be greater than 0".to_owned());
    }
}

fn check_durations(config: &Config, problems: &mut Vec<String>) {
    if !(Duration::from_secs(1)..=Duration::from_secs(600)).contains(&config.prewarm_ttl) {
        problems.push("PREWARM_TTL_SECS must be between 1 and 600".to_owned());
    }
    if !(5..=600).contains(&config.ring_timeout_secs) {
        problems.push("RING_TIMEOUT_SECS must be between 5 and 600".to_owned());
    }
    if !(Duration::from_secs(10)..=Duration::from_secs(3_600)).contains(&config.max_call) {
        problems.push("MAX_CALL_SECS must be between 10 and 3600".to_owned());
    }
}

struct Reader<'a> {
    lookup: &'a dyn Fn(&str) -> Option<String>,
    problems: Vec<String>,
}

impl Reader<'_> {
    /// The value, or `None` when the variable is unset or blank.
    fn optional(&self, name: &str) -> Option<String> {
        (self.lookup)(name)
            .map(|value| value.trim().to_owned())
            .filter(|value| !value.is_empty())
    }

    fn text(&self, name: &str, default: &str) -> String {
        self.optional(name).unwrap_or_else(|| default.to_owned())
    }

    fn required_secret(&mut self, name: &str) -> Secret {
        self.optional(name).map_or_else(
            || {
                self.problems.push(format!("{name} is required"));
                Secret::new(String::new())
            },
            Secret::new,
        )
    }

    fn flag(&mut self, name: &str, default: bool) -> bool {
        match self.optional(name).as_deref() {
            None => default,
            Some("true" | "1" | "yes") => true,
            Some("false" | "0" | "no") => false,
            Some(_) => {
                self.problems.push(format!("{name} must be true or false"));
                default
            }
        }
    }

    fn parsed<T: FromStr>(&mut self, name: &str, default: T) -> T {
        match self.optional(name) {
            Some(raw) => raw.parse().unwrap_or_else(|_| {
                self.problems.push(format!("{name} has an invalid value"));
                default
            }),
            None => default,
        }
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;

    fn config_from(pairs: &[(&str, &str)]) -> Result<Config, Error> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(key, value)| ((*key).to_owned(), (*value).to_owned()))
            .collect();
        Config::from_lookup(|name| map.get(name).cloned())
    }

    #[test]
    fn defaults_apply_with_only_the_required_variables() {
        let config = config_from(&[("VOICE_SECRET", "s"), ("GEMINI_API_KEY", "k")]).unwrap();
        assert_eq!(config.listen_addr.to_string(), "0.0.0.0:8787");
        assert_eq!(config.gemini.model, "gemini-4-live");
        assert_eq!(config.turn.mode, TurnMode::Server);
        assert_eq!(config.turn.commit_ms, 500);
        assert!(config.hold_greeting);
        assert!(config.twilio.is_none());
        assert_eq!(config.prewarm_ttl, Duration::from_secs(90));
    }

    #[test]
    fn missing_variables_are_all_named_and_values_are_not_shown() {
        let error = config_from(&[("TWILIO_AUTH_TOKEN", "very-secret-token")]).unwrap_err();
        let message = error.to_string();
        assert!(message.contains("VOICE_SECRET is required"));
        assert!(message.contains("GEMINI_API_KEY is required"));
        assert!(message.contains("missing: TWILIO_ACCOUNT_SID, TWILIO_FROM"));
        assert!(!message.contains("very-secret-token"));
    }

    #[test]
    fn twilio_needs_an_https_public_url() {
        let error = config_from(&[
            ("VOICE_SECRET", "s"),
            ("GEMINI_API_KEY", "k"),
            ("TWILIO_ACCOUNT_SID", "AC1"),
            ("TWILIO_AUTH_TOKEN", "t"),
            ("TWILIO_FROM", "+3610000000"),
            ("PUBLIC_URL", "http://insecure.example"),
        ])
        .unwrap_err();
        assert!(
            error
                .to_string()
                .contains("PUBLIC_URL must start with https://")
        );
    }

    #[test]
    fn media_url_uses_the_websocket_scheme() {
        let config = config_from(&[
            ("VOICE_SECRET", "s"),
            ("GEMINI_API_KEY", "k"),
            ("PUBLIC_URL", "https://bridge.example/"),
        ])
        .unwrap();
        assert_eq!(
            config.media_stream_url().unwrap(),
            "wss://bridge.example/media"
        );
        assert_eq!(
            config.voice_webhook_url().unwrap(),
            "https://bridge.example/voice"
        );
    }

    #[test]
    fn durations_have_upper_bounds() {
        for (name, value, problem) in [
            (
                "MAX_CALL_SECS",
                "3601",
                "MAX_CALL_SECS must be between 10 and 3600",
            ),
            (
                "PREWARM_TTL_SECS",
                "601",
                "PREWARM_TTL_SECS must be between 1 and 600",
            ),
            (
                "PREWARM_TTL_SECS",
                "18446744073709551615",
                "PREWARM_TTL_SECS must be between 1 and 600",
            ),
        ] {
            let error = config_from(&[
                ("VOICE_SECRET", "s"),
                ("GEMINI_API_KEY", "k"),
                (name, value),
            ])
            .unwrap_err();
            assert!(
                error.to_string().contains(problem),
                "{name}={value}: {error}"
            );
        }
        let config = config_from(&[
            ("VOICE_SECRET", "s"),
            ("GEMINI_API_KEY", "k"),
            ("MAX_CALL_SECS", "3600"),
            ("PREWARM_TTL_SECS", "600"),
        ])
        .unwrap();
        assert_eq!(config.max_call, Duration::from_secs(3_600));
    }

    #[test]
    fn commit_must_come_after_early_end() {
        let error = config_from(&[
            ("VOICE_SECRET", "s"),
            ("GEMINI_API_KEY", "k"),
            ("EARLY_END_MS", "300"),
            ("COMMIT_MS", "200"),
        ])
        .unwrap_err();
        assert!(
            error
                .to_string()
                .contains("COMMIT_MS must be greater than EARLY_END_MS")
        );
    }
}

use std::io;

/// The one error type of the crate. No variant carries a secret: messages that can
/// contain one are redacted before they become an `Error`.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("configuration: {0}")]
    Config(String),

    #[error("Gemini: {0}")]
    Gemini(String),

    #[error("Twilio: {0}")]
    Twilio(String),

    #[error("phone stream: {0}")]
    Phone(String),

    #[error("timed out: {0}")]
    Timeout(&'static str),

    #[error("TLS setup: {0}")]
    Tls(#[from] rustls::Error),

    #[error("metrics: {0}")]
    Metrics(String),

    #[error("I/O: {0}")]
    Io(#[from] io::Error),
}

//! Phone call audio bridge between Twilio Media Streams and the Gemini Live API.

pub mod audio;
pub mod config;
mod deadlines;
mod error;
pub mod gemini;
mod http;
mod models;
mod services;
pub mod twilio;

pub use config::{Config, Secret, TurnMode};
pub use error::Error;
pub use http::{openapi_json, serve};
pub use models::CallId;

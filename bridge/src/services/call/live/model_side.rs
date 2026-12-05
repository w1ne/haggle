//! The model side of a live call: model audio, transcripts, tool calls, keep-alive.

use std::time::Duration;

use tokio::time::Instant;
use tracing::{debug, info};

use super::call::{CallEnd, Goodbye, LiveCall};
use crate::error::Error;
use crate::gemini::{FunctionCall, InlineData, ServerContent, ServerMessage, tool_response};
use crate::models::{Outcome, Speaker};
use crate::services::call::reply_gate::Admission;
use crate::services::metrics::{Counter, Stage};
use crate::services::outcome_tool::REPORT_OUTCOME;
use crate::services::recorder::RecorderEvent;

/// After `report_outcome`, the longest wait for the goodbye to finish playing.
const HANGUP_CAP: Duration = Duration::from_secs(5);
/// After `report_outcome` without `turnComplete`, the wait for more goodbye audio.
/// `voice/server.ts` waited the same time.
const GOODBYE_QUIET: Duration = Duration::from_millis(1_500);
/// A ping without a pong for this long means the model socket is dead.
const PONG_LIMIT: Duration = Duration::from_secs(30);

impl LiveCall {
    pub(super) async fn on_model_message_or_close(
        &mut self,
        message: Option<ServerMessage>,
    ) -> Result<(), Error> {
        if let Some(message) = message {
            return self.on_model_message(message).await;
        }
        self.end = Some(CallEnd::ModelEnded(self.model.close_reason().to_owned()));
        Ok(())
    }

    /// Handles every field of one message: content first, then tool calls, then `goAway`.
    pub(super) async fn on_model_message(&mut self, message: ServerMessage) -> Result<(), Error> {
        if let Some(content) = message.server_content {
            self.on_server_content(content).await?;
        }
        if let Some(tool_call) = message.tool_call {
            for call in tool_call.function_calls {
                self.on_function_call(call).await?;
            }
        }
        if let Some(cancellation) = message.tool_call_cancellation {
            debug!(call = %self.id, "tool calls cancelled: {:?}", cancellation.ids);
        }
        if let Some(go_away) = message.go_away {
            info!(call = %self.id, "Gemini goAway, time left {:?}", go_away.time_left);
            self.end = Some(CallEnd::ModelGoAway);
        }
        Ok(())
    }

    /// `interrupted` first, then audio, transcripts and the end of the turn, so audio
    /// that shares a message with `turnComplete` still belongs to that turn.
    async fn on_server_content(&mut self, content: ServerContent) -> Result<(), Error> {
        if content.interrupted {
            self.on_interrupted().await?;
        }
        if let Some(turn) = content.model_turn {
            for part in turn.parts {
                if let Some(audio) = part.inline_data.filter(InlineData::is_pcm_audio) {
                    self.on_model_audio(&audio.data).await?;
                }
            }
        }
        if let Some(text) = content.input_transcription.and_then(|piece| piece.text) {
            self.report_transcript(Speaker::Them, text);
        }
        if let Some(text) = content.output_transcription.and_then(|piece| piece.text) {
            self.report_transcript(Speaker::Agent, text);
        }
        if content.generation_complete || content.turn_complete {
            self.gate.on_model_turn_ended();
        }
        if content.turn_complete {
            self.recorder.report(RecorderEvent::Count(Counter::Turns));
            self.on_model_done_after_outcome();
        }
        Ok(())
    }

    async fn on_model_audio(&mut self, data_base64: &str) -> Result<(), Error> {
        let received_at = Instant::now();
        let admission = self.gate.admit();
        if admission == Admission::Drop {
            return Ok(());
        }
        let mulaw = match self.model_out.convert(data_base64) {
            Ok(mulaw) => mulaw,
            Err(error) => {
                debug!(call = %self.id, "model audio is not base64: {error}");
                return Ok(());
            }
        };
        if admission == Admission::Hold {
            self.gate.hold(mulaw);
            return Ok(());
        }
        if mulaw.is_empty() {
            return Ok(());
        }
        self.recorder.report(RecorderEvent::Latency {
            stage: Stage::ModelToPhone,
            duration: received_at.elapsed(),
        });
        self.phone.send_audio(mulaw).await?;
        self.on_agent_audio_sent();
        Ok(())
    }

    async fn on_interrupted(&mut self) -> Result<(), Error> {
        self.phone.clear().await?;
        self.model_out.reset();
        self.gate.on_interrupted();
        Ok(())
    }

    async fn on_function_call(&mut self, call: FunctionCall) -> Result<(), Error> {
        self.model
            .send(tool_response(call.id.as_deref(), &call.name))
            .await?;
        if call.name != REPORT_OUTCOME {
            debug!(call = %self.id, "unknown function {} answered", call.name);
            return Ok(());
        }
        let outcome = Outcome::new(call.args);
        self.recorder.report(RecorderEvent::Outcome {
            id: self.id,
            outcome: outcome.clone(),
        });
        self.outcome = Some(outcome);
        let now = Instant::now();
        self.goodbye = Some(Goodbye {
            cap_at: now + HANGUP_CAP,
            quiet_at: now + GOODBYE_QUIET,
            model_done: false,
        });
        Ok(())
    }

    pub(super) async fn on_ping_tick(&mut self) -> Result<(), Error> {
        if self
            .model
            .pong_overdue(std::time::Instant::now(), PONG_LIMIT)
        {
            self.end = Some(CallEnd::ModelEnded("no pong from Gemini".to_owned()));
            return Ok(());
        }
        self.model.ping().await
    }
}

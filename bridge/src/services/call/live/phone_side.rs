//! The phone side of a live call: callee audio, the endpoint detector and early mode.

use tokio::time::Instant;
use tracing::debug;

use super::call::{CallEnd, LiveCall};
use crate::audio::EndpointEvent;
use crate::config::TurnMode;
use crate::error::Error;
use crate::gemini::{ACTIVITY_END, ACTIVITY_START};
use crate::services::metrics::{Counter, Stage};
use crate::services::recorder::RecorderEvent;
use crate::twilio::StreamEvent;

impl LiveCall {
    pub(super) async fn on_phone_event(&mut self, event: Option<StreamEvent>) -> Result<(), Error> {
        match event {
            None | Some(StreamEvent::Stop) => self.end = Some(CallEnd::PhoneHungUp),
            Some(StreamEvent::Media { media }) if media.is_inbound() => {
                return self.on_phone_audio(&media.payload).await;
            }
            Some(StreamEvent::Mark) => {
                self.phone.on_mark_echoed();
                self.end_if_goodbye_played();
            }
            Some(_) => {}
        }
        Ok(())
    }

    async fn on_phone_audio(&mut self, payload: &str) -> Result<(), Error> {
        let received_at = Instant::now();
        if let Err(error) = self.phone_in.decode(payload) {
            debug!(call = %self.id, "phone payload is not base64: {error}");
            return Ok(());
        }
        self.detector
            .push(self.phone_in.samples(), &mut self.endpoint_events);
        let mut chunk_sent = false;
        match self.mode {
            TurnMode::Server => {
                self.send_phone_chunk(received_at).await?;
                chunk_sent = true;
            }
            TurnMode::Early => self.history.push(self.phone_in.samples()),
        }
        let mut events = std::mem::take(&mut self.endpoint_events);
        for event in events.drain(..) {
            chunk_sent |= self
                .on_endpoint_event(event, chunk_sent, received_at)
                .await?;
        }
        self.endpoint_events = events;
        if self.activity_open && !chunk_sent {
            self.send_phone_chunk(received_at).await?;
        }
        Ok(())
    }

    async fn send_phone_chunk(&mut self, received_at: Instant) -> Result<(), Error> {
        let message = self.encoder.encode(self.phone_in.samples());
        self.record_latency(Stage::PhoneToModel, received_at.elapsed());
        self.model.send(message).await
    }

    /// Returns true when the current phone chunk was sent to the model.
    async fn on_endpoint_event(
        &mut self,
        event: EndpointEvent,
        chunk_sent: bool,
        received_at: Instant,
    ) -> Result<bool, Error> {
        match event {
            EndpointEvent::SpeechStart => {
                self.timing.on_speech_start();
                if self.mode == TurnMode::Early {
                    self.open_activity().await?;
                    return Ok(true);
                }
            }
            EndpointEvent::EarlyEnd => {
                self.timing.on_speech_end(
                    Instant::now()
                        .checked_sub(self.early_end)
                        .unwrap_or(received_at),
                );
                if self.mode == TurnMode::Early {
                    return self.close_activity(chunk_sent, received_at).await;
                }
            }
            EndpointEvent::Commit => {
                if self.mode == TurnMode::Early {
                    self.play_held_answer().await?;
                }
            }
        }
        Ok(false)
    }

    /// Early mode, start of speech: cancel what must not play, then `activityStart`
    /// and the recent audio, which includes the current chunk.
    ///
    /// Not verified against the live service: whether `activityStart` during
    /// generation cancels it. The gate drops that answer's audio either way.
    async fn open_activity(&mut self) -> Result<(), Error> {
        if self.phone.audio_playing() {
            self.phone.clear().await?;
            self.model_out.reset();
        }
        if self.gate.cancel_for_false_start() {
            self.model_out.reset();
            self.recorder
                .report(RecorderEvent::Count(Counter::FalseStarts));
        } else if self.gate.discard_started_answer() {
            self.model_out.reset();
        }
        self.model.send(ACTIVITY_START.to_owned()).await?;
        self.history.copy_to(&mut self.history_samples);
        let recent_audio = self.encoder.encode(&self.history_samples);
        self.model.send(recent_audio).await?;
        self.activity_open = true;
        Ok(())
    }

    /// Early mode, early end of speech: `activityEnd`, then hold the answer.
    async fn close_activity(
        &mut self,
        chunk_sent: bool,
        received_at: Instant,
    ) -> Result<bool, Error> {
        let mut sent_now = false;
        if self.activity_open && !chunk_sent {
            self.send_phone_chunk(received_at).await?;
            sent_now = true;
        }
        self.model.send(ACTIVITY_END.to_owned()).await?;
        self.activity_open = false;
        self.gate.start_holding();
        Ok(sent_now)
    }

    async fn play_held_answer(&mut self) -> Result<(), Error> {
        if let Some(held) = self.gate.take_committed()
            && !held.is_empty()
        {
            self.phone.send_audio(&held).await?;
            self.on_agent_audio_sent();
        }
        self.end_if_goodbye_played();
        Ok(())
    }
}

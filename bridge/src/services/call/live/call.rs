//! The state of a live call and the loop that selects over both sockets.

use std::time::Duration;

use tokio::time::{Instant, MissedTickBehavior, interval_at, sleep_until};
use tracing::{debug, info};

use crate::audio::{EndpointDetector, EndpointEvent, EndpointSettings, SampleHistory};
use crate::config::{TurnMode, TurnSettings};
use crate::error::Error;
use crate::gemini::{AudioMessageEncoder, GeminiSession, ServerMessage, kickoff};
use crate::models::{CallId, Outcome, Speaker};
use crate::services::call::audio_convert::{ModelAudioOut, PhoneAudioIn};
use crate::services::call::phone_link::PhoneLink;
use crate::services::call::reply_gate::ReplyGate;
use crate::services::call::turn_timing::TurnTiming;
use crate::services::metrics::Stage;
use crate::services::prewarm::PING_INTERVAL;
use crate::services::recorder::{RecorderEvent, RecorderHandle};

/// Phone audio kept for `activityStart` in early mode, so the start of speech is sent.
const HISTORY_SAMPLES: usize = 8 * 200;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum CallEnd {
    PhoneHungUp,
    OutcomeReported,
    MaxDuration,
    ModelGoAway,
    ModelEnded(String),
}

pub(crate) struct LiveSetup {
    pub(crate) id: CallId,
    pub(crate) turn: TurnSettings,
    pub(crate) max_call: Duration,
    pub(crate) send_kickoff: bool,
    pub(crate) phone_started_at: Instant,
    pub(crate) recorder: RecorderHandle,
}

pub(crate) struct LiveResult {
    pub(crate) end: CallEnd,
    pub(crate) outcome: Option<Outcome>,
    pub(crate) phone: PhoneLink,
    pub(crate) model: GeminiSession,
}

pub(crate) struct LiveCall {
    pub(super) id: CallId,
    pub(super) mode: TurnMode,
    pub(super) early_end: Duration,
    pub(super) max_call: Duration,
    pub(super) send_kickoff: bool,
    pub(super) recorder: RecorderHandle,
    pub(super) phone: PhoneLink,
    pub(super) model: GeminiSession,
    pub(super) phone_in: PhoneAudioIn,
    pub(super) model_out: ModelAudioOut,
    pub(super) encoder: AudioMessageEncoder,
    pub(super) detector: EndpointDetector,
    pub(super) endpoint_events: Vec<EndpointEvent>,
    pub(super) history: SampleHistory,
    pub(super) history_samples: Vec<i16>,
    pub(super) gate: ReplyGate,
    /// Early mode: `activityStart` sent and `activityEnd` not yet.
    pub(super) activity_open: bool,
    pub(super) timing: TurnTiming,
    pub(super) outcome: Option<Outcome>,
    /// Set by `report_outcome`.
    pub(super) goodbye: Option<Goodbye>,
    pub(super) end: Option<CallEnd>,
}

/// After `report_outcome`, the call ends when the model has finished speaking, no
/// agent audio is playing and nothing is held; or at `cap_at` in any case.
pub(super) struct Goodbye {
    pub(super) cap_at: Instant,
    /// After this, the model counts as finished even without `turnComplete`.
    pub(super) quiet_at: Instant,
    /// `turnComplete` arrived after the tool call, or `quiet_at` passed.
    pub(super) model_done: bool,
}
impl LiveCall {
    pub(crate) fn new(setup: LiveSetup, phone: PhoneLink, model: GeminiSession) -> Self {
        let turn = setup.turn;
        // The greeting is asked for in both cases: during the prewarm or by `run`.
        let mut gate = ReplyGate::new();
        gate.expect_answer();
        Self {
            id: setup.id,
            mode: turn.mode,
            early_end: Duration::from_millis(u64::from(turn.early_end_ms)),
            max_call: setup.max_call,
            send_kickoff: setup.send_kickoff,
            recorder: setup.recorder,
            phone,
            model,
            phone_in: PhoneAudioIn::new(),
            model_out: ModelAudioOut::new(),
            encoder: AudioMessageEncoder::new(),
            detector: EndpointDetector::new(EndpointSettings {
                speech_rms: turn.speech_rms,
                early_end_ms: turn.early_end_ms,
                commit_ms: turn.commit_ms,
            }),
            endpoint_events: Vec::with_capacity(8),
            history: SampleHistory::new(HISTORY_SAMPLES),
            history_samples: Vec::with_capacity(HISTORY_SAMPLES),
            gate,
            activity_open: false,
            timing: TurnTiming::new(setup.phone_started_at),
            outcome: None,
            goodbye: None,
            end: None,
        }
    }

    /// Replays what the model sent while the phone rang, then runs until the call ends.
    pub(crate) async fn run(mut self, held: Vec<ServerMessage>) -> LiveResult {
        if self.send_kickoff {
            let result = self.model.send(kickoff()).await;
            self.end_on_error(result);
        }
        for message in held {
            if self.end.is_some() {
                break;
            }
            let result = self.on_model_message(message).await;
            self.end_on_error(result);
        }
        self.select_until_end().await;
        LiveResult {
            end: self.end.unwrap_or(CallEnd::PhoneHungUp),
            outcome: self.outcome,
            phone: self.phone,
            model: self.model,
        }
    }

    async fn select_until_end(&mut self) {
        let max_deadline = Instant::now() + self.max_call;
        let mut ping = interval_at(Instant::now() + PING_INTERVAL, PING_INTERVAL);
        ping.set_missed_tick_behavior(MissedTickBehavior::Delay);
        while self.end.is_none() {
            let (cap_at, quiet_at, model_done) = self
                .goodbye
                .as_ref()
                .map_or((max_deadline, max_deadline, true), |goodbye| {
                    (goodbye.cap_at, goodbye.quiet_at, goodbye.model_done)
                });
            let result = tokio::select! {
                event = self.phone.receive() => self.on_phone_event(event).await,
                message = self.model.next_message() => self.on_model_message_or_close(message).await,
                _ = ping.tick() => self.on_ping_tick().await,
                () = sleep_until(max_deadline) => {
                    self.end = Some(CallEnd::MaxDuration);
                    Ok(())
                }
                () = sleep_until(cap_at), if self.goodbye.is_some() => {
                    debug!(call = %self.id, "goodbye still playing after the cap; hanging up");
                    self.end = Some(CallEnd::OutcomeReported);
                    Ok(())
                }
                () = sleep_until(quiet_at), if !model_done => {
                    self.on_model_done_after_outcome();
                    Ok(())
                }
            };
            self.end_on_error(result);
        }
    }

    fn end_on_error(&mut self, result: Result<(), Error>) {
        let Err(error) = result else {
            return;
        };
        if self.end.is_some() {
            return;
        }
        info!(call = %self.id, "call ends: {error}");
        self.end = Some(match error {
            Error::Phone(_) => CallEnd::PhoneHungUp,
            other => CallEnd::ModelEnded(other.to_string()),
        });
    }

    /// After `report_outcome`: end once the model has finished, every mark is echoed
    /// and nothing is held.
    pub(super) fn end_if_goodbye_played(&mut self) {
        if self
            .goodbye
            .as_ref()
            .is_some_and(|goodbye| goodbye.model_done)
            && !self.phone.audio_playing()
            && !self.gate.has_held_audio()
        {
            self.end = Some(CallEnd::OutcomeReported);
        }
    }

    pub(super) fn on_model_done_after_outcome(&mut self) {
        if let Some(goodbye) = &mut self.goodbye {
            goodbye.model_done = true;
        }
        self.end_if_goodbye_played();
    }

    pub(super) fn on_agent_audio_sent(&mut self) {
        for (stage, duration) in self
            .timing
            .on_agent_audio_sent(Instant::now())
            .into_iter()
            .flatten()
        {
            self.record_latency(stage, duration);
        }
    }

    pub(super) fn record_latency(&self, stage: Stage, duration: Duration) {
        self.recorder
            .report(RecorderEvent::Latency { stage, duration });
    }

    pub(super) fn report_transcript(&self, who: Speaker, text: String) {
        self.recorder.report(RecorderEvent::Transcript {
            id: self.id,
            who,
            text,
        });
    }
}

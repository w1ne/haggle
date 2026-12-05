//! Greeting delay and answer gap of one call.

use std::time::Duration;

use tokio::time::Instant;

use crate::services::metrics::Stage;

pub(crate) struct TurnTiming {
    phone_started_at: Instant,
    greeting_measured: bool,
    /// The callee's last speech sample of a turn that has no answer yet.
    awaiting_answer_since: Option<Instant>,
}

impl TurnTiming {
    pub(crate) fn new(phone_started_at: Instant) -> Self {
        Self {
            phone_started_at,
            greeting_measured: false,
            awaiting_answer_since: None,
        }
    }

    pub(crate) fn on_speech_start(&mut self) {
        self.awaiting_answer_since = None;
    }

    pub(crate) fn on_speech_end(&mut self, last_speech_at: Instant) {
        self.awaiting_answer_since = Some(last_speech_at);
    }

    /// The measurements that end now that agent audio was sent to the phone.
    pub(crate) fn on_agent_audio_sent(&mut self, now: Instant) -> [Option<(Stage, Duration)>; 2] {
        let greeting = (!self.greeting_measured).then(|| {
            self.greeting_measured = true;
            (Stage::Greeting, now.duration_since(self.phone_started_at))
        });
        let answer = self
            .awaiting_answer_since
            .take()
            .map(|since| (Stage::AnswerGap, now.duration_since(since)));
        [greeting, answer]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn greeting_is_measured_once_and_gap_once_per_turn() {
        let start = Instant::now();
        let mut timing = TurnTiming::new(start);
        let first = timing.on_agent_audio_sent(start + Duration::from_millis(40));
        assert_eq!(
            first,
            [Some((Stage::Greeting, Duration::from_millis(40))), None]
        );

        timing.on_speech_end(start + Duration::from_millis(1_000));
        let second = timing.on_agent_audio_sent(start + Duration::from_millis(1_300));
        assert_eq!(
            second,
            [None, Some((Stage::AnswerGap, Duration::from_millis(300)))]
        );
        assert_eq!(
            timing.on_agent_audio_sent(start + Duration::from_millis(1_400)),
            [None, None]
        );
    }

    #[test]
    fn resumed_speech_cancels_the_pending_gap() {
        let start = Instant::now();
        let mut timing = TurnTiming::new(start);
        timing.on_agent_audio_sent(start);
        timing.on_speech_end(start);
        timing.on_speech_start();
        assert_eq!(
            timing.on_agent_audio_sent(start + Duration::from_millis(5)),
            [None, None]
        );
    }
}

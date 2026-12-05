//! Decides whether model audio goes to the phone now, is held, or is dropped.
//! Only `early` turn mode holds or drops; in `server` mode the gate stays open.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Admission {
    Play,
    Hold,
    Drop,
}

/// The model's current answer, outside `Discarding`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Answer {
    /// None asked for, or the last one ended.
    None,
    /// Asked for (`activityEnd` or the kickoff) and no audio chunk yet.
    Owed,
    /// At least one audio chunk arrived and the model turn has not ended.
    Started,
}

/// What the gate does when the cancelled answer that has started ends.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AfterDiscard {
    /// No early end since the cancel: open.
    Open,
    /// An early end happened and the commit point has not passed: hold the next answer.
    Hold,
    /// The commit point passed: the next answer plays at once.
    Play,
    /// The callee spoke again after an early end: the answer owed to that speech is
    /// cancelled too, before it started.
    DiscardOwed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum GateState {
    Open,
    /// The bridge sent `activityEnd`; the answer waits for the commit point.
    Holding,
    /// The current answer was cancelled; its audio is dropped.
    ///
    /// Assumption, not verified against the live service: a model turn that sent
    /// audio always ends with `interrupted`, `generationComplete` or `turnComplete`.
    /// So an answer that has `started` is dropped until that end, even across the next
    /// early end of speech. An answer that has not started may never come, so it is
    /// dropped only until a turn end or the next early end.
    Discarding {
        started: bool,
        after: AfterDiscard,
    },
}

pub(crate) struct ReplyGate {
    state: GateState,
    answer: Answer,
    held: Vec<u8>,
}

impl ReplyGate {
    pub(crate) fn new() -> Self {
        Self {
            state: GateState::Open,
            answer: Answer::None,
            held: Vec::with_capacity(64 * 1_024),
        }
    }

    /// The model was asked to speak first (the kickoff greeting).
    pub(crate) fn expect_answer(&mut self) {
        if self.state == GateState::Open {
            self.answer = Answer::Owed;
        }
    }

    /// Call once for each audio chunk from the model.
    pub(crate) fn admit(&mut self) -> Admission {
        match &mut self.state {
            GateState::Open => {
                self.answer = Answer::Started;
                Admission::Play
            }
            GateState::Holding => {
                self.answer = Answer::Started;
                Admission::Hold
            }
            GateState::Discarding { started, .. } => {
                *started = true;
                Admission::Drop
            }
        }
    }

    pub(crate) fn hold(&mut self, mulaw: &[u8]) {
        self.held.extend_from_slice(mulaw);
    }

    /// The bridge sent `activityEnd`: the answer to that speech is held.
    pub(crate) fn start_holding(&mut self) {
        if let GateState::Discarding {
            started: true,
            after,
        } = &mut self.state
        {
            *after = AfterDiscard::Hold;
            return;
        }
        self.held.clear();
        self.state = GateState::Holding;
        self.answer = Answer::Owed;
    }

    /// The callee stayed silent until the commit point: the held audio may play.
    pub(crate) fn take_committed(&mut self) -> Option<Vec<u8>> {
        match &mut self.state {
            GateState::Holding => {
                self.state = GateState::Open;
                Some(std::mem::take(&mut self.held))
            }
            GateState::Discarding {
                started: true,
                after,
            } if *after == AfterDiscard::Hold => {
                *after = AfterDiscard::Play;
                None
            }
            _ => None,
        }
    }

    /// The callee spoke again while the answer to their last speech was held or still
    /// owed. Cancels that answer and returns true: a false start.
    pub(crate) fn cancel_for_false_start(&mut self) -> bool {
        match &mut self.state {
            GateState::Holding => {
                self.discard(self.answer == Answer::Started);
                true
            }
            GateState::Open if self.answer == Answer::Owed => {
                self.discard(false);
                true
            }
            GateState::Discarding {
                started: true,
                after,
            } if matches!(*after, AfterDiscard::Hold | AfterDiscard::Play) => {
                *after = AfterDiscard::DiscardOwed;
                true
            }
            _ => false,
        }
    }

    /// The callee spoke over the agent: drop the rest of an answer that is arriving.
    /// Returns true when there was one.
    pub(crate) fn discard_started_answer(&mut self) -> bool {
        if self.state == GateState::Open && self.answer == Answer::Started {
            self.discard(true);
            return true;
        }
        false
    }

    /// The model sent `interrupted`.
    pub(crate) fn on_interrupted(&mut self) {
        self.held.clear();
        self.on_model_turn_ended();
    }

    /// The model sent `interrupted`, `generationComplete` or `turnComplete`.
    pub(crate) fn on_model_turn_ended(&mut self) {
        let GateState::Discarding { started, after } = self.state else {
            self.answer = Answer::None;
            return;
        };
        let (state, answer) = match (started, after) {
            (false, _) | (true, AfterDiscard::Open) => (GateState::Open, Answer::None),
            (true, AfterDiscard::Hold) => (GateState::Holding, Answer::Owed),
            (true, AfterDiscard::Play) => (GateState::Open, Answer::Owed),
            (true, AfterDiscard::DiscardOwed) => (
                GateState::Discarding {
                    started: false,
                    after: AfterDiscard::Open,
                },
                Answer::None,
            ),
        };
        self.held.clear();
        self.state = state;
        self.answer = answer;
    }

    pub(crate) fn has_held_audio(&self) -> bool {
        !self.held.is_empty()
    }

    fn discard(&mut self, started: bool) {
        self.held.clear();
        self.state = GateState::Discarding {
            started,
            after: AfterDiscard::Open,
        };
        self.answer = Answer::None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A gate that played part of an answer, which the callee then talked over.
    fn discarding_a_started_answer() -> ReplyGate {
        let mut gate = ReplyGate::new();
        assert_eq!(gate.admit(), Admission::Play);
        assert!(gate.discard_started_answer());
        gate
    }

    #[test]
    fn audio_passes_until_the_callee_stops() {
        let mut gate = ReplyGate::new();
        assert_eq!(gate.admit(), Admission::Play);
    }

    #[test]
    fn held_audio_is_released_at_the_commit_point() {
        let mut gate = ReplyGate::new();
        gate.start_holding();
        assert_eq!(gate.admit(), Admission::Hold);
        gate.hold(&[1, 2]);
        gate.hold(&[3]);
        assert_eq!(gate.take_committed(), Some(vec![1, 2, 3]));
        assert_eq!(gate.admit(), Admission::Play);
        assert_eq!(gate.take_committed(), None);
    }

    #[test]
    fn a_false_start_drops_the_held_audio_and_the_rest_of_that_answer() {
        let mut gate = ReplyGate::new();
        gate.start_holding();
        assert_eq!(gate.admit(), Admission::Hold);
        gate.hold(&[1, 2]);
        assert!(gate.cancel_for_false_start());
        assert!(!gate.has_held_audio());
        assert_eq!(gate.admit(), Admission::Drop);
        assert_eq!(gate.take_committed(), None);
        // The answer had started, so it is dropped across the next early end.
        gate.start_holding();
        assert_eq!(gate.admit(), Admission::Drop);
        gate.on_model_turn_ended();
        assert_eq!(gate.admit(), Admission::Hold);
    }

    #[test]
    fn speech_without_an_owed_answer_is_not_a_false_start() {
        let mut gate = ReplyGate::new();
        assert!(!gate.cancel_for_false_start());
        assert_eq!(gate.admit(), Admission::Play);
        gate.on_model_turn_ended();
        assert!(!gate.cancel_for_false_start());
    }

    #[test]
    fn interrupted_drops_held_audio_but_keeps_holding() {
        let mut gate = ReplyGate::new();
        gate.start_holding();
        gate.hold(&[9]);
        gate.on_interrupted();
        assert!(!gate.has_held_audio());
        assert_eq!(gate.admit(), Admission::Hold);
    }

    #[test]
    fn barge_in_discards_until_the_turn_ends() {
        let mut gate = discarding_a_started_answer();
        assert_eq!(gate.admit(), Admission::Drop);
        gate.on_interrupted();
        assert_eq!(gate.admit(), Admission::Play);
    }

    #[test]
    fn a_started_answer_is_dropped_across_the_next_early_end_then_the_new_one_is_held() {
        let mut gate = discarding_a_started_answer();
        gate.start_holding();
        assert_eq!(
            gate.admit(),
            Admission::Drop,
            "old answer after the early end"
        );
        gate.on_model_turn_ended();
        assert_eq!(gate.admit(), Admission::Hold, "new answer");
        gate.hold(&[7]);
        assert_eq!(gate.take_committed(), Some(vec![7]));
    }

    #[test]
    fn when_the_commit_point_passes_during_the_discard_the_next_answer_plays_at_once() {
        let mut gate = discarding_a_started_answer();
        gate.start_holding();
        assert_eq!(gate.take_committed(), None);
        assert_eq!(gate.admit(), Admission::Drop);
        gate.on_model_turn_ended();
        assert_eq!(gate.admit(), Admission::Play);
    }

    #[test]
    fn speech_after_the_early_end_during_a_discard_also_cancels_the_owed_answer() {
        let mut gate = discarding_a_started_answer();
        gate.start_holding();
        assert!(gate.cancel_for_false_start());
        gate.on_model_turn_ended();
        // The owed answer has not started: it is dropped until its end or the next
        // early end.
        assert!(!gate.cancel_for_false_start());
        gate.start_holding();
        assert_eq!(gate.admit(), Admission::Hold);
    }

    #[test]
    fn an_answer_that_has_not_started_is_dropped_only_until_the_next_early_end() {
        let mut gate = ReplyGate::new();
        gate.start_holding();
        assert!(gate.cancel_for_false_start());
        gate.start_holding();
        assert_eq!(gate.admit(), Admission::Hold);
    }

    #[test]
    fn a_chunk_while_discarding_makes_the_cancelled_answer_started() {
        let mut gate = ReplyGate::new();
        gate.start_holding();
        assert!(gate.cancel_for_false_start());
        assert_eq!(gate.admit(), Admission::Drop);
        gate.start_holding();
        assert_eq!(
            gate.admit(),
            Admission::Drop,
            "it started, so its end will come"
        );
        gate.on_model_turn_ended();
        assert_eq!(gate.admit(), Admission::Hold);
    }

    #[test]
    fn speech_after_an_empty_commit_cancels_the_owed_answer() {
        let mut gate = ReplyGate::new();
        gate.start_holding();
        assert_eq!(gate.take_committed(), Some(Vec::new()));
        assert!(gate.cancel_for_false_start(), "the answer was still owed");
        assert_eq!(gate.admit(), Admission::Drop);
    }

    #[test]
    fn speech_before_the_first_chunk_of_the_greeting_cancels_it() {
        let mut gate = ReplyGate::new();
        gate.expect_answer();
        assert!(gate.cancel_for_false_start());
        assert_eq!(gate.admit(), Admission::Drop);

        let mut greeted = ReplyGate::new();
        greeted.expect_answer();
        assert_eq!(greeted.admit(), Admission::Play);
        assert!(
            !greeted.cancel_for_false_start(),
            "the greeting has started"
        );
    }
}

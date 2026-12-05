use serde::Serialize;

use super::outcome::Outcome;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum CallStatus {
    Dialing,
    /// Inbound call before the stream attached.
    Ringing,
    Talking,
    Ended,
    Failed,
    NoAnswer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Speaker {
    Agent,
    Them,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct TranscriptLine {
    pub(crate) who: Speaker,
    pub(crate) text: String,
}

/// Everything known about one call. Only the recorder task writes it.
#[derive(Debug, Clone)]
pub(crate) struct CallRecord {
    pub(crate) status: CallStatus,
    pub(crate) transcript: Vec<TranscriptLine>,
    pub(crate) outcome: Option<Outcome>,
}

/// The `GET /calls/{id}` answer.
#[derive(Debug, Clone, Serialize)]
pub(crate) struct CallView {
    pub(crate) status: CallStatus,
    pub(crate) transcript: Vec<TranscriptLine>,
    pub(crate) outcome: Option<Outcome>,
}

impl CallRecord {
    pub(crate) fn new(status: CallStatus) -> Self {
        Self {
            status,
            transcript: Vec::new(),
            outcome: None,
        }
    }

    /// Consecutive pieces from the same speaker join into one line.
    pub(crate) fn append_transcript(&mut self, who: Speaker, text: &str) {
        match self.transcript.last_mut() {
            Some(line) if line.who == who => line.text.push_str(text),
            _ => self.transcript.push(TranscriptLine {
                who,
                text: text.to_owned(),
            }),
        }
    }

    /// A final status is not overwritten by a late event.
    pub(crate) fn set_status(&mut self, status: CallStatus) {
        if !self.is_finished() {
            self.status = status;
        }
    }

    /// True when the status is final.
    pub(crate) fn is_finished(&self) -> bool {
        matches!(
            self.status,
            CallStatus::Ended | CallStatus::Failed | CallStatus::NoAnswer
        )
    }

    pub(crate) fn view(&self) -> CallView {
        CallView {
            status: self.status,
            transcript: self.transcript.clone(),
            outcome: self.outcome.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record() -> CallRecord {
        CallRecord::new(CallStatus::Ringing)
    }

    #[test]
    fn pieces_from_one_speaker_join_into_one_line() {
        let mut call = record();
        call.append_transcript(Speaker::Agent, "Hello, ");
        call.append_transcript(Speaker::Agent, "this is Haggle.");
        call.append_transcript(Speaker::Them, "Hi.");
        call.append_transcript(Speaker::Agent, "Bye.");
        let lines: Vec<(Speaker, &str)> = call
            .transcript
            .iter()
            .map(|line| (line.who, line.text.as_str()))
            .collect();
        assert_eq!(
            lines,
            vec![
                (Speaker::Agent, "Hello, this is Haggle."),
                (Speaker::Them, "Hi."),
                (Speaker::Agent, "Bye."),
            ]
        );
    }

    #[test]
    fn final_status_stays() {
        let mut call = record();
        call.set_status(CallStatus::NoAnswer);
        call.set_status(CallStatus::Talking);
        assert_eq!(call.status, CallStatus::NoAnswer);
    }

    #[test]
    fn status_serializes_in_snake_case() {
        let text = serde_json::to_string(&CallStatus::NoAnswer).unwrap();
        assert_eq!(text, "\"no_answer\"");
    }
}

//! Client messages after `setup`.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde_json::json;

use crate::audio::samples_to_le_bytes;

pub(crate) const ACTIVITY_START: &str = r#"{"realtimeInput":{"activityStart":{}}}"#;
pub(crate) const ACTIVITY_END: &str = r#"{"realtimeInput":{"activityEnd":{}}}"#;

const KICKOFF_TEXT: &str = "The call has just been answered. Start speaking now.";
const AUDIO_PREFIX: &str = r#"{"realtimeInput":{"audio":{"data":""#;
const AUDIO_SUFFIX: &str = r#"","mimeType":"audio/pcm;rate=8000"}}}"#;

/// The user turn that makes the model speak first.
pub(crate) fn kickoff() -> String {
    json!({"clientContent": {
        "turns": [{"role": "user", "parts": [{"text": KICKOFF_TEXT}]}],
        "turnComplete": true
    }})
    .to_string()
}

pub(crate) fn tool_response(id: Option<&str>, name: &str) -> String {
    json!({"toolResponse": {"functionResponses": [
        {"id": id, "name": name, "response": {"result": "ok"}}
    ]}})
    .to_string()
}

/// Builds `realtimeInput.audio` messages for 8 kHz PCM. Keeps its byte buffer between calls.
pub(crate) struct AudioMessageEncoder {
    pcm_bytes: Vec<u8>,
}

impl AudioMessageEncoder {
    pub(crate) fn new() -> Self {
        Self {
            pcm_bytes: Vec::with_capacity(4_096),
        }
    }

    pub(crate) fn encode(&mut self, samples: &[i16]) -> String {
        self.pcm_bytes.clear();
        samples_to_le_bytes(samples, &mut self.pcm_bytes);
        let mut message = String::with_capacity(
            AUDIO_PREFIX.len() + AUDIO_SUFFIX.len() + self.pcm_bytes.len().div_ceil(3) * 4,
        );
        message.push_str(AUDIO_PREFIX);
        STANDARD.encode_string(&self.pcm_bytes, &mut message);
        message.push_str(AUDIO_SUFFIX);
        message
    }
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;

    #[test]
    fn audio_message_is_valid_json_with_8_khz_pcm() {
        let message = AudioMessageEncoder::new().encode(&[1, -2]);
        let value: Value = serde_json::from_str(&message).unwrap();
        let audio = &value["realtimeInput"]["audio"];
        assert_eq!(audio["mimeType"], "audio/pcm;rate=8000");
        let bytes = STANDARD.decode(audio["data"].as_str().unwrap()).unwrap();
        assert_eq!(bytes, vec![1, 0, 0xfe, 0xff]);
    }

    #[test]
    fn kickoff_is_a_complete_user_turn() {
        let value: Value = serde_json::from_str(&kickoff()).unwrap();
        assert_eq!(value["clientContent"]["turnComplete"], true);
        assert_eq!(
            value["clientContent"]["turns"][0]["parts"][0]["text"],
            KICKOFF_TEXT
        );
    }

    #[test]
    fn activity_messages_are_valid_json() {
        for text in [ACTIVITY_START, ACTIVITY_END] {
            let _: Value = serde_json::from_str(text).unwrap();
        }
    }
}

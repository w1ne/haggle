//! Server messages. Unknown fields are ignored, every known field is optional.

use serde::Deserialize;
use serde::de::IgnoredAny;
use serde_json::Value;

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ServerMessage {
    pub(crate) setup_complete: Option<IgnoredAny>,
    pub(crate) server_content: Option<ServerContent>,
    pub(crate) tool_call: Option<ToolCall>,
    pub(crate) tool_call_cancellation: Option<ToolCallCancellation>,
    pub(crate) go_away: Option<GoAway>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct ServerContent {
    pub(crate) model_turn: Option<ModelTurn>,
    pub(crate) interrupted: bool,
    pub(crate) generation_complete: bool,
    pub(crate) turn_complete: bool,
    pub(crate) input_transcription: Option<Transcription>,
    pub(crate) output_transcription: Option<Transcription>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(crate) struct ModelTurn {
    pub(crate) parts: Vec<Part>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct Part {
    pub(crate) inline_data: Option<InlineData>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct InlineData {
    pub(crate) mime_type: String,
    /// Base64.
    pub(crate) data: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(crate) struct Transcription {
    pub(crate) text: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct ToolCall {
    pub(crate) function_calls: Vec<FunctionCall>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(crate) struct FunctionCall {
    pub(crate) id: Option<String>,
    pub(crate) name: String,
    pub(crate) args: Value,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(crate) struct ToolCallCancellation {
    pub(crate) ids: Vec<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct GoAway {
    pub(crate) time_left: Option<String>,
}

impl InlineData {
    /// Gemini sends 24 kHz PCM; a part with another type is not audio for the phone.
    pub(crate) fn is_pcm_audio(&self) -> bool {
        self.mime_type.is_empty() || self.mime_type.starts_with("audio/pcm")
    }
}

impl ServerMessage {
    pub(crate) fn parse(bytes: &[u8]) -> Result<Self, serde_json::Error> {
        serde_json::from_slice(bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(text: &str) -> ServerMessage {
        ServerMessage::parse(text.as_bytes()).unwrap()
    }

    #[test]
    fn setup_complete() {
        assert!(parse(r#"{"setupComplete":{}}"#).setup_complete.is_some());
        assert!(parse(r#"{"serverContent":{}}"#).setup_complete.is_none());
    }

    #[test]
    fn server_content_with_audio_transcript_and_turn_complete_in_one_message() {
        let message = parse(
            r#"{"serverContent":{
                "modelTurn":{"parts":[{"inlineData":{"mimeType":"audio/pcm;rate=24000","data":"AAA="}},{"text":"x"}]},
                "outputTranscription":{"text":"Hello"},
                "inputTranscription":{"text":"Hi"},
                "generationComplete":true,
                "turnComplete":true,
                "interactionStatus":"whatever"},
              "usageMetadata":{"totalTokenCount":5}}"#,
        );
        let content = message.server_content.unwrap();
        let parts = content.model_turn.unwrap().parts;
        let audio = parts[0].inline_data.as_ref().unwrap();
        assert!(audio.is_pcm_audio());
        assert_eq!(audio.data, "AAA=");
        assert!(parts[1].inline_data.is_none());
        assert_eq!(content.output_transcription.unwrap().text.unwrap(), "Hello");
        assert_eq!(content.input_transcription.unwrap().text.unwrap(), "Hi");
        assert!(content.generation_complete && content.turn_complete && !content.interrupted);
    }

    #[test]
    fn interrupted() {
        let message = parse(r#"{"serverContent":{"interrupted":true}}"#);
        assert!(message.server_content.unwrap().interrupted);
    }

    #[test]
    fn tool_call() {
        let message = parse(
            r#"{"toolCall":{"functionCalls":[{"id":"c1","name":"report_outcome","args":{"reached_person":true,"summary":"Done."}}]}}"#,
        );
        let call = &message.tool_call.unwrap().function_calls[0];
        assert_eq!(call.id.as_deref(), Some("c1"));
        assert_eq!(call.name, "report_outcome");
        assert_eq!(call.args["summary"], "Done.");
    }

    #[test]
    fn tool_call_cancellation_go_away_and_session_resumption() {
        let cancellation = parse(r#"{"toolCallCancellation":{"ids":["c1"]}}"#);
        assert_eq!(cancellation.tool_call_cancellation.unwrap().ids, vec!["c1"]);
        let go_away = parse(r#"{"goAway":{"timeLeft":"10s"}}"#);
        assert_eq!(go_away.go_away.unwrap().time_left.as_deref(), Some("10s"));
        let resumption = parse(r#"{"sessionResumptionUpdate":{"newHandle":"h","resumable":true}}"#);
        assert!(resumption.server_content.is_none() && resumption.go_away.is_none());
    }

    #[test]
    fn invalid_json_is_an_error() {
        assert!(ServerMessage::parse(b"not json").is_err());
    }
}

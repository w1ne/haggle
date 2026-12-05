//! Media Streams WebSocket messages.

use std::collections::HashMap;

use serde::Deserialize;

/// A message from Twilio.
#[derive(Debug, Deserialize)]
#[serde(tag = "event", rename_all = "lowercase")]
pub(crate) enum StreamEvent {
    Connected,
    Start {
        #[serde(rename = "streamSid", default)]
        stream_sid: Option<String>,
        start: StartPayload,
    },
    Media {
        media: MediaPayload,
    },
    /// Twilio echoes a mark when the audio before it has played.
    Mark,
    Stop,
    Dtmf,
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct StartPayload {
    pub(crate) stream_sid: Option<String>,
    pub(crate) call_sid: Option<String>,
    pub(crate) custom_parameters: HashMap<String, String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub(crate) struct MediaPayload {
    pub(crate) track: Option<String>,
    /// Base64 mu-law, 8 kHz mono.
    pub(crate) payload: String,
}

impl StreamEvent {
    pub(crate) fn parse(bytes: &[u8]) -> Result<Self, serde_json::Error> {
        serde_json::from_slice(bytes)
    }
}

impl MediaPayload {
    /// `<Connect><Stream>` carries only the caller's audio. A message without a track
    /// is treated as inbound.
    pub(crate) fn is_inbound(&self) -> bool {
        self.track.as_deref().is_none_or(|track| track == "inbound")
    }
}

/// Builds the messages the bridge sends to Twilio for one stream.
pub(crate) struct StreamMessages {
    /// The stream sid as a JSON string literal, quotes included.
    stream_sid_json: String,
}

impl StreamMessages {
    pub(crate) fn new(stream_sid: &str) -> Self {
        Self {
            stream_sid_json: serde_json::Value::from(stream_sid).to_string(),
        }
    }

    pub(crate) fn media(&self, payload_base64: &str) -> String {
        format!(
            r#"{{"event":"media","streamSid":{},"media":{{"payload":"{payload_base64}"}}}}"#,
            self.stream_sid_json
        )
    }

    pub(crate) fn mark(&self, name: &str) -> String {
        format!(
            r#"{{"event":"mark","streamSid":{},"mark":{{"name":"{name}"}}}}"#,
            self.stream_sid_json
        )
    }

    pub(crate) fn clear(&self) -> String {
        format!(
            r#"{{"event":"clear","streamSid":{}}}"#,
            self.stream_sid_json
        )
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    #[test]
    fn parses_start_with_custom_parameters() {
        let event = StreamEvent::parse(
            br#"{"event":"start","sequenceNumber":"1","streamSid":"MZ1",
                "start":{"streamSid":"MZ1","callSid":"CA1","tracks":["inbound"],
                "customParameters":{"id":"abc"},"mediaFormat":{"encoding":"audio/x-mulaw"}}}"#,
        )
        .unwrap();
        let StreamEvent::Start { start, .. } = event else {
            panic!("not a start event");
        };
        assert_eq!(start.stream_sid.as_deref(), Some("MZ1"));
        assert_eq!(start.call_sid.as_deref(), Some("CA1"));
        assert_eq!(start.custom_parameters["id"], "abc");
    }

    #[test]
    fn parses_media_mark_stop_and_unknown_events() {
        let media = StreamEvent::parse(
            br#"{"event":"media","media":{"track":"inbound","chunk":"2","timestamp":"5","payload":"//8="}}"#,
        )
        .unwrap();
        assert!(
            matches!(media, StreamEvent::Media { ref media } if media.is_inbound() && media.payload == "//8=")
        );
        let mark =
            StreamEvent::parse(br#"{"event":"mark","streamSid":"MZ1","mark":{"name":"m1"}}"#);
        assert!(matches!(mark.unwrap(), StreamEvent::Mark));
        let stop = StreamEvent::parse(
            br#"{"event":"stop","streamSid":"MZ1","stop":{"accountSid":"AC1"}}"#,
        );
        assert!(matches!(stop.unwrap(), StreamEvent::Stop));
        let connected =
            StreamEvent::parse(br#"{"event":"connected","protocol":"Call","version":"1.0.0"}"#);
        assert!(matches!(connected.unwrap(), StreamEvent::Connected));
        assert!(matches!(
            StreamEvent::parse(br#"{"event":"somethingNew","x":1}"#).unwrap(),
            StreamEvent::Unknown
        ));
    }

    #[test]
    fn outbound_track_is_not_inbound() {
        let payload = MediaPayload {
            track: Some("outbound".to_owned()),
            payload: String::new(),
        };
        assert!(!payload.is_inbound());
    }

    #[test]
    fn outgoing_messages_are_valid_json() {
        let messages = StreamMessages::new("MZ\"1");
        let media: Value = serde_json::from_str(&messages.media("AAA=")).unwrap();
        assert_eq!(
            media,
            json!({"event":"media","streamSid":"MZ\"1","media":{"payload":"AAA="}})
        );
        let mark: Value = serde_json::from_str(&messages.mark("m7")).unwrap();
        assert_eq!(mark["mark"]["name"], "m7");
        let clear: Value = serde_json::from_str(&messages.clear()).unwrap();
        assert_eq!(clear, json!({"event":"clear","streamSid":"MZ\"1"}));
    }
}

//! The first client message of a Live session.

use serde::Serialize;
use serde_json::Value;

pub(crate) struct SetupSettings<'a> {
    /// Model id without the `models/` prefix.
    pub(crate) model: &'a str,
    pub(crate) system_instruction: &'a str,
    pub(crate) language_code: Option<&'a str>,
    pub(crate) voice: Option<&'a str>,
    pub(crate) activity_detection: ActivityDetection,
    /// One function declaration.
    pub(crate) tool: &'a Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ActivityDetection {
    /// Gemini detects the end of speech after this much silence.
    Automatic { silence_ms: u32 },
    /// The bridge sends `activityStart` and `activityEnd` itself.
    Manual,
}

pub(crate) fn setup_message(settings: &SetupSettings<'_>) -> String {
    let envelope = Envelope {
        setup: Setup {
            model: format!("models/{}", settings.model),
            generation_config: GenerationConfig {
                response_modalities: ["AUDIO"],
                speech_config: speech_config(settings),
                thinking_config: ThinkingConfig {
                    thinking_level: "MINIMAL",
                },
            },
            system_instruction: Content {
                parts: [TextPart {
                    text: settings.system_instruction,
                }],
            },
            tools: [Tool {
                function_declarations: [settings.tool],
            }],
            realtime_input_config: RealtimeInputConfig {
                automatic_activity_detection: activity_detection(settings.activity_detection),
            },
            input_audio_transcription: Empty {},
            output_audio_transcription: Empty {},
        },
    };
    // Serializing these types cannot fail: every key is a string and no map is used.
    serde_json::to_string(&envelope).unwrap_or_default()
}

fn speech_config<'a>(settings: &SetupSettings<'a>) -> Option<SpeechConfig<'a>> {
    let voice_config = settings.voice.map(|voice_name| VoiceConfig {
        prebuilt_voice_config: PrebuiltVoiceConfig { voice_name },
    });
    if settings.language_code.is_none() && voice_config.is_none() {
        return None;
    }
    Some(SpeechConfig {
        language_code: settings.language_code,
        voice_config,
    })
}

fn activity_detection(detection: ActivityDetection) -> AutomaticActivityDetection {
    match detection {
        ActivityDetection::Automatic { silence_ms } => AutomaticActivityDetection {
            disabled: None,
            silence_duration_ms: Some(silence_ms),
        },
        ActivityDetection::Manual => AutomaticActivityDetection {
            disabled: Some(true),
            silence_duration_ms: None,
        },
    }
}

#[derive(Serialize)]
struct Envelope<'a> {
    setup: Setup<'a>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Setup<'a> {
    model: String,
    generation_config: GenerationConfig<'a>,
    system_instruction: Content<'a>,
    tools: [Tool<'a>; 1],
    realtime_input_config: RealtimeInputConfig,
    input_audio_transcription: Empty,
    output_audio_transcription: Empty,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GenerationConfig<'a> {
    response_modalities: [&'static str; 1],
    #[serde(skip_serializing_if = "Option::is_none")]
    speech_config: Option<SpeechConfig<'a>>,
    thinking_config: ThinkingConfig,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SpeechConfig<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    language_code: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    voice_config: Option<VoiceConfig<'a>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct VoiceConfig<'a> {
    prebuilt_voice_config: PrebuiltVoiceConfig<'a>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PrebuiltVoiceConfig<'a> {
    voice_name: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ThinkingConfig {
    thinking_level: &'static str,
}

#[derive(Serialize)]
struct Content<'a> {
    parts: [TextPart<'a>; 1],
}

#[derive(Serialize)]
struct TextPart<'a> {
    text: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Tool<'a> {
    function_declarations: [&'a Value; 1],
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RealtimeInputConfig {
    automatic_activity_detection: AutomaticActivityDetection,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AutomaticActivityDetection {
    #[serde(skip_serializing_if = "Option::is_none")]
    disabled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    silence_duration_ms: Option<u32>,
}

#[derive(Serialize)]
struct Empty {}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn parsed(settings: &SetupSettings<'_>) -> Value {
        serde_json::from_str(&setup_message(settings)).unwrap()
    }

    #[test]
    fn outbound_server_mode_setup_matches_the_wire_format() {
        let tool = json!({"name": "report_outcome"});
        let settings = SetupSettings {
            model: "gemini-4-live",
            system_instruction: "Be brief.",
            language_code: Some("hu-HU"),
            voice: Some("Kore"),
            activity_detection: ActivityDetection::Automatic { silence_ms: 350 },
            tool: &tool,
        };
        let expected = json!({"setup": {
            "model": "models/gemini-4-live",
            "generationConfig": {
                "responseModalities": ["AUDIO"],
                "speechConfig": {
                    "languageCode": "hu-HU",
                    "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": "Kore"}}
                },
                "thinkingConfig": {"thinkingLevel": "MINIMAL"}
            },
            "systemInstruction": {"parts": [{"text": "Be brief."}]},
            "tools": [{"functionDeclarations": [{"name": "report_outcome"}]}],
            "realtimeInputConfig": {"automaticActivityDetection": {"silenceDurationMs": 350}},
            "inputAudioTranscription": {},
            "outputAudioTranscription": {}
        }});
        assert_eq!(parsed(&settings), expected);
    }

    #[test]
    fn inbound_early_mode_setup_has_no_speech_config_and_manual_activity() {
        let tool = json!({"name": "report_outcome"});
        let settings = SetupSettings {
            model: "m",
            system_instruction: "x",
            language_code: None,
            voice: None,
            activity_detection: ActivityDetection::Manual,
            tool: &tool,
        };
        let value = parsed(&settings);
        let setup = &value["setup"];
        assert!(setup["generationConfig"].get("speechConfig").is_none());
        assert_eq!(
            setup["realtimeInputConfig"],
            json!({"automaticActivityDetection": {"disabled": true}})
        );
    }
}

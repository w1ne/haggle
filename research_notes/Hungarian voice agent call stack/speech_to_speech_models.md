# Speech-to-speech (native audio) realtime models for a Hungarian outbound phone call (state as of 2026-12-04)

Method note: pages were read on 2026-12-04 through a summarizing fetch tool, not a raw browser, so quotes are the tool's rendering of the page. Several vendor pages did not state facts I asked for; those are listed under Gaps rather than guessed. Hungarian status labels: OFFICIAL = listed in vendor docs; REPORTED = anecdotal; UNVERIFIED = no source found.

## 1. OpenAI: current models, endpoints, Hungarian, pricing, SIP/outbound

### Takeaway
OpenAI now has two families: the token-priced Realtime API (gpt-realtime-2.1 / -2.1-mini, older gpt-realtime-2, -1.5, gpt-realtime, gpt-realtime-mini) and the newer full-duplex GPT-Live (gpt-live-1.1, gpt-live-1) billed per minute ($0.05 active / $0.02 standby, plus backend model usage). OpenAI itself can originate an outbound SIP call, but only through the Live API (POST /v1/live/sessions), and it still needs your SIP trunk (e.g. Twilio Elastic SIP). Hungarian is officially listed only through Microsoft's mirror of the gpt-realtime language list; OpenAI's own pages I read gave no Hungarian list for gpt-realtime-2.x or GPT-Live.

### Cited Findings
- Models and token prices (per 1M tokens, audio in / audio out / text in / text out): gpt-realtime-2.1 $32/$64/$4/$24; gpt-realtime-2.1-mini $10/$20/$0.60/$2.40; gpt-realtime-2 $32/$64/$4/$24; gpt-realtime-1.5 and gpt-realtime $32/$64/$4/$16; gpt-realtime-mini $10/$20/$0.60/$2.40 — [OpenAI pricing](https://developers.openai.com/api/docs/pricing)
- GPT-Live (gpt-live-1.1, gpt-live-1) is billed per minute: $0.05/min active, $0.02/min standby — [OpenAI pricing](https://developers.openai.com/api/docs/pricing); [gpt-live-1.1 model page](https://developers.openai.com/api/docs/models/gpt-live-1.1.md)
- gpt-live-1.1 is the only snapshot/default, audio+text in/out, supports streaming and function calling, served only on `v1/live/sessions` (not Realtime endpoint); "GPT-Live-1.1 can listen while it speaks"; backend model/tool usage billed separately; standby rate applies to WebRTC sessions while inference is paused — [gpt-live-1.1 model page](https://developers.openai.com/api/docs/models/gpt-live-1.1.md)
- GPT-Live-1 launch: one model handles incoming and outgoing audio (no STT->LLM->TTS chain), full duplex, hands reasoning/tool calls to a backend model ("delegation"), supports telephony, 12 new voices, "more accents, dialects, and languages over the coming months"; the page gives no language list or latency figure — [OpenAI GPT-Live-1 in the API](https://openai.com/index/introducing-gpt-live-1-in-the-api/)
- GPT-Realtime-2 announced May 7, 2026 at $32/$64 per 1M audio tokens; also GPT-Realtime-Translate ($0.034/min, "more than 70 input languages and 13 output languages", Hungarian not mentioned) and GPT-Realtime-Whisper ($0.017/min). The announcement page does not mention a "2.1" model although the pricing and SIP pages list gpt-realtime-2.1 — [OpenAI announcement](https://openai.com/index/advancing-voice-intelligence-with-new-models-in-the-api/)
- Outbound calling: "POST /v1/live/sessions with transport.type: 'sip'", E.164 `destination` (SIP URIs not supported), `trunk.provider_url` (`sips:host:5061`), digest `auth`, `caller_number`. Realtime call-creation endpoint does not do outbound. Response 200 does not mean answered; watch `transport.ringing`, `transport.answered`, `transport.failed`. Ringing max 3 min; connected call max 2 hours. Omit `audio.format` (SIP negotiates); GPT-Live requires SRTP (SDES-SRTP on the trunk) — [OpenAI SIP guide](https://developers.openai.com/api/docs/guides/realtime-sip)
- Example outbound body: `{"session":{"model":"gpt-live-1","instructions":"...","audio":{"output":{"voice":"marin"}},"delegation":{"type":"client"}},"transport":{"type":"sip","destination":"+14155550123","trunk":{"provider_url":"sips:sip.example.com:5061","auth":{"type":"digest","username":"...","password":"..."},"caller_number":"+14155550100"}}}` — [OpenAI SIP guide](https://developers.openai.com/api/docs/guides/realtime-sip)
- Inbound path: trunk points to `sip:$PROJECT_ID@sip.api.openai.com;transport=tls`; webhook `live.transport.incoming` (or legacy `realtime.call.incoming`); accept/reject/refer/hangup endpoints; EU endpoint `sip-eu.api.openai.com`; sideband WebSocket for events/tools. Official Node example (Express + `openai` + `ws`, `OpenAIRealtimeWS`) covers inbound with gpt-realtime-2.1 only; no Node outbound example on the page — [OpenAI SIP guide](https://developers.openai.com/api/docs/guides/realtime-sip)
- Live guide: transports are WebRTC (recommended), WebSocket, SIP; partner integrations named: LiveKit, Twilio, Telnyx, Bandwidth, Daily/Pipecat — [OpenAI Live guide](https://developers.openai.com/api/docs/guides/live)
- GPT-Live conversation details: 28 voices (default `marin`), voice cannot change mid-session; default 128k-token context; transcript deltas `session.input_transcript.delta` / `session.output_transcript.delta` with `start_ms`/`end_ms`, no turn-complete event; full duplex; no duration limit stated except an `expired` reason; page says "Test the voice with the languages and pronunciation your application needs" and lists no Hungarian — [OpenAI live-conversations](https://developers.openai.com/api/docs/guides/live-conversations)
- Realtime (non-Live) session max 60 minutes; voices alloy, ash, ballad, coral, echo, sage, shimmer, verse, marin, cedar (marin/cedar recommended); formats pcm 24 kHz, `audio/pcmu` supported — [OpenAI realtime-conversations](https://developers.openai.com/api/docs/guides/realtime-conversations)
- Hungarian for gpt-realtime and gpt-realtime-mini: Microsoft's doc lists "Hungarian" among supported languages and explains "While the underlying model was trained on 98 languages, OpenAI only lists the languages that exceeded <50% word error rate... The model returns results for languages not listed but the quality will be low." (OFFICIAL via Microsoft, for gpt-realtime/-mini; not confirmed for 2.x or GPT-Live) — [Microsoft Voice Live language support](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live-language-support)
- Prompting guide on language drift: do not infer language from accent; ignore filler/names/isolated foreign words; switch only on explicit request; pin language with an explicit constraint; avoid "mirror the user" — [OpenAI realtime prompting](https://developers.openai.com/api/docs/guides/realtime-models-prompting)
- GPT-Live prompting: pattern to keep a single configured language until user asks to switch; ask a focused follow-up when a name/date/number is unclear — [OpenAI live prompting](https://developers.openai.com/api/docs/guides/live-prompting)
- Twilio Media Streams + Realtime Node bridge: Fastify + ws; `/incoming-call` returns TwiML `<Connect><Stream>`; session.update with `audio/pcmu` in and out; forward Twilio `media` as `input_audio_buffer.append`, forward `response.output_audio.delta` back as Twilio `media` keyed by `streamSid`; article does not handle barge-in (`clear` event) — [Twilio blog](https://www.twilio.com/en-us/blog/voice-ai-assistant-openai-realtime-api-node)
- Hungarian quality anecdotes: a Vapi community post reports a Hungarian assistant correct at start of call then drifting to an English accent (model not stated); OpenAI forum threads report non-English accent/faithfulness regressions on gpt-realtime-mini (tested on Romanian, not Hungarian) — [Vapi community](https://vapi.ai/community/m/1295641918113452063); [OpenAI forum](https://community.openai.com/t/realtime-regression-in-non-english-production-voice-agents-gpt-realtime-mini-vs-gpt-realtime-mini-2025-10-06/1380643)

### Inferences
- Per-minute cost of token models (ASSUMPTION, not read this session: OpenAI historically counts about 600 audio-in tokens and 1,200 audio-out tokens per minute; verify on the pricing/usage page): gpt-realtime-2.1 worst case both channels fully active = 600x$32/1M + 1,200x$64/1M = $0.0192 + $0.0768 = about $0.096/min; at ~50% agent talk time about $0.05/min plus text/context re-reads. gpt-realtime-2.1-mini same assumption = $0.006 + $0.024 = about $0.03/min worst case. GPT-Live is a flat $0.05/min active plus backend model tokens, so it is cost-comparable and easier to predict.
- For a Node backend the simplest OpenAI outbound path is: Twilio REST call (or Twilio Elastic SIP) -> `<Connect><Stream>` bridge to Realtime WS with g711 (`audio/pcmu`), because OpenAI-originated outbound works only for GPT-Live and needs SDES-SRTP trunk config, and the Hungarian listing evidence is for gpt-realtime, not GPT-Live.

### Gaps
- No OpenAI-page Hungarian confirmation for gpt-realtime-2.x or GPT-Live; no first-party language list found.
- No published time-to-first-audio figures on any OpenAI page read.
- Audio-token-per-minute conversion not verified from OpenAI docs.
- Whether gpt-live-1.1 has a hard session cap was not stated (only an `expired` reason; SIP connected limit 2 hours).
- Free tier/credits: none found for OpenAI.

## 2. Google Gemini Live API

### Takeaway
Current Live models are `gemini-4-live` (newest, Dec 2026 page update), `gemini-3.8-live`, `gemini-3.8-live-extended-thinking`, `gemini-3.1-flash-live-preview`, and older `gemini-2.5-flash-native-audio-preview-12-2025`. Audio is priced at only $0.005/min in and $0.018/min out, and Hungarian (`hu`) is listed. It is the cheapest option found. Telephony is via partners/your own bridge (no native SIP found).

### Cited Findings
- Models and IDs listed with price: gemini-4-live, gemini-3.8-live, gemini-3.8-live-extended-thinking, gemini-3.1-flash-live-preview all audio in $3.00/1M tokens ($0.005/min), audio out $12.00/1M ($0.018/min); free tier "Free of charge" for these (free-tier data may be used to improve Google products; paid not). Also Live Translate models ($3.50 / $21.00 per 1M) and gemini-2.5-flash-native-audio-preview-12-2025 ($3/$12). Page was read only up to character 100,000 of 111,839 — [Google pricing](https://aistudio.google.com/docs/pricing)
- Languages: guide says the API "supports the following 99 languages" and lists "Hungarian | hu"; native audio models can switch languages mid-conversation. Sessions: audio-only 15 min, audio+video 2 min, extendable via session management; context 128k tokens for native audio output models. Input raw 16-bit little-endian PCM (16 kHz typical), output always 24 kHz PCM. Transcription: `input_audio_transcription` and `output_audio_transcription`; input custom vocab up to 1,000 terms (best <=100) — [Gemini Live capabilities](https://aistudio.google.com/docs/live-api/capabilities)
- CONFLICT on Hungarian scope: Firebase's limits page shows "Hungarian | hu" under the table of additional languages for audio-generating 3.x models (not the base list); Google Cloud pages describe native audio as 24 languages (older figure); the overview on aistudio says "70 supported languages" — [Firebase Live limits](https://firebase.google.com/docs/ai-logic/live-api/limits-and-specs); [Gemini Live overview](https://aistudio.google.com/docs/live-api)
- gemini-4-live: "Cuts Time to First Audio by over 3x" vs Gemini 3.8 Live in fast default mode (no absolute ms given); input limit 131,072 tokens, output 65,536; function calling, Google Search grounding, configurable thinking (`thinking_level` omitted/MINIMAL = fast, supports async and sync calls; LOW/MEDIUM/HIGH require non-blocking tools); "upgraded telephony voice activity detection"; mid-session `send_context_update`; "over 2,000 preset voices", custom voice only for Tier 3 projects; page "Latest update" December 2026 — [gemini-4-live model page](https://aistudio.google.com/docs/models/gemini-4-live)
- Firebase: connection length limited to about 10 minutes (needs session resumption/GoAway handling); 1,000 concurrent sessions per Firebase project on Vertex — [Firebase Live limits](https://firebase.google.com/docs/ai-logic/live-api/limits-and-specs)
- Telephony: Voximplant listed as partner on the overview; Google's blog names Daily, Twilio, LiveKit, Voximplant; Pipecat/LiveKit support Live API over WebSocket/WebRTC; Twilio publishes a Gemini Live + Twilio Agent Connect tutorial (Python) and Google has a live-telephony sample app with VAD and session resumption (Python) — [Gemini Live overview](https://aistudio.google.com/docs/live-api); [Twilio Gemini tutorial](https://www.twilio.com/en-us/blog/developers/tutorials/build-gemini-live-voice-agent-twilio-connect-python); [Google live-telephony sample](https://mintlify.com/GoogleCloudPlatform/generative-ai/sample-apps/live-telephony)
- Bridge audio: Twilio sends 8 kHz mu-law base64; decode, expand to PCM16, resample 8k->16k up; reverse 24k->8k down and re-encode mu-law; use stateful resampling (chunkwise resampling creates artifacts). No complete Node telephony example found — same sources as above.

### Inferences
- Worked example: Gemini publishes per-minute prices; 2-minute call with both sides talking constantly = 2 x ($0.005 + $0.018) = $0.046; at ~50% duty cycle about $0.023. That is roughly 2-4x cheaper than gpt-realtime-2.1 under the assumptions in section 1. Gemini Live also bills context re-read tokens in practice (not verified).
- Mu-law <-> PCM conversion in Node must be written/ported by you (Gemini takes no g711), unlike OpenAI/xAI.
- Pick `gemini-3.8-live` or `gemini-4-live`; the Hungarian-on-3.x/Firebase ambiguity argues for testing Hungarian output on the exact model before the demo.

### Gaps
- No absolute time-to-first-audio number; no Hungarian voice quality evidence; native Hungarian-sounding voice not verified (voice list not read).
- Session limit for gemini-4-live specifically not read (15 min audio-only is from the generic guide).
- Final 11.8k chars of pricing page unread.
- The earlier search engine denied the existence of Gemini 4 Live (returned only 2.5-era pages); the model IDs come from Google's own AI Studio pages fetched directly, so treat the search miss as stale indexing.

## 3. Other providers

### Takeaway
Only Microsoft Voice Live (via gpt-realtime) and xAI possibly cover Hungarian beyond OpenAI/Google; Amazon Nova Sonic, Hume EVI and Qwen do not list it, Mistral's stack lacks it for realtime/voice presets, Ultravox and Kyutai are unverified.

### Cited Findings
- Amazon Nova 2.5 Sonic (`amazon.nova-2-5-sonic`, launched Oct 5, 2026, bidirectional stream API, 256K context, tool use incl. async tools, streaming transcripts, regions us-east-1/us-west-2/eu-north-1/ap-northeast-1, 20 concurrent sessions default) — [AWS model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-5-sonic.md). Nova 2 Sonic language list: English (US/UK/AU/IN), French, Italian, German, Spanish, Portuguese, Hindi; no Hungarian — [AWS language support](https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-language-support.html). Hungarian: not listed.
- xAI Grok voice: model `grok-voice-latest` (Voice Agent API, WebSocket realtime), max session 120 min, tools: function calling, web search, X search, collections, MCP; voices (default `eve`) said to speak every supported language; docs page read does not list languages or Hungarian — [xAI realtime API](https://docs.grok.com/developers/models/realtime-api); [xAI voice guide](https://docs.grok.com/docs/guides/voice). Pricing: launch post and search snippets say $0.05/min flat; third-party sources claim grok-voice-3.0 at $0.08/min (unconfirmed by xAI page) — [xAI blog (search result)](https://x.ai/news/grok-voice-agent-api); [eesel.ai](https://www.eesel.ai/blog/grok-voice-3-pricing). xAI publishes a Twilio phone agent demo. xAI voice product page claims "25+ languages" (snippet). Hungarian: UNVERIFIED.
- Ultravox (fixie): $0.05/min billed in 6-second increments, new accounts get 30 free minutes; Twilio/Telnyx/Plivo integrations; outbound uses `firstSpeaker`=user; built-in hang-up and `leaveVoicemail` tools — [Ultravox changelog](https://docs.ultravox.ai/changelog/news); [Ultravox FAQ](https://docs.ultravox.ai/gettingstarted/faq.md). Models listed: ultravox-v0.7 (GLM 4.6), v0.6 (Llama 3.3 70B), v0.6-gemma3-27b (changelog last entry Dec 2025, no 2026 releases). Hungarian: a search summary claimed Hungarian is on the docs' 26-language list but the pages I fetched did not show it — UNVERIFIED.
- Hume EVI: EVI 4-mini lists 11 languages (English, Japanese, Korean, Spanish, French, Portuguese, Italian, German, Russian, Hindi, Arabic); no Hungarian; overview says access ends November 13, 2026 — [Hume FAQ](https://dev.hume.ai/docs/speech-to-speech-evi/faq); [Hume overview](https://dev.hume.ai/docs/speech-to-speech-evi/overview). Effectively not usable.
- Microsoft Azure Voice Live: wraps gpt-realtime / gpt-realtime-mini / microsoft-realtime-flash-1 / phi4-mm-realtime; gpt-realtime list includes Hungarian; the Azure-STT multilingual default model does not list Hungarian (unsupported languages "low quality" unless language set explicitly); MAI-Transcribe-2/2.5 lists `hu`; phi4-mm-realtime has no Hungarian; FAQ says direct SIP not supported, use Azure Communication Services — [Voice Live language support](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live-language-support); [Voice Live FAQ](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/voice-live-faq)
- Mistral Voxtral 3: voice agent is a cascade (STT + Mistral Small 4 + TTS), not native speech-to-speech; voice agent $0.04/min (Mistral Small 4) or $0.08/min; realtime transcription 35+ languages without Hungarian; TTS 35+ languages, voice presets in 18 languages not including Hungarian; SIP and WebRTC; SDK built on LiveKit — [Mistral Voxtral 3](https://mistral.ai/news/voxtral-3/)
- Alibaba Qwen3.5-Omni-Realtime: ASR 113 languages/dialects, speech synthesis 36 languages/dialects (Flash page: 60+ input, 30+ output); Hungarian not named in anything found; aggregator pricing $0.55 in/$4.50 out per 1M (Flash) and $2.10/$16.50 (Plus) unverified; Singapore and Beijing regions — [Alibaba Model Studio](https://www.alibabacloud.com/help/en/model-studio/qwen3-5-omni-flash-realtime); [cloudprice](https://cloudprice.net/models/alibaba-qwen3-5-omni-flash-realtime?priceUnit=1m)
- Kyutai: Unmute is a cascade; Kyutai TTS English and French; Pocket TTS supports six languages as of May 2026 (not stated which) — [Kyutai](https://kyutai.org/next/tts); [Pocket TTS](https://kyutai.org/blog/2026-05-04-pocket-tts-multilingual/). Hungarian: UNVERIFIED, likely no.

### Inferences
- Realistic Hungarian shortlist: Gemini Live, OpenAI gpt-realtime-2.x/gpt-live (test), Azure Voice Live (it is OpenAI under the hood, adds no telephony advantage). Others are cascades or lack Hungarian.

### Gaps
- xAI language list and exact pricing page; Ultravox language page; Qwen language list; Kyutai Pocket TTS language set; Moshi.

## 4. Cheapest and fastest for Hungarian; minimum Node bridge

### Takeaway
By published prices Gemini Live (~$0.005 in + $0.018 out per minute) is cheapest; gpt-realtime-2.1-mini is next; GPT-Live $0.05 flat; gpt-realtime-2.1 most expensive. Fastest is unproven: only Google gives a relative claim (gemini-4-live >3x faster time-to-first-audio than 3.8, fast mode); no vendor published absolute ms.

### Cited Findings
- Price per minute from vendor pages: Gemini $0.005/$0.018 ([Google pricing](https://aistudio.google.com/docs/pricing)); GPT-Live $0.05 ([OpenAI pricing](https://developers.openai.com/api/docs/pricing)); Ultravox $0.05 ([Ultravox FAQ](https://docs.ultravox.ai/gettingstarted/faq.md)); Mistral voice agent $0.04-0.08 ([Mistral](https://mistral.ai/news/voxtral-3/)); xAI $0.05 (vendor blog snippet).
- Formats: OpenAI Realtime accepts `audio/pcmu` directly so Twilio mu-law 8 kHz needs no transcoding ([Twilio blog](https://www.twilio.com/en-us/blog/voice-ai-assistant-openai-realtime-api-node)); Gemini needs PCM16 16 kHz in / 24 kHz out ([Gemini capabilities](https://aistudio.google.com/docs/live-api/capabilities)); Nova Sonic uses lpcm 16 kHz ([AWS](https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-language-support.html)).

### Inferences
- Minimum Node code, OpenAI path: Twilio `calls.create` with TwiML `<Connect><Stream url="wss://.../media">`; one `ws` server; on `start` save `streamSid`; open WS to `wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1`; `session.update` with input/output `audio/pcmu`, language-pinned instructions, tools; forward `media.payload` -> `input_audio_buffer.append`; forward `response.output_audio.delta` -> Twilio `media`; on `input_audio_buffer.speech_started` send Twilio `{event:"clear",streamSid}` plus `conversation.item.truncate` (barge-in; the Twilio blog omits this). About 80-120 lines.
- Gemini path: same Twilio side, plus mu-law decode + 8k->16k upsample in, 24k->8k downsample + mu-law encode out with a stateful resampler; use `@google/genai` live.connect with input/output transcription on. About 150-200 lines.

### Gaps
- No independent latency benchmark found for any model in Hungarian; time-to-first-audio claims unmeasured. Recommend a 10-minute A/B call test before the hackathon.

## 5. Known problems (Hungarian, barge-in, numbers, voicemail)

### Takeaway
Only anecdotal evidence exists; vendors give generic guidance. Plan to pin language, validate number readback, and handle voicemail yourself.

### Cited Findings
- Accent/drift: Vapi Hungarian report of English-accented Hungarian after a good start ([Vapi community](https://vapi.ai/community/m/1295641918113452063)); OpenAI forum non-English regression threads (not Hungarian) ([OpenAI forum](https://community.openai.com/t/realtime-regression-in-non-english-production-voice-agents-gpt-realtime-mini-vs-gpt-realtime-mini-2025-10-06/1380643)).
- Language drift mitigation: pin language explicitly; do not mirror the user ([OpenAI prompting](https://developers.openai.com/api/docs/guides/realtime-models-prompting)).
- Numbers: OpenAI says to ask a focused follow-up on unclear numbers and not guess ([OpenAI live prompting](https://developers.openai.com/api/docs/guides/live-prompting)); no vendor page gave Hungarian number/price formatting rules.
- Barge-in: GPT-Live is full duplex ([OpenAI live-conversations](https://developers.openai.com/api/docs/guides/live-conversations)); gemini-4-live advertises "upgraded telephony voice activity detection" ([model page](https://aistudio.google.com/docs/models/gemini-4-live)); Twilio bridges must send a `clear` event to flush buffered audio (the Twilio blog example does not).
- Voicemail/IVR: Ultravox has a built-in `leaveVoicemail` tool ([Ultravox FAQ](https://docs.ultravox.ai/gettingstarted/faq.md)); OpenAI and Google pages read gave no voicemail/IVR guidance. Twilio answering-machine detection (`machineDetection`) is a possible add-on but was not researched here.

### Inferences
- Write amounts as digits plus Hungarian words in the instructions (e.g. "12 500 forint" with explicit "tizenkétezer-ötszáz"), and make the model repeat back figures; set a language-pin sentence in the system prompt; put voicemail detection in the Twilio layer.

### Gaps
- No Hungarian-specific evaluation of numbers, prices or accent for any native-audio model; no voice-by-voice Hungarian nativeness assessment.

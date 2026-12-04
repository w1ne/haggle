# Hungarian cascaded voice agent (STT -> LLM -> TTS): building blocks, state as of 2026-12-04

Method note: all facts below were read from vendor docs/pricing pages on 2026-12-04 via a page-fetch tool that summarises pages (so figures are the summariser's extraction; re-check anything load-bearing). "Listed" = vendor page names Hungarian. "Unverified" = page does not say. Per-minute conversions of per-character TTS prices assume ~800 characters per minute of speech (Cartesia's own figure is 750-800 credits/char per minute; Hungarian is likely a bit higher in characters/min, so treat as approximate). Prices USD.

## 1. Streaming STT with Hungarian: who lists it for real-time, accuracy, price

### Takeaway
Hungarian is officially listed for real-time by Soniox (stt-rt-v6, $0.12/h), Deepgram Nova-3 (and Nova-2), Speechmatics, Azure, Gladia, and LiveKit lists it for OpenAI gpt-live-transcribe. Deepgram Flux (turn-detecting model) and AssemblyAI streaming do NOT list Hungarian. ElevenLabs Scribe lists Hungarian (<=5% WER tier) but only for the batch-model language list; realtime Hungarian is not confirmed on pages I could read. Best documented candidates for a weekend: Deepgram Nova-3 (`hu`, 8 kHz mulaw, Node SDK, Twilio default for hu-HU) or Soniox (cheapest, 60+ languages, endpoint detection tunable, mulaw raw stream).

### Cited Findings
- Deepgram: Hungarian `hu` is supported by `nova-3` (monolingual and multilingual lists) and `nova-2`; NOT by Flux (`flux-general-en`, `flux-general-multi` cover only en, es, fr, de, hi, ru, pt, ja, it, nl). Page does not split Hungarian by streaming vs batch. — [Deepgram models/languages](https://developers.deepgram.com/docs/models-languages-overview)
- Deepgram streaming price per minute (pay-go): Nova-3 monolingual $0.0048, Nova-3 multilingual $0.0058, Flux multilingual $0.0078; Growth tier ~12% cheaper. Voice Agent API $0.075/min standard, $0.163/min advanced. — [Deepgram pricing](https://www.deepgram.com/pricing)
- Deepgram Flux: end-of-turn ~260 ms, `eot_threshold` 0.5-1.0 (default 0.7), `eager_eot_threshold`, `mulaw` at 8000 Hz supported, Node SDK `@deepgram/sdk` (`client.listen.v2.connect`). Not usable for Hungarian since not listed. — [Deepgram Flux quickstart](https://developers.deepgram.com/docs/flux/quickstart)
- Soniox: Hungarian `hu` supported; 60+ languages, all work with the real-time API. Model `stt-rt-v6`. — [Soniox supported languages](https://docs.soniox.com/stt/concepts/supported-languages), [Soniox realtime](https://docs.soniox.com/stt/rt/real-time-transcription)
- Soniox price: ~$0.12/hour real-time (~$0.002/min), async $0.10/h; page claims code-switching with English mid-sentence; no Hungarian-specific WER or latency numbers on the Hungarian page. — [Soniox pricing](https://soniox.com/pricing), [Soniox Hungarian](https://soniox.com/platform/hungarian)
- Soniox endpoint detection: `enable_endpoint_detection`, `endpoint_latency_adjustment_level` 0-3, `endpoint_sensitivity` -1..1, `max_endpoint_delay_ms` 500-3000 (default 2000); suggested start 2 / 0.3 / 1500. Raw audio incl. `mulaw` and `alaw` supported with `sample_rate`. Node SDK package name not confirmed on the page read. — [Soniox endpoint detection](https://docs.soniox.com/stt/rt/endpoint-detection), [Soniox realtime](https://docs.soniox.com/stt/rt/real-time-transcription)
- Independent-ish benchmark (Soniox-hosted page, open-source Pipecat STT benchmark, Nov 2026, ENGLISH only): time to final segment median ms: Deepgram nova-3 247, Soniox v6 266, ElevenLabs scribe_v2_realtime 281, Google gemini-3.5-transcribe-live 458, OpenAI gpt-realtime-whisper 740, Azure 1016. No Hungarian numbers. — [Soniox benchmarks](https://soniox.com/benchmarks)
- Speechmatics: Hungarian `hu` listed in transcription languages; page says the Agent STT API (Linden 1) supports the same languages as Realtime. Real-time not stated per-language. No WER on the language page. — [Speechmatics languages](https://docs.speechmatics.com/speech-to-text/languages)
- Speechmatics marketing page claims Hungarian FLEURS WER: Speechmatics Enhanced 6.67%, Amazon 11.02%, Azure 13.52%, Whisper large-v3 16.32%, Google Chirp 2 20.66%, Deepgram Nova-2 30.05%. Vendor-published, batch-style benchmark, NOT Nova-3. — [Speechmatics Hungarian](https://www.speechmatics.com/speech-to-text/hungarian)
- Speechmatics real-time price/hour: Linden 1 (voice agents, built-in turn detection) $0.30 (promo, was $0.40) = $0.005/min; Standard $0.45; Enhanced $0.80 (Standard/Enhanced retired in LiveKit Inference Oct 5 2026). Finals ~0.7-2 s, partials <500 ms; Node SDK `@speechmatics/real-time-client`; mulaw 8k not confirmed. — [Speechmatics pricing](https://www.speechmatics.com/pricing), [Speechmatics RT quickstart](https://docs.speechmatics.com/speech-to-text/realtime/quickstart)
- Azure Speech: `hu-HU` real-time transcription, fast transcription, batch all marked supported. Latency in the Pipecat/English benchmark was the worst (~1 s final). Pricing page returned masked placeholders; price not verified. — [Azure language support](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support?tabs=stt), [Soniox benchmarks](https://soniox.com/benchmarks)
- Google STT v2: `hu-HU` listed for `chirp`/`chirp_2` (europe-west4, asia-southeast1), `chirp_3` (eu), `long`/`short`; page does not state streaming support for Hungarian; truncated. Price not verified (fetch returned no content). — [Google STT languages](https://docs.cloud.google.com/speech-to-text/v2/docs/speech-to-text-supported-languages)
- ElevenLabs: Scribe v2 Realtime (`scribe_v2_realtime`) and `scribe_v3_live`; "90+ languages", ~150 ms median to committed transcript; $0.22/hour for both = ~$0.0037/min. Hungarian is in the 90+ batch list in the "Excellent (<=5% WER)" tier (Scribe v2 basis); Hungarian for the realtime models not confirmed. Audio formats include `ulaw_8000`; commit strategies `manual`, `vad`, `turn_prediction`; VAD params configurable. — [ElevenLabs models](https://elevenlabs.io/docs/overview/models), [ElevenLabs STT capability](https://elevenlabs.io/docs/overview/capabilities/speech-to-text), [Scribe realtime API](https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime), [ElevenLabs API pricing](https://elevenlabs.io/pricing/api)
- ElevenLabs vendor claim: Scribe Hungarian WER 3.1% FLEURS / 5.5% Common Voice (vendor-produced; the same chart gave Whisper large-v3 17.5% FLEURS). — via [search summary of ElevenLabs Hungarian page](https://elevenlabs.io/speech-to-text/hungarian)
- AssemblyAI: Streaming (`assemblyai-stt-3-7-realtime-agent`) code-switches across 32 languages, Hungarian not on the list; Hungarian listed only for Universal-2 (pre-recorded). No mulaw mentioned (pcm, aac, opus). — [AssemblyAI multilingual streaming](https://www.assemblyai.com/docs/universal-streaming/multilingual), [AssemblyAI pre-recorded languages](https://www.assemblyai.com/docs/pre-recorded-audio/supported-languages), [AssemblyAI streaming](https://www.assemblyai.com/docs/universal-streaming)
- OpenAI: recommended realtime transcription model is `gpt-live-transcribe` ($0.017/min); `gpt-transcribe` for files; whisper-1/gpt-4o-transcribe family deprecated, shut down 2027-02-26. OpenAI docs I read do not name Hungarian; LiveKit's STT page lists Hungarian for `openai/gpt-live-transcribe`. Pipecat benchmark latency 740 ms (English). g711_ulaw not confirmed. — [OpenAI STT guide](https://developers.openai.com/api/docs/guides/speech-to-text), [gpt-live-transcribe](https://developers.openai.com/api/docs/models/gpt-live-transcribe), [LiveKit STT](https://docs.livekit.io/agents/models/stt/)
- Mistral Voxtral realtime: `voxtral-mini-transcribe-realtime-3.0` "40+ languages", sub-500 ms, $0.008/min on the model page (a search snippet quoted $0.006/min; conflict unresolved); language list not shown, Hungarian unverified. Original Voxtral Realtime paper says 13 languages (Hungarian not among the usual 13). — [Mistral model page](https://docs.mistral.ai/models/voxtral-mini-transcribe-realtime-3-0), [search summary](https://mistral.ai/news/voxtral-transcribe-2)
- Gladia: dedicated Hungarian page says real-time and async via same API, code-switching; no WER, latency, or price on page; (search snippet: partial results <103 ms, unverified). — [Gladia Hungarian](https://www.gladia.io/product/languages/hungarian)
- Cartesia Ink 2: stable `ink-2` supports en/fr/hi/ja/es only; `ink-preview` 44 languages, list not confirmed for Hungarian; 3 credits/s. — [Cartesia STT](https://docs.cartesia.ai/build-with-cartesia/stt-models), [Cartesia pricing](https://cartesia.ai/pricing)
- LiveKit Inference models that list Hungarian for STT: Deepgram Nova-3, Nova-2, OpenAI GPT-Live Transcribe, Speechmatics Linden-1 and Oak-1; AssemblyAI, Cartesia, Gemini, Inworld, Meta, SpaceXAI inference models do NOT. — [LiveKit STT](https://docs.livekit.io/agents/models/stt/)
- Open-source / Whisper fine-tunes (all batch-oriented): FLEURS Hungarian WER large-v3 ~14.6% (community table) vs 16.3-17.5% in vendor charts; Hungarian fine-tune BuzzASR/hungarian self-reports FLEURS 14.7%, CV25 10.45%. On conversational Hungarian (BEA-Dialogue+) Whisper large-v3 ~23% WER, a FastConformer model pre-trained on 2,700 h Hungarian ~19%. — [BuzzASR](https://huggingface.co/BuzzASR/hungarian), [BEA-Dialogue+](https://arxiv.org/pdf/2605.31469), [BEA-Large](https://arxiv.org/pdf/2511.13529)

### Inferences
- Read-speech FLEURS WER is a poor proxy for 8 kHz phone speech; conversational Hungarian WER is much worse (about 19-23% for the best open models), so expect noticeable errors on names/numbers and plan confirmations.
- Fastest documented final-transcript latency (English) is Deepgram Nova-3 ~250 ms / Soniox ~270 ms / ElevenLabs ~280 ms; Hungarian figures are almost certainly similar but not measured.
- Since Deepgram Flux and Cartesia/AssemblyAI stable models lack Hungarian, turn detection must come from Soniox endpointing, Deepgram `endpointing`/`utterance_end`, Speechmatics Linden-1 built-in, ElevenLabs VAD/turn_prediction, or an external VAD.

### Gaps
- No Hungarian-specific WER for Soniox, Deepgram Nova-3, Azure, Google Chirp 3, Gladia, OpenAI live, Voxtral realtime from independent sources (only Speechmatics and ElevenLabs vendor claims).
- Whether ElevenLabs Scribe v2 Realtime/v3 Live accept Hungarian: realtime language page returned 403.
- Google STT and Azure STT prices not retrieved; Gladia price not retrieved.
- Streaming (vs batch) per-language support for Speechmatics and Deepgram not stated at language level.
- Mulaw 8k for OpenAI, Mistral, Speechmatics, Gladia unverified.

## 2. Streaming TTS with Hungarian

### Takeaway
Hungarian is listed in real-time TTS by Cartesia Sonic 3.6 (44 langs), ElevenLabs Flash v2.5 / v3 / v4 (v4 Turbo ~100 ms), Soniox TTS (`tts-rt-v2`, every voice speaks Hungarian), Inworld TTS 2.0, Google Chirp 3 HD and Gemini 3.8 Flash TTS, Azure (Noemi/Tamas standard plus new MAI-Voice-2 HD voices), and Deepgram Flux TTS (Hungarian in Early Access, 4 voices). No head-to-head naturalness benchmark for Hungarian was found; naturalness is unverified for all and must be listened to.

### Cited Findings
- ElevenLabs: Flash v2.5 (`eleven_flash_v2_5`) Hungarian yes, 32 langs, ~100 ms; Turbo v2.5 deprecated; v3 70+ langs; v3 Conversational ~165 ms; Eleven v4 and v4 Turbo (`eleven_v4_turbo`, 90+ langs incl. Hungarian, ~100 ms median). — [ElevenLabs models](https://elevenlabs.io/docs/overview/models)
- ElevenLabs price: Flash/Turbo $0.04 per 1K chars (~$0.032/min at 800 chars/min), v3 and v4 $0.08 per 1K chars (~$0.064/min); ElevenAgents Speech Engine $0.08/min; Realtime v1 $0.08/min + LLM. — [ElevenLabs API pricing](https://elevenlabs.io/pricing/api)
- Cartesia: Sonic 3.6 (`sonic-3.6`) 44 languages, Hungarian `hu` included; Sonic 3, 3.5, 3.6 all list Hungarian in LiveKit Inference. Latency and telephony output formats not on the page read. Price: 1 credit/char (~750-800 credits/min); Scale plan $299 = 8M credits => ~$0.037/1k chars (~$0.03/min); overage $38-65 per 1M credits (~$0.03-0.05/min); managed voice agent $0.03/min. — [Cartesia latest models](https://docs.cartesia.ai/build-with-cartesia/tts-models/latest), [Cartesia pricing](https://cartesia.ai/pricing), [LiveKit TTS](https://docs.livekit.io/agents/models/tts/)
- Soniox TTS: `tts-rt-v2`, WebSocket streaming plus REST, "every Soniox voice speaks Hungarian", voice cloning, $0.70/hour generated (~$0.0117/min), starts audio after first few words; no numeric TTFA, output formats not stated. — [Soniox TTS Hungarian](https://soniox.com/text-to-speech/hungarian), [Soniox pricing](https://soniox.com/pricing)
- Inworld: Realtime TTS 2.0 and 2.0 Flash list Hungarian in LiveKit Inference; price $25 per 1M chars on-demand (~$0.02/min), Flash $15 per 1M chars (~$0.012/min), lower on paid plans. — [LiveKit TTS](https://docs.livekit.io/agents/models/tts/), [Inworld pricing](https://inworld.ai/pricing)
- Google Gemini TTS: `gemini-3.8-flash-tts` and `gemini-3.8-flash-lite-tts` list Hungarian in LiveKit; price through 2026: Flash $9 per 1M audio tokens (~$0.0135/min), Lite $6 (~$0.009/min); DOUBLES from Jan 1 2027. — [Gemini pricing](https://aistudio.google.com/docs/pricing), [LiveKit TTS](https://docs.livekit.io/agents/models/tts/)
- Google Chirp 3: HD: `hu-HU` supported; voice names like `hu-HU-Chirp3-HD-Kore`; streaming synthesis exists but SSML unsupported in streaming and pause control unavailable for hu-hu. Price not verified. — [Google Chirp 3 HD](https://docs.cloud.google.com/text-to-speech/docs/chirp3-hd)
- Azure TTS hu-HU voices: `hu-HU-NoemiNeural` (F), `hu-HU-TamasNeural` (M) standard; Neural HD `MAI-Voice-2` and Neural HD Flash `MAI-Voice-2-Flash` voices: Bence, Levente (M), Lilla, Réka (F). No Hungarian Dragon HD/multilingual voices listed. Price not retrieved (masked). — [Azure language support](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support?tabs=stt)
- Deepgram: Flux TTS (WebSocket `/v2/speak`) has Hungarian in Early Access with 4 voices (`flux-bence-hu`, `flux-eszter-hu`, `flux-kinga-hu`, `flux-tibor-hu`), no text normalization (write numbers/dates out); output raw `linear16`/`mulaw`/`alaw` for Voice Agent. Aura-2 TTS $0.030 per 1K chars (~$0.024/min); Hungarian for Aura-2 not confirmed (Aura described as English/Spanish). Flux TTS price/latency not found. — [Flux TTS voices](https://developers.deepgram.com/docs/flux-tts/voices), [Deepgram TTS models](https://developers.deepgram.com/docs/voice-agent-tts-models), [Deepgram pricing](https://www.deepgram.com/pricing)
- Speechmatics TTS $0.011 per 1K chars (~$0.009/min), first 1M chars free; Hungarian TTS not verified. — [Speechmatics pricing](https://www.speechmatics.com/pricing)
- OpenAI TTS: gpt-4o-mini-tts $0.60/1M text in + $12/1M audio out tokens; tts-1 $15/1M chars. Hungarian support not verified in docs read. — [OpenAI pricing](https://developers.openai.com/api/docs/pricing)
- Twilio: legacy `<Say>` Hungarian voices include Google `hu-HU-Standard-B` and `hu-HU-Wavenet-B` (page truncated). — [Twilio TTS voices](https://www.twilio.com/docs/voice/twiml/say/text-speech)
- Open source: Piper has hu_HU voices (anna, imre, ...; MIT) — [Piper voices hu](https://huggingface.co/rhasspy/piper-voices/tree/main/hu); XTTS v2 is CPML non-commercial and Hungarian not clearly in its 17 languages; Chatterbox MIT but no Hungarian evidence found; F5-TTS Hungarian community finetune exists (`Maxdorger29/f5-tts-hungarian`) — [search summary](https://huggingface.co/Maxdorger29/f5-tts-hungarian/discussions). Piper is robotic compared to cloud voices (not benchmarked; judgement).
- Not found / not checked: Rime, Hume Octave, MiniMax, PlayHT Hungarian support; Kokoro Hungarian (Kokoro has no Hungarian voice to my knowledge; unverified).

### Inferences
- Lowest-latency documented options: ElevenLabs Flash v2.5 / v4 Turbo (~100 ms vendor figure) and Cartesia Sonic; cheapest: Soniox ($0.012/min), Gemini Lite TTS (~$0.009/min through 2026), Inworld Flash (~$0.012/min).
- For a phone, ask the vendor for 8 kHz mulaw output or resample 16/24k PCM to 8k mulaw yourself; Deepgram Flux TTS states mulaw directly.
- Check numbers/currency/dates read aloud in Hungarian: Flux TTS hu has no normalization; others should be tested.

### Gaps
- No TTFA measurement for Hungarian from any vendor; no independent naturalness comparison.
- Cartesia, Soniox, ElevenLabs telephony output formats not verified on pages read (ElevenLabs STT does accept ulaw_8000).
- Google and Azure TTS prices not retrieved.

## 3. Hungarian-specific vendors and research

### Takeaway
No Hungarian-native vendor with a documented real-time STT/TTS API was found. Research groups exist but are not packaged as streaming APIs in what I found.

### Cited Findings
- BME TMIT, AITIA and SpeechTex Kft. worked together on Hungarian ASR, with telephone customer-service transcription listed as an application area; no product page, accuracy or real-time API info found. — [Nemeth Geza slides (HTE)](https://www.hte.hu/documents/847429/1643756/4_1_Nemeth_Geza_public.pdf), [BME TMIT topic with SpeechTex](https://iw.tmit.bme.hu/education/studenttopic/TMIT2025-051/Tbbnyelv beszdfelismers end-to-end deep learning modellekkel)
- BEA-Large / BEA-Dialogue(+) conversational Hungarian ASR corpora (2025-2026) with baselines: Whisper large-v3 ~23% WER, FastConformer ~19%. — [BEA-Dialogue+](https://arxiv.org/pdf/2605.31469)
- Hungarian Whisper fine-tunes on Hugging Face (benmajor27/whisper-large-v3-hu_full, BuzzASR/hungarian, sarpba/* test results) — [sarpba results](https://huggingface.co/sarpba/finished_whisper_hu_moddels_here)

### Gaps
- Alrite, Regens, Clementine, TalkAbot, Xeropan-like vendors, HUN-REN Hungarian Research Centre for Linguistics: not researched/found; HUN-REN real-time API unverified.

## 4. Orchestration frameworks

### Takeaway
LiveKit Agents has a full Node/TypeScript SDK and LiveKit SIP telephony, but its multilingual turn detector does NOT cover Hungarian (use STT endpointing or VAD). Pipecat is Python-server with a built-in Twilio serializer and the widest provider list. Twilio ConversationRelay supports Hungarian only through its Deepgram/Google STT and ElevenLabs/Google/Amazon TTS; the default hu-HU row exists (ElevenLabs voice + Deepgram nova-3-general).

### Cited Findings
- LiveKit Agents Node: minimal `voice.AgentSession({stt, llm, tts, turnHandling:{turnDetection}})` with `inference.STT/LLM/TTS`; needs Node 24+, pnpm 10+; scaffold with `lk agent init my-agent --template agent-starter-node`, `lk agent dev`. — [LiveKit quickstart](https://docs.livekit.io/agents/start/voice-ai-quickstart/)
- LiveKit Node STT plugins: AssemblyAI, Deepgram, ElevenLabs, Inworld, Meta, Mistral, OpenAI, OVHCloud, Sarvam, Soniox, SpaceXAI; Speechmatics, Azure, Google, Gladia plugins are Python-only. TTS Node plugins: AssemblyAI, Cartesia, Deepgram, ElevenLabs, Inworld, Mistral, Neuphonic, OpenAI, Resemble, Rime, Sarvam, Soniox, Speechify. — [LiveKit STT](https://docs.livekit.io/agents/models/stt/), [LiveKit TTS](https://docs.livekit.io/agents/models/tts/)
- LiveKit turn detectors (multimodal and text `MultilingualModel`) support 14 languages, Hungarian NOT among them; Node supported (`@livekit/agents` >=1.10.0). — [LiveKit turn detector](https://docs.livekit.io/agents/logic/turns/turn-detector/)
- LiveKit telephony: LiveKit Phone Numbers (US) or SIP trunk (Twilio tested); inbound trunk + dispatch rule; outbound via `CreateSIPParticipant`; LiveKit Cloud telephony pricing not found. — [LiveKit telephony](https://docs.livekit.io/agents/start/telephony/)
- Pipecat: STT list includes Deepgram, Soniox, Speechmatics, Azure, Google, OpenAI, ElevenLabs, Gladia, Mistral etc.; TTS includes Cartesia, ElevenLabs, Inworld, Azure, Google, Deepgram, Soniox, Piper, Kokoro, XTTS; LLM includes Anthropic, Groq, Cerebras, Gemini, OpenAI; transports Daily, LiveKit, WebSocket, SIP; telephony serializers include Twilio (built in), Telnyx, Plivo, Vonage. Server language is Python (inferred from install commands); JS only as client. — [Pipecat services](https://docs.pipecat.ai/server/services/supported-services)
- Twilio ConversationRelay: STT providers Google and Deepgram (default Deepgram); TTS Google, Amazon, ElevenLabs (default ElevenLabs); default-voice table row `hu-HU | TumdjBNWanlT3ysvclWh | ElevenLabs | nova-3-general | Deepgram`; interruption controls `interruptible`, `interruptSensitivity`, `ignoreBackchannel`, `echoPromptFiltering`; $0.07/min plus normal voice minutes (multiple third-party pages; official pricing page not directly verified). Your backend is a WebSocket server (works from Node). — [ConversationRelay TwiML](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay), [voice configuration](https://www.twilio.com/docs/voice/conversationrelay/voice-configuration), [pricing search](https://twilio.com/en-us/products/conversational-ai/pricing)
- Deepgram Voice Agent API: $0.075/min standard; supports Flux TTS voices (Hungarian early access) and BYO OpenAI/ElevenLabs/Cartesia/Polly TTS; STT language for Hungarian not verified. — [Deepgram pricing](https://www.deepgram.com/pricing), [Voice Agent TTS](https://developers.deepgram.com/docs/voice-agent-tts-models)
- Vocode: not researched.

### Inferences
- Fastest route to a first Hungarian phone call from Node: Twilio ConversationRelay (Hungarian preconfigured; you write only the WebSocket LLM loop; ~$0.07/min + LLM) or LiveKit Agents Node + Twilio SIP trunk (more control, Deepgram Nova-3 / Soniox / ElevenLabs plugins in Node, but no Hungarian turn detector). Pipecat requires a Python service.
- Roughly: ConversationRelay hours; LiveKit/Pipecat half a day to a day for SIP plumbing (my estimate, not sourced).

### Gaps
- Vocode, ConversationRelay Hungarian TTS voice lists for Google/Amazon, ElevenLabs model used for hu in ConversationRelay, LiveKit Cloud pricing.

## 5. LLM for the middle

### Takeaway
Claude Haiku 5.5 is the cheapest current Anthropic model ($0.10/$0.50 per MTok, 1M context, "fastest" per Anthropic) but adaptive thinking is on by default; set effort low / thinking off for voice. TTFT figures for Hungarian voice use were not found from primary sources.

### Cited Findings
- Claude Haiku 5.5 (`claude-haiku-5-5`, released 2026-10-07): $0.10 in / $0.50 out per MTok up to 100k-token prompts ($0.50/$2.50 above); cache read $0.01/MTok; latency labelled "Fastest"; adaptive thinking default, default effort `medium`; new tokenizer ~30% more tokens than Haiku 4.5. Sonnet 5.5 $2/$10 "Fast". — [Models overview](https://platform.claude.com/docs/en/models/overview), [Haiku 5.5](https://platform.claude.com/docs/en/models/haiku-5-5/overview)
- Gemini: `gemini-3.5-flash-lite` $0.30/$2.50, `gemini-3.1-flash-lite` $0.25/$1.50, `gemini-2.5-flash-lite` $0.10/$0.40, `gemini-3.8-flash` and `3.6-flash` $0.75/$3.75 through 2026 then $1.50/$7.50. — [Gemini pricing](https://aistudio.google.com/docs/pricing)
- OpenAI: gpt-5-mini $0.25/$2.00, gpt-5-nano $0.05/$0.40, gpt-5.4 $2.50/$15; "Fast" tier ~2x price (gpt-5.4-mini $1.50/$9). — [OpenAI pricing](https://developers.openai.com/api/docs/pricing)
- Groq/Cerebras (secondary, mixed dates): gpt-oss-120b TTFT per Artificial Analysis ~0.71 s Cerebras vs ~1.2 s Groq (these appear to be long-input workloads); list price Groq $0.15/$0.60, Cerebras ~$0.35/$0.75; Groq reportedly deprecating Llama 3.3 70B / 3.1 8B. — [Artificial Analysis Groq](https://artificialanalysis.ai/providers/groq), [Artificial Analysis Cerebras](https://artificialanalysis.ai/providers/cerebras)

### Inferences
- LLM cost per minute is negligible (well under $0.01/min) for any of these with short prompts; model choice is driven by TTFT and Hungarian quality, not price.
- Sub-300 ms TTFT claims were not verified for any model; benchmark yourself from a EU region with the real prompt. Hungarian quality for Haiku 5.5 vs Gemini Flash-Lite not benchmarked in sources found.

### Gaps
- No primary TTFT numbers; no Hungarian LLM benchmark; Groq/Cerebras current model list and prices unverified.

## 6. Realistic end-to-end latency and all-in cost per minute

### Takeaway
No published end-to-end Hungarian measurement. My (inferred) floor budget from vendor figures: endpoint/final STT ~250-300 ms + LLM TTFT ~300-600 ms + TTS ~100-200 ms + telephony/network ~100-200 ms => roughly 0.8-1.3 s voice-to-voice; ~1.5 s if endpointing waits ~500+ ms of silence. Cost is dominated by TTS and platform fee.

### Cited Findings (component prices per minute of conversation, listening and speaking each about half)
- STT: Soniox $0.002; Deepgram Nova-3 $0.0048-0.0058; Speechmatics Linden-1 $0.005; ElevenLabs Scribe $0.0037; OpenAI live $0.017; Mistral $0.008. — sources above.
- TTS (per minute of agent speech): Gemini Lite TTS ~$0.009 (2026 only), Soniox ~$0.012, Inworld Flash ~$0.012, Inworld 2.0 ~$0.02, Deepgram Aura-2 ~$0.024 (Hungarian unconfirmed), Cartesia ~$0.03, ElevenLabs Flash ~$0.032, v3/v4 ~$0.064.
- Platform: Twilio ConversationRelay $0.07/min + Twilio voice leg (US local inbound $0.0085/min per a third-party page); Deepgram Voice Agent $0.075/min standard; Cartesia managed agent $0.03/min; ElevenAgents $0.08/min.

### Inferences
- Self-assembled with Soniox STT + Soniox TTS + Haiku 5.5: ~$0.002 + ~$0.006-0.012 (TTS only while agent speaks) + <$0.005 LLM = about $0.01-0.02/min plus telephony carrier (~$0.01/min) — an inference from the listed prices.
- With ElevenLabs Flash: about $0.0037 + ~$0.016-0.032 + LLM ~= $0.03-0.04/min plus carrier. ConversationRelay path adds $0.07/min platform (the relay price includes STT/TTS? Not verified; treat as likely bundled STT/TTS but confirm).

### Gaps
- Real measured voice-to-voice latency for Hungarian; carrier/SIP trunk per-minute prices for Hungary; whether ConversationRelay's $0.07 includes STT/TTS provider fees.

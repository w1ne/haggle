# Hosted voice-agent platforms for outbound Hungarian (+36) calls, as of 2026-12-04

Pages were fetched on or around 2026-12-04. Several fetches returned only a model-generated summary of a page, so quotes are as relayed by the fetch tool. Many items stay "unverified" because of the research budget. Evidence labels:
- **DOC** = vendor docs or API reference.
- **MKT** = marketing page or search snippet.
- **UNV** = unverified.

## 1. Which platforms explicitly list Hungarian for the live agent path (listen AND speak)?

### Takeaway
Only Retell AI (DOC) and ElevenLabs Agents (DOC via the help center and models page, with a docs contradiction) have a confirmed Hungarian listen-and-speak path. Ultravox lists Hungarian as a spoken language (DOC, a thin summary). Deepgram Voice Agent, AssemblyAI, Telnyx and Twilio ConversationRelay could not be confirmed for Hungarian. Synthflow lists Hungarian only when "Multiple languages" is off, with no per-component detail. Vapi, Bland, Cartesia, Hume, LiveKit and the enterprise vendors were not researched in time.

### Cited Findings
- **Retell AI, STT:** the language-support doc has a Hungarian (`hu-HU`) row for ASR with Deepgram, Azure and Soniox supported. AssemblyAI is not. Deepgram and Soniox support code-switching, and Azure is single-language only. — [Retell language support](https://docs.retellai.com/build/language-support.md)
- **Retell AI, TTS:** `hu-HU` row is supported by Retell Platform, MiniMax, Cartesia, Fish Audio, ElevenLabs and OpenAI, and not by Inworld. Quoted row: `| Hungarian | hu-HU | ✓ | ✓ | ✓ | | ✓ | ✓ | ✓ |`. — [Retell language support](https://docs.retellai.com/build/language-support.md)
- **Retell AI, ElevenLabs model detail:** `eleven_multilingual_v2` is "Same as `eleven_flash_v2_5` above, minus Hungarian, Norwegian, and Vietnamese". Hungarian is available on `eleven_flash_v2_5` and `eleven_v3`. — [Retell language support](https://docs.retellai.com/build/language-support.md)
- **Retell AI, API enum:** the create-phone-call reference lists `hu-HU` among the agent `language` locales. — [Retell create-phone-call](https://docs.retellai.com/api-references/create-phone-call)
- **Retell AI, marketing:** it has a Hungarian landing page, which is MKT only. — [Retell Hungarian page](https://www.retellai.com/languages-ai/hungarian-ai)
- **ElevenLabs Agents, TTS models:** the models page says Flash v2.5 covers all `eleven_multilingual_v2` languages plus hu, no and vi, 32 languages in total. — [ElevenLabs models](https://elevenlabs.io/docs/models). I only saw this through a search summary, not a full page read.
- **ElevenLabs Agents, help center:** per the search summary, "all the languages supported by Flash v2.5 and Turbo v2.5 models can be used with ElevenLabs Agents". — [help center](https://help.elevenlabs.io/hc/en-us/articles/29298127196945-Which-languages-can-I-use-with-ElevenAgents). My direct fetch of this page returned 403, so this is a search snippet only.
- **ElevenLabs Agents, docs language page:** it says "configure the agent to support 31 languages". It does not name Hungarian or the ASR. It says additional languages switch the agent to "the v2.5 Multilingual model" and English always uses v2. This conflicts with the models page, because eleven_multilingual_v2 excludes Hungarian. — [Agents language doc](https://elevenlabs.io/docs/agents-platform/customization/language). The page the search result pointed to for the full list returned 403.
- **ElevenLabs Agents, voice quality:** the docs advise selecting voices trained in the target language. A third-party Deepgram blog says default voices carry English pronunciation into other languages (secondary source). Flash v2.5 has text normalization disabled, so phone numbers may be read badly. — [Deepgram blog](https://deepgram.com/blog/elevenlabs-languages-vs-accents-support)
- **Ultravox:** Hungarian is "one of the 26 spoken languages the platform supports". STT/TTS providers for it are not stated. — [Ultravox overview](https://docs.ultravox.ai/overview)
- **Synthflow:** Hungarian appears in the list under "With Multiple languages turned off". Deepgram on Synthflow supports only 10 languages (en, es, fr, de, hi, ru, pt, ja, it, nl), so Hungarian is not in Deepgram there. "Synthflow STT supports up to 60 languages" but they are not named. Voice support for Hungarian is not stated. — [Synthflow languages](https://docs.synthflow.ai/about-supported-languages.md). A 2026 third-party blog claims 30+ native TTS languages including Hungarian (MKT, secondary). — [netpartners](https://netpartners.marketing/ai-voice-agent-platforms-2026-synthflow-bland-air-retell-comparison/)
- **Deepgram Voice Agent:** Hungarian STT exists in Deepgram's REST/streaming product (`language=hu`). Flux Multilingual covers 10 languages and Hungarian is not among them. The page says Flux TTS works "in English and 41 other languages" without naming them, so Hungarian TTS is UNV. — [Deepgram multilingual voice agent](https://developers.deepgram.com/docs/multilingual-voice-agent); [Hungarian STT page](https://deepgram.com/product/speech-to-text/hungarian)
- **AssemblyAI Voice Agent API:** the supported-languages page does not mention Hungarian in input, output or "coming soon". Input and output cover different sets. — [AssemblyAI](https://www.assemblyai.com/docs/voice-agents/voice-agent-api/supported-languages.md)
- **Twilio ConversationRelay:**
  - TTS providers are Google, Amazon and ElevenLabs. STT providers are Google and Deepgram. — [Twilio ConversationRelay](https://twilio.com/docs/voice/twiml/connect/conversationrelay)
  - The page has no language list. It defers to the provider docs.
  - Hu-HU is UNV. Google and ElevenLabs Flash v2.5 plausibly cover it, but I did not confirm that on a Twilio page.
- **Telnyx Voice AI Assistants:** Telnyx says 29 languages and does not list Hungarian. Flux on Telnyx has 10 languages. Hungarian is UNV. — [Telnyx quickstart](https://developers.telnyx.com/docs/voice/conversational-ai/quickstart); [Telnyx voice AI](https://telnyx.com/voice-ai)
- **Vapi:** the multilingual doc gives only provider totals and names no Hungarian. Azure TTS has "140+ languages", ElevenLabs "30+", and Vapi's STT list includes Deepgram, Google, Azure, Gladia, Speechmatics, Whisper and AssemblyAI. Vapi lets you pick the STT/TTS provider, so Hungarian is reachable via Azure/Google/Deepgram-hu/ElevenLabs Flash v2.5, but that combination is not explicitly confirmed on a Vapi page. — [Vapi multilingual](https://docs.vapi.ai/customization/multilingual). An old Vapi forum thread said ElevenLabs lacked Hungarian and may be outdated. — [Vapi forum](https://support.vapi.ai/t/22302147/support-for-hungarian-language)
- **Soniox** is a separate STT with a Hungarian page (MKT). Telnyx and Retell integrate it. — [Soniox Hungarian](https://soniox.com/speech-to-text/use-cases/voice-agents/hungarian)

### Inferences
- Retell is the only platform where I found a per-language, per-provider table that includes Hungarian for both ASR and TTS. That makes it the lowest-risk pick for a hackathon.
- Any ElevenLabs-voice path must use Flash v2.5 or v3, not multilingual_v2. Check that the ElevenLabs Agents dashboard accepts Hungarian, because the docs language page names no languages.
- Deepgram Flux (the fast turn-taking model) does not cover Hungarian. Platforms that route STT through Flux, such as Twilio, Telnyx and Synthflow-Deepgram, need Nova-3 or Google for Hungarian instead.

### Gaps
- Bland, Cartesia (Line), Hume EVI, LiveKit Cloud agents, PolyAI, Cognigy and Parloa were not fetched. Each is UNV for Hungarian.
- The ElevenLabs Agents docs language page did not name Hungarian or the ASR. The ElevenLabs ASR inside agents is not documented in anything I read, and the search snippet was the only Hungarian evidence for Agents.
- The Vapi, Twilio and Telnyx language pages were not opened at the per-language level.

## 2. Pricing (USD per minute), free credits, worked example

### Takeaway
List prices without LLM run from about $0.06 (Telnyx) to about $0.13 (ElevenLabs plus LLM). For a 3-minute call, Retell is about $0.33 and ElevenLabs about $0.30 or more. Each vendor bills telephony and LLM differently, so compare all-in numbers, not the headline platform fee.

### Cited Findings
- **ElevenLabs Agents:**
  - $0.080/min for every plan after the included quota, with burst at $0.160/min above the concurrency limit. — [ElevenLabs agents pricing](https://elevenlabs.io/pricing/agents)
  - Included minutes: Free 15, Starter 75, Creator 275, Pro 1,238, Scale 3,738, Business 12,375.
  - "LLM fees are billed separately from call minutes, vary by model and are deducted from your credits." Telephony is "billed at cost with no ElevenLabs markup."
  - Silence billing is not covered on the page.
- **Retell AI:**
  - Pay-as-you-go shows "$0.07-$0.31 / min". The example is $0.11/min, made of LLM $0.04, voice infra $0.055, TTS $0.015, telephony $0.00. — [Retell pricing](https://www.retellai.com/pricing)
  - Voice infra is $0.055/min.
  - TTS is $0.015/min for Platform, MiniMax, Fish, Cartesia and OpenAI voices. ElevenLabs TTS is $0.040/min (Flash) up to $0.10/min (v3 and v4).
  - LLM per minute: GPT-5 nano $0.0016, GPT-5 mini $0.008, GPT-5 $0.04, Gemini 3.0 Flash $0.016.
  - Telephony is $0.015/min on listed countries (US via Twilio). SIP trunking and custom telephony are $0 on Retell's side.
  - Billing is per second and silence is billed. Failed calls are not billed. Concurrency is 20 free.
  - Free credits: "$10 in free credits".
- **Vapi:** $0.05/min hosting fee, with STT $0.0095-0.0099, LLM $0.0077-0.0452 and ElevenLabs voice $0.0146-0.0238 per min. Page estimate is "$82–$129/mo" per 1,000 min, so about $0.08-0.13/min before telephony. Free: "$5 free credits". — [Vapi pricing](https://vapi.ai/pricing)
- **Telnyx:** voice engine (orchestration, STT and TTS) $0.05/min with LLM tokens extra. Outbound SIP from $0.005/min (US), plus a $0.002/min Voice API fee. Telnyx says a realistic agent is about $0.06/min. The Hungary (+36) rate was not found. — [Telnyx pricing search result](https://telnyx.com/pricing/voice-ai-agents)

### Worked examples (3-minute call to a +36 number; telephony excluded unless stated)
- ElevenLabs: 3 × $0.08 = $0.24, plus LLM (not quantified on the page). After the 15 free minutes, this is the real price.
- Retell with Hungarian-capable Platform/Cartesia TTS (hu supported) and GPT-5 mini: voice infra $0.055 + TTS $0.015 + LLM $0.008 = $0.078/min, so $0.234 for 3 min. Add Twilio telephony at $0.015/min only if the +36 destination is covered (not verified), for $0.093/min and $0.279 per call. Retell with ElevenLabs Flash: $0.055 + $0.040 + $0.008 = $0.103/min, so $0.309 for 3 min.
- Vapi: $0.05 + about $0.0097 STT + about $0.0452 LLM + about $0.02 voice = about $0.125/min, so about $0.375 for 3 min. Telephony is extra.

### Inferences
- The Retell figures are my arithmetic from the published component rates. They are not a published all-in price. The +36 telephony rate on Retell's own Twilio number was not verified.
- Telnyx is cheapest on paper (about $0.06 claimed) but Hungarian is unconfirmed there.

### Gaps
- Pricing for Synthflow, Bland, Ultravox, Twilio ConversationRelay, Deepgram, Cartesia and LiveKit was not retrieved.
- ElevenLabs LLM per-minute pass-through rates were not retrieved.
- +36 destination rates for any carrier were not found.

## 3. Outbound API, transcript endpoint, SDK, caller ID

### Takeaway
ElevenLabs, Retell and Vapi each have a one-call outbound REST endpoint. A caller ID must be a number you own or import on each platform. Whether +36 destinations work out of the box was not verified for any vendor.

### Cited Findings
- **ElevenLabs Twilio outbound:** `POST https://api.elevenlabs.io/v1/convai/twilio/outbound-call`. Required body fields are `agent_id`, `agent_phone_number_id` and `to_number`. Optional: `conversation_initiation_client_data.dynamic_variables`. Response: `success`, `message`, `conversation_id`, `callSid`. — [ElevenLabs outbound call](https://elevenlabs.io/docs/api-reference/twilio/outbound-call). The page names no SIP trunk endpoint, so the SIP-trunk outbound variant is UNV. Regional hosts exist (`api.eu.residency.elevenlabs.io` and others).
- **ElevenLabs transcript:** `GET https://api.elevenlabs.io/v1/convai/conversations/{conversation_id}`. The response has `status` (`initiated`, `in-progress`, `processing`, `done`, `failed`) and `transcript[]` with `role`, `time_in_call_secs`, `message`. — [ElevenLabs get conversation](https://elevenlabs.io/docs/api-reference/conversations/get). Poll until `done`.
- **Retell outbound:** `POST https://api.retellai.com/v2/create-phone-call`. Required fields are `from_number` and `to_number`, both E.164. The doc says the from number "Must be a number purchased from Retell or imported to Retell." The agent language is set through `agent_override.agent.language`, and agent selection is via `override_agent_id`, which I did not confirm on the page. — [Retell create-phone-call](https://docs.retellai.com/api-references/create-phone-call)
- **Retell transcript:** `GET /v2/get-call/{call_id}` returns `transcript` (plain text) and `transcript_object` (utterances with timestamps), "Available after call ends". The `call_analyzed` webhook delivers analysis data. — [Retell get-call](https://docs.retellai.com/api-references/get-call)
- **Vapi outbound:** `POST https://api.vapi.ai/call` with `Authorization: Bearer <token>`. The fields are `assistantId` (or inline `assistant`), `phoneNumberId` (or `phoneNumber`), and `customer.number`. All are optional in the schema. Response is 201 with the Call object. — [Vapi create call](https://docs.vapi.ai/api-reference/calls/create). The transcript endpoint (`GET /call/{id}`, field `artifact.transcript`) comes from memory and is UNV.
- **Node/TypeScript SDKs:** I did not verify official SDKs on any vendor page. All three REST APIs above work from plain `fetch`.
- **Caller ID:**
  - Retell requires a purchased or imported number.
  - ElevenLabs requires an imported Twilio or SIP-trunk number (`agent_phone_number_id`).
  - Vapi requires a Vapi, Twilio, Telnyx or imported number.
  - Whether any of them can show a Hungarian caller ID was not found.

### Inferences
- A Twilio number with international-calling permission to Hungary (Geo Permissions) is the likely common denominator for caller ID. I did not verify this, and Hungarian regulatory number rules were out of scope.
- ElevenLabs gives the shortest path to a call (3 fields, Twilio number import) if Hungarian works in the dashboard. Retell is the shortest if you want the documented Hungarian ASR/TTS table.

### Gaps
- Batch calling, Synthflow, Bland, Ultravox, Telnyx, Twilio and Cartesia call endpoints were not retrieved.
- Latency: no published or measured Hungarian-specific latency figure was found for any platform. Do not treat any claim as verified.
- Setup-time estimates are my judgment, not sourced. Retell or ElevenLabs with Twilio is plausible in a few hours.

## 4. Lowest verified latency and cost for Hungarian

### Takeaway
Nothing can be called the verified-lowest latency, because no vendor page I read gave Hungarian latency figures. On cost, Retell with a Hungarian-listed Platform/Cartesia voice (about $0.08-0.09/min before +36 telephony) and ElevenLabs ($0.08/min plus LLM) are the best-documented options.

### Inferences
- ElevenLabs Flash v2.5 targets low latency, but I did not retrieve any figure.
- Retell's Hungarian TTS/ASR combos rely on Deepgram, which is Nova-3 not Flux, so turn detection is slower than the English path. This is inference and unmeasured.

### Gaps
- The recommended test is to place one real call on Retell (hu-HU, Platform voice, Deepgram) and one on ElevenLabs (Flash v2.5), then time the end-of-user-speech to first-agent-audio delay. No independent Hungarian benchmark was found.

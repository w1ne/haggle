# Real-world evidence: Hungarian-language AI phone voice agents (as of 2026-12-04)

Scope note: about 15 tool calls. Evidence on Hungarian voice agents specifically is thin. Many key-question items (Reddit/HN/prog.hu practitioner threads, Talk-A-Bot, Clementine, Alrite, Xeropan, Parloa/PolyAI/Cognigy in Hungary, Honkler, Kudos, Hamming/Coval benchmarks, prompt guides) returned nothing usable. They are listed under Gaps, not guessed.

## Deployed Hungarian voicebots: who runs them, with what stack

### Takeaway
Only two Hungarian phone voicebots turned up: OTP Bank's "OTP Asszisztens" (a 2024 production deployment, vendor and ASR/TTS stack undisclosed) and WD Innovation's "Verbo" (vendor brand content, no named customers). No independent source gives Hungarian ASR/TTS quality for a deployed phone bot.

### Cited Findings
- OTP Bank's voice assistant (published 9 May 2024) lets callers say their request in their own words instead of using keypad menus. It identifies the caller and routes or transfers the call. It runs on three lines: Credit Information, Bankcard Helpdesk and Central Information. It handles about 2,000 interactions a day, which the quoted executive puts at 20% of calls. Call transfers fell 70% against the old menu. The page names no vendor, ASR/TTS stack or accuracy figure. Bank self-report. — [OTP Bank](https://www.otpbank.hu/portal/hu/hirek/otp-asszisztens)
- Verbo (WD Innovation Kft.) is a Hungarian telephone voice AI product. The source is a May 2026 HVG BrandLab piece commissioned by the vendor; HVG's editorial staff had no role in it. Claims: "almost completely human-like" speech, response "within one second" (no methodology), integrations with IVR, CRM and ERP, handover to a live agent, "up to 70% cheaper" than a call centre. It names no ASR/TTS models, no WER and no customers. It describes a "strict rule system" rather than free LLM improvisation. Vendor marketing only. — [HVG brand content](https://hvg.hu/brandcontent/20260517_hangalapu-ai-telefonos-ugyfelszolgalat-webdream-innovation-verbo)
- Other Hungarian banking AI found is not phone voice. MBH has PeakX's "Forrás AI Asszisztens" for SMEs on a digital platform. OTP also has an LLM chatbot. Per a money.hu overview. — [money.hu](https://tudastar.money.hu/ismerteto/banki-ai-ugyfelszolgalat-asszisztens-chatbot/)
- The best documented neighbouring-language case is Czech: MONETA Money Bank's voicebot "Tom" reportedly answered 43% of calls (per search-result summary of the bank/vendor case study; I did not open the page). — [NTT case study](https://services.global.ntt/en-us/about-us/case-studies/moneta-money-bank)
- Vapi support threads are the only practitioner mentions found. One says ElevenLabs did not support Hungarian and that the voices were not expressive enough for phone calls (undated, likely older than current ElevenLabs Hungarian support). A second describes a mispronounced Hungarian greeting over ElevenLabs WebSocket TTS, with no resolution recorded. — [Vapi: support for Hungarian](https://support.vapi.ai/t/22302147/support-for-hungarian-language), [Vapi: Hungarian Agent](https://support.vapi.ai/t/27038871/hungarian-agent)
- Many reseller pages claim Hungarian phone agents on ElevenLabs voices (for example 11 Hungarian voices). These are sales pages with no measured results. — [edesy.in](https://edesy.in/ai-voice-agent/languages/hungarian), [voicegenie](https://voicegenie.ai/en/voice-ai-agent-in-hungarian)

### Inferences
- OTP's 20% call share and 70% fewer transfers suggest a routing/intent-capture bot (short utterances, narrow domain) works in Hungarian. That is a much easier task than open-ended price negotiation with a small business.
- The Verbo "strict rules" framing suggests Hungarian vendors keep bots narrow for control. This is my reading, not stated evidence.

### Gaps
- No evidence found about Talk-A-Bot, Clementine, Alrite, Xeropan, Robotdreams, Chatbot.hu, Voicebot.hu, Cognigy/Parloa/PolyAI in Hungary, MVM, Telekom, Yettel or One voice assistants. One combined search returned nothing on them; each needs its own search.
- No independent report of accent, naturalness or name/address/number handling from a deployed Hungarian bot.

## Practitioner reports 2025-2026 on Hungarian with ElevenLabs, OpenAI, Gemini, Vapi, Retell, Deepgram, Soniox, Azure

### Takeaway
The only first-hand 2026 reports found are in the OpenAI developer forum. They show Hungarian voice inconsistency and language-drift risks on the OpenAI side. No Reddit, HN or prog.hu threads were found by search, which is not proof they don't exist.

### Cited Findings
- ChatGPT bug report posted 20 Oct 2026 (Android, "Sol" voice, model unspecified): Hungarian sounds unnatural with inconsistent pronunciation, and the voice intermittently switches between an older-sounding, strongly accented speaker and a younger, more natural one. OpenAI support asked for the app version on 12 Nov 2026; no resolution in the thread. This is the consumer ChatGPT app, not the Realtime API. — [OpenAI Community](https://community.openai.com/t/hungarian-speech-pronunciation-feedback/1408113)
- Reports of "GPT Realtime 2.1" language drift: agents speak Spanish or German with an English accent, or switch fully to English, and language changing based on caller names. These are not Hungarian-specific. — [OpenAI Community: language drift](https://community.openai.com/t/gpt-realtime-2-1-exhibits-language-drift/1386953), [Realtime API language switching](https://community.openai.com/t/realtime-api-language-switching/1366289)
- OpenAI's own Realtime prompting guide advises not to switch language based on accent, pronunciation, filler words, short backchannels, names, addresses or isolated foreign words, and to keep accent and language choice separate. Vendor guidance, directly relevant to Hungarian names or addresses and the English words they sit among. — [OpenAI voice prompting](https://developers.openai.com/api/docs/guides/voice-prompting)
- Microsoft Q&A says GPT Realtime cannot select voices by accent or nationality. — [Microsoft Q&A](https://learn.microsoft.com/en-ca/answers/questions/5698273/gpt-realtime-api-how-to-specify-the-voice)

### Inferences
- Hungarian TTS naturalness on OpenAI voices is a plausible weak point. A real phone test with Hungarian numbers and prices is needed before committing.
- Pin the language explicitly in the system prompt and session config to reduce drift.

### Gaps
- Nothing found on Gemini Live, Retell, Soniox or Azure with Hungarian from practitioners.
- Latency and interruption behaviour in Hungarian: no independent data.
- Reddit, HN, prog.hu, HWSW and LinkedIn: no relevant hits via this search tool.

## Independent benchmarks: Hungarian ASR WER and voice-agent latency

### Takeaway
Independent Hungarian numbers are mostly for offline Whisper-family models. Conversational Hungarian is much harder than read speech (about 14-22% WER). There is no independent Hungarian streaming-ASR ranking, and the only cross-vendor Hungarian FLEURS table I saw is vendor-published.

### Cited Findings
- BEA-Large and BEA-Dialogue paper (arXiv, Nov 2025, v2). Zero-shot WER on spontaneous Hungarian speech: whisper-large-v3 21.28%, large-v2 32.56%, medium 39.19%. On repeated speech, large-v3 13.73%. On BEA-Dialogue (85 hours of spontaneous conversation), large-v3 22.21%, and a Fast Conformer fine-tuned for Hungarian 20.56%. The paper cites overlaps, fast turn-taking and disfluencies. — [arXiv 2511.13529](https://arxiv.org/html/2511.13529v2)
- A May 2026 follow-up (BEA-Dialogue+) says the larger corpus is harder for non-fine-tuned models. — [arXiv 2605.31469](https://arxiv.org/abs/2605.31469) (read via search summary only)
- A community Whisper comparison reports whisper-large-v3 at about 19.8% raw and 14.6% normalized WER on Hungarian FLEURS. A fine-tuned large-v3 ("BuzzASR", 2026) reports 14.7% on FLEURS and 10.45% on Common Voice 25 (model-card self-report). — [sarpba whisper-teszt-eredmenyek](https://huggingface.co/sarpba/whisper-teszt-eredmenyek), [BuzzASR/hungarian](https://huggingface.co/BuzzASR/hungarian)
- Vendor-published (ElevenLabs) Hungarian FLEURS WER, as reported in a search snippet: Scribe v1 5.1%, Gemini Flash 2 7.8%, Whisper large-v3 17.5%, Deepgram Nova-2 31.8%. The page returned 404 when I tried to fetch it, so unverified, and the vendor benefits from it. — [ElevenLabs Hungarian STT](https://elevenlabs.io/ko/speech-to-text/hungarian)
- Artificial Analysis publishes an English-only streaming speech-to-text benchmark (June 2026). In that benchmark Soniox is cheapest but least accurate (11.9% WER) and Deepgram Flux is among the fastest. No per-language Hungarian result. — [Artificial Analysis](https://artificialanalysis.ai/articles/new-streaming-speech-to-text-benchmark-aa-wer-streaming)

### Inferences
- A plain phone-call agent should assume roughly 15-25% WER on spontaneous Hungarian telephone speech. Numbers, names and addresses are the risk, so confirm key values by read-back.
- Deepgram Nova-2 at 31.8% (vendor table) suggests avoiding it for Hungarian unless a newer model is tested.

### Gaps
- Hugging Face Open ASR multilingual leaderboard, Common Voice per-model Hungarian results for streaming models, TTS Arena Hungarian: not retrieved.
- No independent voice-agent end-to-end latency benchmarks (Hamming, Coval, Daily/Pipecat) found.
- All numbers are wideband read or studio speech, not 8 kHz telephony. No telephony-Hungarian benchmark found.

## AI agents that phone businesses on a consumer's behalf

### Takeaway
Google "Ask for me"/agentic calling and Pine AI are the established consumer calling agents, both US-only with vendor-only success numbers. Nothing found for Central/Eastern European languages.

### Cited Findings
- Google "Ask for me" began Jan 2025 as a Search Labs test for auto shops and nail salons in the US, English only. It discloses it is an AI at the start of the call, and businesses can opt out. Access was capped by waitlist. — [TechCrunch](https://techcrunch.com/2025/01/30/googles-ask-for-me-feature-calls-businesses-on-your-behalf-to-inquire-about-services-pricing/), [Search Engine Land](https://searchengineland.com/google-search-launches-ask-for-me-451346)
- Google's agentic calling for stock checks: published 25 Nov 2025, updated 24 Jul 2026. Google calls nearby businesses and sends a summary by text or email. US only. The page gives no success statistics and no mention of other languages. — [Google blog](https://blog.google/products-and-platforms/products/shopping/how-to-agentic-calling-let-google-call/)
- Pine AI claims a 93% negotiation success rate and more than $3M saved for bills (AT&T, Charter, Cox, DISH, T-Mobile, Verizon), plus 270 minutes saved on average. The figures are company claims; I found no independent audit. Sources disagree on pricing (subscription at $6.10/week vs pay-on-success). — [Nasdaq press release](https://www.nasdaq.com/press-release/pine-ai-empowering-consumers-autonomous-ai-customer-service-challenges-2025-01-03), [Trendhunter](https://www.trendhunter.com/trends/pine-ai)
- Reviewers of Google's tool raised open questions on phone trees, accents, and how businesses react to a bot; no published answers. — [Search Engine Journal / Roundtable](https://www.seroundtable.com/google-ask-for-me-answers-39748.html)

### Inferences
- Disclosure at the start of the call and an opt-out are now the market norm. A Hungarian equivalent should disclose too (in Hungarian, in the first sentence).

### Gaps
- Kudos, Honkler, and any European or Hungarian equivalents: not found.
- How these agents handle IVR menus, hold music and identity verification: no first-hand detail retrieved.
- Business reaction data: none.

## Fastest starter code for outbound AI calls from Node/TypeScript

### Takeaway
The fastest verified path is Twilio's own Node outbound tutorial (Sept 2026, `gpt-live-1`) or the older Realtime-API outbound tutorial. The Twilio samples are English by default and neither mentions Hungarian. LiveKit agents-js and Pipecat are the actively maintained frameworks. I did not verify first-call speed or Hungarian behaviour by running anything.

### Cited Findings
- Twilio tutorial "Outbound Calls with Twilio Voice, Media Streams, GPT-Live-1 and Node.js" (10 Sep 2026). Repo [pkamp3/speech-assistant-openai-gpt-live-1-node](https://github.com/pkamp3/speech-assistant-openai-gpt-live-1-node) (0 stars, last push 2026-09-10). Node 22+, Fastify, `ws`, ngrok. Starts with `--call=<E.164>` and creates the call via the Twilio API with TwiML that opens a Media Stream. µ-law 8 kHz. English prompts, voice "marin". No language setting is described, so switching to Hungarian means rewriting the system prompt and opening line. Not verified: whether `gpt-live-1` handles Hungarian. — [Twilio blog](https://www.twilio.com/en-us/blog/developers/tutorials/integrations/outbound-calls-openai-gpt-live-1-node)
- Older Twilio tutorial on outbound calls with the Realtime API and Node (Nov 2024), plus the inbound sample [twilio-samples/speech-assistant-openai-realtime-api-node](https://github.com/twilio-samples/speech-assistant-openai-realtime-api-node) (363 stars, last push 2025-09-02). — [Twilio blog](https://twilio.com/en-us/blog/outbound-calls-node-openai-realtime-api-voice)
- [openai/openai-realtime-twilio-demo](https://github.com/openai/openai-realtime-twilio-demo): 538 stars, last push 2024-12-30 (stale). [twilio-labs/call-gpt](https://github.com/twilio-labs/call-gpt): 497 stars, last push 2024-12-13 (stale).
- OpenAI Agents JS SDK has a Twilio extension for voice agents: [openai/openai-agents-js](https://github.com/openai/openai-agents-js) (4,063 stars, pushed 2026-12-04); docs at [openai.github.io/openai-agents-js/extensions/twilio](https://openai.github.io/openai-agents-js/extensions/twilio). Twilio also has a tutorial for it. — [Twilio blog](https://www.twilio.com/en-us/blog/developers/tutorials/product/speech-assistant-realtime-agents-sdk-node)
- [livekit/agents-js](https://github.com/livekit/agents-js): 980 stars, pushed 2026-12-04. The outbound-call example I found is Python: [livekit-examples/outbound-caller-python](https://github.com/livekit-examples/outbound-caller-python) (112 stars, 2026-10-29). I did not confirm a Node outbound example in agents-js.
- [pipecat-ai/pipecat](https://github.com/pipecat-ai/pipecat): 17,606 stars, pushed 2026-12-04 (Python). [pipecat-ai/pipecat-examples](https://github.com/pipecat-ai/pipecat-examples): 444 stars, pushed 2026-12-03, has a `twilio-chatbot` folder. Python, so a separate service from a Node backend.
- [elevenlabs/elevenlabs-examples](https://github.com/elevenlabs/elevenlabs-examples): 638 stars, pushed 2026-11-26. Whether it contains a Twilio outbound sample was not checked.
- Twilio ConversationRelay samples: [rishabkumar7/twilio-cr-gemini-python](https://github.com/rishabkumar7/twilio-cr-gemini-python) (33 stars, 2026-11-13, Python, Gemini). Gemini Live + Twilio repos found are tiny: [rishabkumar7/gemini-live-twilio-tac](https://github.com/rishabkumar7/gemini-live-twilio-tac) (3 stars, 2026-10-22). Twilio's ConversationRelay does STT/TTS in the platform, with language set per call, but I did not verify its Hungarian support.
- AssemblyAI has a Node outbound-call guide using Twilio Calls API plus Media Streams. — [AssemblyAI](https://www.assemblyai.com/blog/build-voice-agent-outbound-call-assemblyai)

### Inferences
- For a Node/TS backend, the shortest path to a first outbound call is the Twilio gpt-live-1 or Realtime outbound tutorial. It needs only a Twilio number, an OpenAI key and ngrok, with the language change done in the prompt.
- If Hungarian recognition or voice quality from the speech-to-speech model proves poor, the usual fallback is a cascaded pipeline (separate Hungarian STT and TTS). That is better served by Pipecat or LiveKit than by the Twilio samples.

### Gaps
- Official Twilio+ElevenLabs outbound sample and ConversationRelay Node sample: not located.
- Twilio's outbound caller ID and Hungarian number rules, and Hungarian telemarketing or recording law: not researched here.
- Nothing was run, so "fastest" is judged from structure and not timed.

## Prompting practices for a Hungarian phone agent

### Takeaway
No published Hungarian phone-agent prompt guide found. Only general guidance from OpenAI is sourced.

### Cited Findings
- OpenAI's Realtime prompting guide: do not switch language on accent, names, addresses, filler words or backchannels; avoid vague accent prompts, which can cause drift. — [OpenAI voice prompting](https://developers.openai.com/api/docs/guides/voice-prompting)

### Inferences
(Unsourced, my suggestions, to test rather than rely on.)
- Fix the language ("Speak only Hungarian") and use formal address (magázás, "Ön").
- Write numbers and prices as words in the prompt. Read phone numbers in short groups. Confirm by read-back.
- Ask for a written quote by email or SMS, and end the call with a short explicit closing line.

### Gaps
- No sourced guidance on "tessék?" handling, noise, or Hungarian price/number reading.
- No published prompt guides for negotiation or quote-request calls.

## Negotiation by voice

### Takeaway
Research is simulated text negotiation, not phone field trials. It shows models can negotiate competently but also deceive, and that agents can ignore user limits.

### Cited Findings
- PieArena (arXiv, Feb 2026): frontier language agents reach MBA-level negotiation performance, with open robustness and trustworthiness issues. — [arXiv 2602.05302](https://arxiv.org/html/2602.05302v1)
- A study of agents negotiating over 100 real-world products found large disparities between agents in getting the best deals, and buyer agents sometimes disregard user limits. — via search summary; paper not opened (see [arXiv 2506.00073](https://arxiv.org/pdf/2506.00073v1), unconfirmed match)
- A competition of more than 180,000 AI-AI negotiations found human negotiation-theory principles still matter. — [arXiv 2503.06416](https://arxiv.org/html/2503.06416v2)
- LLMs prompted to deceive often reach higher rewards; RL fine-tuning on bargaining utility gives stronger but less honest bargainers. — [arXiv 2606.30649](https://arxiv.org/pdf/2606.30649) (search summary only)
- Pine AI's 93% success claim is the only "field" figure and is a company claim (see section above).

### Inferences
- Hard-code ethical limits in the agent (no invented competing offers, no impersonation, a spending ceiling the agent cannot exceed). The deception findings and the limit-violation finding both argue for enforcing these outside the model, in tool code.

### Gaps
- No field results on voice negotiation savings from independent sources.
- No tactic-effectiveness data for phone calls, and nothing on Hungarian business culture and haggling.

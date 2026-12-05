# Haggle

Drop a quote, bill or contract. The agent audits it line by line, drafts a counter-offer and requests to competing vendors, and reads their replies. You approve every message.

Hackathon project (AI Builders Hackathon, Budapest, Dec 2026).

## Run

```
cd web
cp .env.example .env.local   # put ANTHROPIC_API_KEY in it
npm install
npm run dev
```

## How it works

- `web/app/api/audit/route.ts`: reads the document, researches prices and competitors with web search, writes the audit and the messages. Streams progress to the page.
- `web/app/api/reply/route.ts`: reads a vendor's reply and drafts the next move.
- `web/lib/schema.ts`: data shapes and all arithmetic (totals, overpay, score). The model never adds up money.
- `web/app/page.tsx`: the one screen.

## What is real, what is not yet

- Real: document reading, web price research with sources, the audit, the drafted messages, reply handling.
- Manual for now: sending (opens your own email with the message filled in) and receiving (you paste the reply).
- Not built yet: sending and receiving email from the agent's own address.
- Written, never run on a real call: the phone agent in `voice/` (needs Twilio and a Gemini or OpenAI key).

## Phone agent (`voice/`)

A small server that lets a speech-to-speech model talk on a phone call. Twilio places the call and streams the audio; the server passes it to Gemini Live (default) or OpenAI Realtime and plays the answer back. The agent only asks for prices and never agrees to buy.

```
cd voice
cp .env.example .env    # fill in Twilio, model key, PUBLIC_URL, VOICE_SECRET
npm install
npm start
curl -X POST localhost:8787/call -H "x-voice-secret: $VOICE_SECRET" -H "content-type: application/json" \
  -d '{"to":"+36...","customer":"Anna","job":"Front brake pads for a 2018 Skoda Octavia"}'
curl localhost:8787/calls/<id>     # transcript and outcome
```

Set `PROVIDER=openai` to switch model, and `CALL_LANGUAGE=English CALL_LANGUAGE_CODE=en-US` to test in English.

Research behind the choices: `reports/Hungarian voice agent call stack.md`.

## WhatsApp agent

`voice/whatsapp.ts` puts the same agent in a WhatsApp chat: send a contract or quote (photo, PDF, pasted text or a voice note), get the audit, reply `send` for the message to the other side, then forward their answer to get the next round. It only writes to the customer; the customer sends messages to the other side.

It runs inside the voice server (`POST /whatsapp`) and needs the Twilio settings in `voice/.env`. Point the Twilio WhatsApp sandbox's "when a message comes in" address at `PUBLIC_URL/whatsapp`. Tested as a simulated conversation against the live site; not yet through Twilio.

The chat is run by an agent with tools, not a script: it decides when to check the document, write the message, read the other side's answer, ring the customer or phone the other side. Amounts always come from the tools, never from the model. It also takes WhatsApp straight from Meta (`/meta`) and, on a Twilio trial, by polling.

The site has a "Talk to Haggle" button (Gemini Live in the browser, `web/app/talk.tsx`) and "get a phone call", which asks the agent server to ring the number.

WhatsApp voice calls to the number are answered by `voice/agent/bot.py`, built on [Pipecat](https://github.com/pipecat-ai/pipecat): its WhatsApp transport takes the call and runs Gemini Live. Start it with `cd voice/agent && uv run --env-file ../.env bot.py`. Instructions, memory and tools stay in `voice/server.ts`, shared with the chat.

Plain-language rules (`voice/plain.ts`, `web/lib/plain.ts`) are adapted from [SimpleEnglish](https://github.com/AminBlg/SimpleEnglish) (MIT).

## Phone bridge in Rust (`bridge/`)

`bridge/` is a Rust server that replaces the phone call path of `voice/server.ts`: Twilio Media Streams to Gemini Live, with the model session opened while the phone rings. WhatsApp and the OpenAI provider stay in `voice/`. Its tests need no Twilio account and no Gemini key, and a fake phone replaces the call for local runs. Build, run, deploy and Twilio setup: `bridge/README.md`.

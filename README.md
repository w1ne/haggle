# Haggle

An AI agent that negotiates contracts and quotes for you. Call it or message it on WhatsApp, send the document before you sign or pay, and it finds what each clause really costs, writes the messages to the other side, and reads their answers. You approve every message.

Hackathon project (AI Builders Hackathon, Budapest, Dec 2026).

- Website: https://haggle.shylenkoa.workers.dev
- WhatsApp: +1 555 653 0920 (Meta test number, only for phones on its allowed list)

## Architecture

```mermaid
flowchart LR
  user([Customer])
  subgraph Cloudflare
    web[web/ Next.js site<br/>document check, reply review,<br/>Talk to Haggle]
  end
  subgraph Server[Always-on server, Docker]
    srv[voice/server.ts<br/>chat agent, memory, tools]
    bot[voice/agent/bot.py<br/>Pipecat voice agent]
  end
  meta[Meta WhatsApp Cloud API]
  twilio[Twilio phone line]
  bridge[bridge/ haggle-bridge<br/>Rust phone bridge,<br/>not deployed yet]
  flash[Gemini Flash<br/>text, search, documents]
  live[Gemini Live<br/>speech]

  user -- browser --> web
  user -- WhatsApp chat and call --> meta
  user -. phone call .-> twilio
  meta -- webhook /meta --> srv
  srv -- call events --> bot
  bot -- brief and tool calls --> srv
  bot <-- call audio, WebRTC --> meta
  twilio -. audio .-> srv
  twilio -. audio .-> bridge
  bridge -.-> live
  srv -- /api/audit, /api/reply --> web
  web --> flash
  srv --> flash
  bot --> live
  web -- voice in the browser --> live
```

There are four ways in, and one agent behind them.

| Way in | Path |
|---|---|
| Website | The page posts the document to `/api/audit`. The result streams back as it is found. |
| WhatsApp chat | Meta posts each message to `voice/server.ts` (`/meta`). An agent with tools decides what to do and answers in the chat. |
| WhatsApp call | Meta posts the caller's WebRTC offer. The server forwards it to `voice/agent/bot.py`, which answers the call and runs Gemini Live. |
| Phone call | Twilio streams the call to `voice/server.ts` (or to the Rust bridge in `bridge/`). Waiting for a phone number. |

### The parts

- `web/`: the site, on Cloudflare Workers.
  - `app/api/audit/route.ts`: three steps on Gemini Flash. Read the document into a fixed shape, research prices and law with Google Search, then write the verdicts and the messages.
  - `app/api/reply/route.ts`: reads the other side's answer and writes the next move.
  - `app/api/voice/route.ts` and `app/talk.tsx`: "Talk to Haggle". The server hands the browser a single-use pass, and the browser talks to Gemini Live directly.
  - `lib/schema.ts`: the data shapes and all arithmetic. The model never adds up money.
- `voice/server.ts` and `voice/whatsapp.ts`: the chat agent.
  - A tool loop on Gemini Flash. Tools: `check_document`, `message_for_other_side`, `read_their_reply`, `remember`, `call_customer`, `call_other_side`.
  - `check_document` and `read_their_reply` call the website's routes, so chat and site give the same result.
  - One conversation and one memory for each phone number, kept in a file on a Docker volume.
- `voice/agent/bot.py`: the voice agent, built on [Pipecat](https://github.com/pipecat-ai/pipecat).
  - Pipecat's WhatsApp transport answers the call and carries the audio. Gemini Live listens and speaks.
  - It holds no logic of its own. At the start of a call it asks the server for the caller's brief (instructions, memory, document findings). It passes every tool call back to the server.
  - It opens in Hungarian for +36 numbers and in English for others, then follows the caller.
  - It also places calls on WhatsApp (`/dial`): the server first asks the other side "may Haggle call you?", and rings them when they tap allow. Meta permits that request only after they wrote to the number in the last 24 hours.
- Phone line: with a SIP account (`SIP_USER`, `SIP_PASSWORD`, Zadarma by default) the same voice agent answers calls to the number and places calls from it, through Pipecat's SIP transport. The agent then rings the other side on the phone instead of asking on WhatsApp.
- `bridge/`: a Rust phone bridge between Twilio and Gemini Live, with the model session opened while the phone rings. See `bridge/README.md`.
- `voice/plain.ts`, `web/lib/plain.ts`: plain-language rules for everything a customer reads or hears, adapted from [SimpleEnglish](https://github.com/AminBlg/SimpleEnglish) (MIT).

### Rules the agent keeps

- Amounts come from code and tool results, never from the model's own arithmetic.
- It writes to the customer. The customer sends messages to the other side.
- It says it is an AI at the start of every call.
- It gives information, not legal advice, and promises no result.

## Run

Website:

```
cd web
cp .env.example .env.local   # put GEMINI_API_KEY in it
npm install
npm run dev
```

Agent, on a server with a public address:

```
cd voice
cp .env.example .env         # Meta, Gemini and Twilio settings, PUBLIC_URL, VOICE_SECRET
docker compose up -d                    # images built from main by GitHub Actions
docker compose --profile caddy up -d    # also serve HTTPS with Caddy: set PUBLIC_HOST, needs free ports 80/443
```

Point the Meta app's webhook at `PUBLIC_URL/meta` and subscribe to `messages` and `calls`. Set the website's `VOICE_URL` secret to `PUBLIC_URL`.

Agent, on a laptop:

```
cd voice && npm install && npm start
cd voice/agent && uv run --env-file ../.env bot.py
```

Deploys need no access to the server. A push to `main` deploys the website and builds the agent images (`.github/workflows/agent.yml`). On the server a timer runs `voice/update.sh` every two minutes, which pulls new images and restarts what changed.

## What is real, what is not yet

- Real and tested: document reading, web research, the audit, the drafted messages, reply rounds, the chat agent with memory (simulated conversations), sending a WhatsApp message through Meta.
- Tested only against a stand-in for Meta: answering a WhatsApp call and placing one with Pipecat (the other end heard the agent speak).
- Not tested by a person yet: a real WhatsApp chat and call, "Talk to Haggle" with a real microphone.
- Waiting: phone calls. A Budapest number is ordered at Zadarma and waits for its document check; the SIP code is written but has not made a call yet.
- Manual: the customer forwards messages to the other side and pastes or forwards the answers.

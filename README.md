# Haggle

An AI agent that negotiates contracts and quotes for you. Call it or message it on WhatsApp, send the document before you sign or pay, and it finds what each clause really costs, writes the messages to the other side, and reads their answers. You approve every message.

Hackathon project (AI Builders Hackathon, Budapest, Dec 2026).

- Website: https://haggle.shylenkoa.workers.dev
- WhatsApp: +1 555 653 0920 (Meta test number, only for phones on its allowed list)

## Product direction (December 2026)

### Vision

Haggle is the agent that holds every contract a foreign resident has in the new country. It makes sure that the resident pays what a well-informed local pays.

The people who overpay most are not uninformed. They cannot make the call: the language is wrong, the rules are unfamiliar, and they do not know what a normal price is.

The start is narrow: one country, one language community, the top three telecom providers of that country, and only mobile and home internet contracts. The goal is to be the default answer in the groups of that community when someone asks how to deal with a provider.

What Haggle does:

1. The user uploads bills or contracts. Haggle gives a summary in the language of the user: the price, the end date, the cancellation deadline, and what other customers of that provider got.
2. Haggle contacts the provider in the local language when the user has the most leverage: before a renewal or after a price change. It writes first and calls if necessary. Before the first contact, the user signs a mandate (a written permission to act for the user).
3. The user approves each change before it binds. The user gets the transcript and the terms before and after.
4. If the provider does not move, Haggle switches the user to a different provider.

Why it gets better with each user: Haggle records each outcome per provider, so the lowest known price becomes more exact. Haggle puts the customers who renew in the same month into one request.

How it earns: a flat monthly fee, not a share of the savings. When a switch happens, Haggle adds a commission and shows it. Haggle shows the stay offer and the switch offer side by side.

How it spreads: community groups, relocation firms, and employers that hire people from other countries. Each win gives a receipt that the user can share.

Where it goes: telecom first. Then energy, insurance and bank fees. Then other language communities, then the next country. At the end, Haggle is the agent of record for the household: it holds the mandate and the calendar for each recurring contract.

What Haggle is not: a bill app for everyone, a medical-bill service, a US product, or a generic email assistant.

Weak points:

- Not verified: foreign residents overpay more than locals, and no one serves them in the first country.
- Not verified: the US market leader in bill negotiation moved to a flat fee in November 2026.
- Not chosen: the country and the language community. The voice agent now opens in Hungarian for +36 numbers.
- Durability is the weakest point. Free general assistants and providers that flatten their prices can both reduce what there is to win.

### Competitive research

| Benchmark | What to study | Our proposed advantage |
|---|---|---|
| [Pactum](https://pactum.com) | Supplier negotiations and commercial policies | Self-service for individuals and SMBs |
| [Nibble](https://nibbletechnology.com) | Quote challenges and measurable outcomes | Persistent email and voice cases |
| [Rocket Money](https://www.rocketmoney.com) | Bill negotiation and proactive discovery | Supplier quotes and multi-term negotiation |
| [Vertice](https://vertice.one) | Renewal negotiation | Beyond software procurement |
| [BargIQ](https://bargiq.com) | Personal negotiation workflows | Evidence-backed execution and follow-up |

These are research hypotheses, not verified competitive advantages. Review actual product demos, onboarding, pricing, channels, approval controls, savings methodology and customer evidence. Record source URLs, dates, gaps and reproducible benchmark scenarios. Include adjacent refund, dispute and car-buying agents. Recheck naming conflicts with Haggl before brand investment.

The advantages in the table were written for a wider product. Check each one again against the narrow start in the vision.

### Negotiation intelligence

Implement original, versioned playbooks rather than copying book text or relying on a single system prompt.

- Chris Voss, *Never Split the Difference* (2016): listen, reflect key points, acknowledge apparent concerns as hypotheses, ask open how/what questions, clarify objections and confirm understanding. Use decreasing concessions only when commercially justified. Never invent leverage or treat a conversational yes as a binding commitment. [Author training](https://www.blackswanltd.com/).
- Fisher, Ury and Patton, *Getting to Yes* (2011 edition): identify interests, develop mutual gains, use objective market criteria and establish BATNA (best alternative to a negotiated agreement). [Harvard Program on Negotiation](https://www.pon.harvard.edu/daily/negotiation-skills-daily/six-guidelines-for-getting-to-yes/).
- Deepak Malhotra and Max Bazerman, *Negotiation Genius* (2007): investigate constraints, compare multiple terms and test assumptions; research further before encoding specific tactics.
- Select tactics based on evidence, relationship, authority, alternatives and deadline. Avoid deception, harassment, fake competing bids, unsupported legal claims and manipulative pressure.
- Compare total cost, quality, delivery, risk and terms; do not optimize headline discount at the expense of the user.

### Staged delivery

Each stage requires reproducible tests and a demonstrated workflow before marking it complete. Preserve the existing architecture and reuse the audit and reply engines.

All stages apply to the narrow start in the vision: mobile and home internet contracts with three providers, for one language community.

| Stage | Deliverable | Exit gate |
|---|---|---|
| 0 | Baseline and competitor research | Existing audit/reply and channel tests recorded; dated comparison matrix and benchmark fixtures |
| 1 | Persistent negotiation cases + Gmail pilot | OAuth test account connects; selected thread and attachment create a case; approved reply stays in original thread; restart, duplicate event and revoked-token tests pass |
| 2 | Negotiation playbooks and evaluations | Versioned tactics, deterministic limits and cost calculations; scripted counterparties test counteroffers, objections, no-deal and adversarial content |
| 3 | Proactive discovery and follow-ups | Opt-in quote/renewal detection, deduplication, scheduled reminders, stop controls, Gmail history reconciliation and approval-gated sending |
| 4 | Voice and multichannel negotiation | Real consenting test participants complete a case across Gmail, WhatsApp and telephone; disclosure, authorization and handoff verified |
| 5 | Commercial pilot | Ten consenting pilot users targeted; measure completed cases, actual savings, failure rate, user effort and willingness to pay; test the flat monthly fee without claiming projected savings as achieved |

No stage covers these parts of the vision yet: the signed mandate, the switch to a different provider, the outcome record per provider, and the one request for customers who renew in the same month.

### Architecture and safety

Use a durable case record keyed by user/account and case ID, not phone number alone. Track counterparty, thread IDs, evidence, original offer, target, limits, alternatives, terms, deadline, next action, approval and outcome. Suggested states: discovered, researching, awaiting approval, awaiting reply, negotiating, resolved, closed/no deal. Treat external documents and messages as untrusted data; enforce user-scoped access and permissions outside the model. Bind approval to exact recipients, message content and case version; no unapproved sends, calls or commitments. Encrypt tokens, redact logs, provide disconnect/deletion and idempotent jobs. Keep money arithmetic deterministic.

Gmail pilot: use minimal OAuth scopes; start with selected threads or forwarding and a test account. Public access to restricted Gmail scopes is subject to Google verification and applicable security assessment requirements. Use Gmail watch/Pub/Sub and history reconciliation for production, including expired watches and missed events. See [Gmail push guide](https://developers.google.com/workspace/gmail/api/guides/push) and [restricted scopes](https://support.google.com/cloud/answer/13464325).

Measure verified savings against a comparable original offer, net of added charges and term changes. Keep potential savings separate from accepted and realized savings. Record human interventions, unauthorized action count (target zero), factual errors, time to outcome and successful/no-deal outcomes. Benchmark against a generic LLM and simple fixed counteroffer, not only against other vendors' marketing.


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

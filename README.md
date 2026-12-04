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
- Not built yet: sending and receiving email from the agent's own address, phone calls.

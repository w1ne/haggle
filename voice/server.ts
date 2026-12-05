// Phone bridge: Twilio places the call and streams its audio here; we pass it to a
// speech-to-speech model (Gemini Live or OpenAI Realtime) and play the answer back.
//
//   POST /call        { to, customer, job, email?, bestOffer?, provider? }  -> { id }
//   GET  /calls/:id   -> { status, transcript, outcome }
//   WS   /media       Twilio <Connect><Stream>
//
// The agent only asks for prices. It never agrees to buy or book anything.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import { PLAIN } from "./plain.ts";
import { VOICES, account, changeAccount, disconnectGoogle, googleOn, linkCode, meta, memoryOf, phoneOf, rememberCall, start, voiceAct, voiceContext, voiceTools, type Phone } from "./agent.ts";
import { googleConnectUrl, googleFinish, googleStartUrl, graph, linkOwner, token, metaCallReplies, metaMessages, metaSend, metaSigned, signed, whatsapp } from "./whatsapp.ts";
import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from "@google/genai";

const env = (k: string, d = "") => process.env[k] ?? d;
const PORT = Number(env("PORT", "8787"));
const PUBLIC_URL = env("PUBLIC_URL"); // https://... reachable by Twilio
const SECRET = env("VOICE_SECRET"); // callers of POST /call must send it
const LANGUAGE = env("CALL_LANGUAGE", "Hungarian");
const LANGUAGE_CODE = env("CALL_LANGUAGE_CODE", "hu-HU");

type Brief = { to: string; customer: string; job: string; email?: string; bestOffer?: string; provider: "gemini" | "openai"
  asks?: string[]; // contract changes to ask for; when set, the call is about terms, not a price
  inbound?: boolean; // the customer rang us: listen to what they need instead of calling a business
  context?: string; // what we already found in this customer's document
  language?: string; // for a call we place: the language to speak
  memory?: string; // what we know about this person from earlier chats and calls
  chat?: boolean; // the call can also write into the customer's WhatsApp chat
};
type Line = { who: "agent" | "them"; text: string };
type Call = { brief: Brief; sid?: string; status: string; transcript: Line[]; outcome?: unknown; onDone?: (outcome: any) => void };
const calls = new Map<string, Call>();
const rang: { to: string; at: number }[] = []; // calls we placed on request in the last hour

// You speak first, so pick the opening language from the caller's country code, then follow the caller.
// A language the person chose on their settings page wins.
const lang = async (number: string) => {
  const chosen = (await meta(number)).settings?.language;
  return chosen && chosen !== "auto" ? chosen : number.replace(/\D/g, "").startsWith("36") ? "Hungarian" : "English";
};
const opening = (b: Brief) =>
  `You speak Hungarian and English fluently, and other languages well. Open in ${b.language ?? (b.to.replace(/\D/g, "").startsWith("36") ? "Hungarian" : "English")}. If the caller answers in another language, switch to it at once and stay in it.`;

function instructions(b: Brief) {
  if (b.inbound && b.context)
    return [
      `You are Pariti, an AI agent that negotiates contracts and quotes for people. A customer you already work with in WhatsApp has just called you.`,
      `${opening(b)} Short warm sentences, one question at a time. ${PLAIN} Open by saying you are Pariti and that you have their document in front of you.`,
      b.memory ? `What you remember about this person:\n${b.memory}` : ``,
      `What you found in their document:\n${b.context}`,
      `Say the main point in one sentence, then ask what they want to go through. Explain any clause in plain words, say what to ask for and what to settle for. If they want, play the other side so they can practise, then tell them how they did.`,
      `Use only the amounts given above; never work out new ones. Never give legal advice and never promise a result.`,
      `You can write into their WhatsApp chat: use send_message_for_other_side when they are ready to push back in writing, and send_to_chat for anything better read than heard. Say so when you do.`,
      `When they are done, say goodbye, then call report_outcome with reached_person true and a two-sentence summary of what you agreed to do next.`,
    ].join("\n");
  if (b.inbound)
    return [
      `You are Pariti, an AI agent that negotiates contracts and quotes for people. A person has just phoned you.`,
      `${opening(b)} Short warm sentences, one question at a time. ${PLAIN} In your first sentence say you are Pariti, an AI, and ask what they are about to sign or pay for.`,
      b.memory ? `You have spoken with this person before. What you remember:\n${b.memory}\nGreet them as someone you know and do not ask again for what you already know.` : ``,
      `You can write into their WhatsApp chat with send_to_chat if something is better read than heard. Use remember to keep any lasting fact about them: their name, what they are signing, what they want.`,
      `Find out, in this order: what the contract or quote is for, who the other side is, how much money is involved, what worries them about it, and what result would make them happy.`,
      `Then ask them to send a photo or PDF of the document in this WhatsApp chat, and say you will read it, tell them what it really costs, and write each message to the other side for them to approve.`,
      `Never give legal advice and never promise a result. Do not invent facts about their document: you have not seen it yet.`,
      `Keep the call under three minutes. When you have the answers, repeat them back in two sentences, say goodbye, then call report_outcome with reached_person true and the summary.`,
    ].join("\n");
  return [
    `You are an AI assistant on a phone call, calling a business on behalf of a customer named ${b.customer}.`,
    `Speak only ${b.language ?? LANGUAGE}, in the polite formal register, in short natural sentences, one question at a time. Do not switch language because of a name, an address or an accent.`,
    `Open by saying that you are Pariti, an AI negotiation assistant acting on behalf of ${b.customer}, that you may discuss their contract and negotiate better terms, that any final agreement needs ${b.customer}'s approval, and that written notes of this call are being taken. If asked, confirm again that you are an AI. Never accept or agree to final terms yourself: collect their answer for ${b.customer} to approve.`,
    `Why you are calling: ${b.job}`,
    b.asks?.length
      ? `Your goal is to go through these requested contract changes one at a time, in this order, and for each learn whether they accept it, refuse it, or propose something else:\n${b.asks.map((x, i) => `${i + 1}. ${x}`).join("\n")}\nAsk them to send the revised contract in writing${b.email ? ` to ${b.email}` : ""}.`
      : `Your goal is an all-in price (parts, labour, fees and tax included) and the earliest date they can do it. Ask them to send the quote in writing${b.email ? ` to ${b.email}` : ""}.`,
    b.bestOffer
      ? `The customer already has this real competing offer, which you may mention once to ask whether they can do better: ${b.bestOffer}`
      : `The customer has no other offer yet, so do not claim one.`,
    `Never invent offers, facts or deadlines. Never agree to buy, book, sign or pay for anything: say the customer will decide after reading it in writing.`,
    `Repeat every price and date back to confirm it. When you have the price, or they cannot give one, thank them, say goodbye, then call report_outcome.`,
    `If you reach a recorded menu, voicemail or hold music, call report_outcome with reached_person false.`,
  ].join("\n");
}

const OUTCOME = {
  name: "report_outcome",
  description: "Record the result of the call and hang up. Call it once, after saying goodbye.",
  parameters: {
    type: "object",
    properties: {
      reached_person: { type: "boolean" },
      quoted_price: { type: "number", description: "All-in price they gave, if any" },
      currency: { type: "string" },
      earliest_date: { type: "string" },
      written_quote_promised: { type: "boolean" },
      terms: {
        type: "array",
        description: "For a call about contract changes: where each requested change stands, in the order asked",
        items: {
          type: "object",
          properties: {
            outcome: { type: "string", enum: ["accepted", "partly", "refused", "unanswered"] },
            note: { type: "string", description: "What they said or proposed, in English" },
          },
          required: ["outcome"],
        },
      },
      summary: { type: "string", description: "Two sentences in English" },
    },
    required: ["reached_person", "summary"],
  },
};

// ---- Audio: phone line is 8 kHz mu-law; Gemini wants 16 kHz PCM in, gives 24 kHz PCM out.

const MULAW_DECODE = new Int16Array(256);
for (let i = 0; i < 256; i++) {
  const u = ~i & 0xff;
  const t = ((u & 0x0f) << 3) + 0x84;
  const s = t << ((u & 0x70) >> 4);
  MULAW_DECODE[i] = u & 0x80 ? 0x84 - s : s - 0x84;
}
function mulawEncode(sample: number) {
  const sign = sample < 0 ? 0x80 : 0;
  let s = Math.min(32635, Math.abs(sample)) + 0x84;
  let exp = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exp > 0; exp--, mask >>= 1);
  return ~(sign | (exp << 4) | ((s >> (exp + 3)) & 0x0f)) & 0xff;
}

// mu-law 8 kHz -> PCM16 16 kHz, linear interpolation across chunk borders.
function upsampler() {
  let prev = 0;
  return (mulaw: Buffer) => {
    const out = Buffer.alloc(mulaw.length * 4);
    for (let i = 0; i < mulaw.length; i++) {
      const cur = MULAW_DECODE[mulaw[i]];
      out.writeInt16LE((prev + cur) >> 1, i * 4);
      out.writeInt16LE(cur, i * 4 + 2);
      prev = cur;
    }
    return out;
  };
}
// PCM16 24 kHz -> mu-law 8 kHz, averaging each three samples; keeps the remainder.
function downsampler() {
  let rest = Buffer.alloc(0);
  return (pcm: Buffer) => {
    const buf = Buffer.concat([rest, pcm]);
    const n = Math.floor(buf.length / 6);
    const out = Buffer.alloc(n);
    for (let i = 0; i < n; i++) {
      const o = i * 6;
      out[i] = mulawEncode(Math.round((buf.readInt16LE(o) + buf.readInt16LE(o + 2) + buf.readInt16LE(o + 4)) / 3));
    }
    rest = buf.subarray(n * 6);
    return out;
  };
}

// ---- Twilio REST (no SDK needed)

async function twilio(path: string, form: Record<string, string>) {
  const sid = env("TWILIO_ACCOUNT_SID");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/${path}`, {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${sid}:${env("TWILIO_AUTH_TOKEN")}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(form),
  });
  const body = (await res.json()) as { sid?: string; message?: string };
  if (!res.ok) throw new Error(`Twilio: ${body.message ?? res.status}`);
  return body;
}
const hangUp = (c: Call) => c.sid && twilio(`Calls/${c.sid}.json`, { Status: "completed" }).catch(() => {});

// ---- One model session per call. Both providers expose the same three functions.

type Model = { audioIn(mulaw: Buffer): void; close(): void };
type Hooks = {
  play(mulaw: Buffer): void; // send audio to the phone
  clear(): void; // caller interrupted: drop audio not yet played
  say(who: Line["who"], text: string): void;
  done(outcome: unknown): void;
};

async function gemini(b: Brief, h: Hooks): Promise<Model> {
  // The library's default API version answers 404 for live sessions with this kind of key.
  const ai = new GoogleGenAI({ apiKey: env("GEMINI_API_KEY"), httpOptions: { apiVersion: "v1beta" } });
  const up = upsampler();
  const down = downsampler();
  let session: Session | undefined;
  session = await ai.live.connect({
    model: env("GEMINI_MODEL", "gemini-4-live"),
    config: {
      responseModalities: [Modality.AUDIO],
      systemInstruction: instructions(b),
      ...(b.inbound ? {} : { speechConfig: { languageCode: LANGUAGE_CODE } }),
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      tools: [
        {
          functionDeclarations: [
            { name: OUTCOME.name, description: OUTCOME.description, parametersJsonSchema: OUTCOME.parameters },
            ...(b.chat ? (await voiceTools()).map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) : []),
          ],
        },
      ],
    },
    callbacks: {
      onmessage(m: LiveServerMessage) {
        const c = m.serverContent;
        if (c?.interrupted) h.clear();
        for (const p of c?.modelTurn?.parts ?? [])
          if (p.inlineData?.data) h.play(down(Buffer.from(p.inlineData.data, "base64")));
        if (c?.inputTranscription?.text) h.say("them", c.inputTranscription.text);
        if (c?.outputTranscription?.text) h.say("agent", c.outputTranscription.text);
        for (const f of m.toolCall?.functionCalls ?? []) {
          if (f.name === OUTCOME.name) {
            session?.sendToolResponse({ functionResponses: [{ id: f.id, name: f.name, response: { ok: true } }] });
            h.done(f.args);
          } else
            voiceAct(b.to, f.name ?? "", f.args, metaSend)
              .catch((e) => `Failed: ${e instanceof Error ? e.message : e}`)
              .then((result) => session?.sendToolResponse({ functionResponses: [{ id: f.id, name: f.name, response: { result } }] }));
        }
      },
      onerror: (e) => console.error("gemini:", e.message),
    },
  });
  session.sendRealtimeInput({ text: "The call has just been answered. Start speaking now." });
  return {
    audioIn: (mulaw) =>
      session!.sendRealtimeInput({ audio: { data: up(mulaw).toString("base64"), mimeType: "audio/pcm;rate=16000" } }),
    close: () => session!.close(),
  };
}

async function openai(b: Brief, h: Hooks): Promise<Model> {
  const ws = new WebSocket(`wss://api.openai.com/v1/realtime?model=${env("OPENAI_MODEL", "gpt-realtime-2.1-mini")}`, {
    headers: { Authorization: `Bearer ${env("OPENAI_API_KEY")}` },
  });
  const send = (o: unknown) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(o));
  await new Promise<void>((ok, fail) => (ws.once("open", () => ok()), ws.once("error", fail)));
  send({
    type: "session.update",
    session: {
      type: "realtime",
      instructions: instructions(b),
      audio: {
        input: { format: { type: "audio/pcmu" }, transcription: { model: "gpt-4o-mini-transcribe" }, turn_detection: { type: "server_vad" } },
        output: { format: { type: "audio/pcmu" }, voice: env("OPENAI_VOICE", "marin") },
      },
      tools: [{ type: "function", ...OUTCOME }],
    },
  });
  send({ type: "response.create" });
  ws.on("message", (raw) => {
    const e = JSON.parse(String(raw));
    if (e.type === "response.output_audio.delta") h.play(Buffer.from(e.delta, "base64"));
    else if (e.type === "input_audio_buffer.speech_started") h.clear();
    else if (e.type === "response.output_audio_transcript.done") h.say("agent", e.transcript);
    else if (e.type === "conversation.item.input_audio_transcription.completed") h.say("them", e.transcript);
    else if (e.type === "response.function_call_arguments.done" && e.name === OUTCOME.name) h.done(JSON.parse(e.arguments));
    else if (e.type === "error") console.error("openai:", e.error?.message);
  });
  return {
    audioIn: (mulaw) => send({ type: "input_audio_buffer.append", audio: mulaw.toString("base64") }),
    close: () => ws.close(),
  };
}

// ---- HTTP + WebSocket server

// Rings a phone number from our own number (SIP, voice/agent/bot.py). Its result goes to `report`.
const SIP = !!env("SIP_USER");
async function phoneCall(brief: Omit<Brief, "provider">, report: (text: string) => void) {
  const to = brief.to.replace(/\D/g, "");
  const hungarian = to.startsWith("36");
  const ref = randomUUID();
  placed.set(ref, report);
  const res = await fetch(`${AGENT}/dial`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-voice-secret": SECRET },
    body: JSON.stringify({
      via: "phone",
      to,
      ref,
      instructions: instructions({ ...brief, provider: "gemini", language: brief.language ?? (hungarian ? "Hungarian" : "English") }),
      language: (brief.language ?? (hungarian ? "Hungarian" : "English")) === "Hungarian" ? "hu-HU" : "en-US",
      tools: [{ name: OUTCOME.name, description: OUTCOME.description, parameters: OUTCOME.parameters }, ...(brief.inbound ? await voiceTools() : [])],
    }),
  });
  if (!res.ok) {
    placed.delete(ref);
    throw new Error(`The call could not start: ${(await res.text()).slice(0, 200)}`);
  }
  return ref;
}

// Rings a number and connects the call to the model.
async function dial(brief: Omit<Brief, "provider">, onDone?: Call["onDone"]) {
  if (SIP) return phoneCall(brief, (text) => onDone?.({ summary: text }));
  const id = randomUUID();
  const call: Call = { brief: { provider: env("PROVIDER", "gemini") as Brief["provider"], ...brief }, status: "dialing", transcript: [], onDone };
  calls.set(id, call);
  const made = await twilio("Calls.json", {
    To: brief.to,
    From: env("TWILIO_FROM"),
    Twiml: `<Response><Connect><Stream url="${PUBLIC_URL.replace(/^http/, "ws")}/media"><Parameter name="id" value="${id}"/></Stream></Connect></Response>`,
  });
  call.sid = made.sid;
  return id;
}

// ---- Calling the other side on WhatsApp. Meta allows it only after that person agreed to be called.
type Outbound = { brief: Omit<Brief, "provider">; report: (text: string) => void };
const asked = new Map<string, Outbound>(); // their number -> the call waiting for their yes
const placed = new Map<string, Outbound["report"]>(); // call reference -> where the result goes
const AGENT = env("AGENT_URL", "http://127.0.0.1:8788");

async function whatsappCall(o: Outbound) {
  const hungarian = o.brief.to.replace(/\D/g, "").startsWith("36");
  const ref = randomUUID();
  placed.set(ref, o.report);
  const res = await fetch(`${AGENT}/dial`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-voice-secret": SECRET },
    body: JSON.stringify({
      to: o.brief.to.replace(/\D/g, ""),
      ref,
      instructions: instructions({ ...o.brief, provider: "gemini", language: hungarian ? "Hungarian" : "English" }),
      language: hungarian ? "hu-HU" : "en-US",
      tools: [{ name: OUTCOME.name, description: OUTCOME.description, parameters: OUTCOME.parameters }],
    }),
  });
  if (!res.ok) {
    placed.delete(ref);
    throw new Error(`The WhatsApp call could not start: ${(await res.text()).slice(0, 200)}`);
  }
}

// Rings them on WhatsApp if they agreed to it; otherwise asks them. False: WhatsApp cannot reach this number.
async function viaWhatsapp(o: Outbound): Promise<string | false> {
  if (!env("META_PHONE_ID")) return false;
  const to = o.brief.to.replace(/\D/g, "");
  let may: any;
  try {
    may = await graph(`call_permissions?user_wa_id=${to}`);
  } catch {
    return false;
  }
  const can = (name: string) => may.actions?.find((a: any) => a.action_name === name)?.can_perform_action;
  if (can("start_call")) {
    await whatsappCall(o);
    return "The WhatsApp call is being placed. The customer gets the result when it ends.";
  }
  try {
    await graph("messages", {
      recipient_type: "individual",
      to,
      type: "interactive",
      interactive: {
        type: "call_permission_request",
        action: { name: "call_permission_request" },
        body: { text: `${o.brief.customer} asked Pariti, an AI assistant, to talk to you about: ${o.brief.job} May it call you here on WhatsApp?` },
      },
    });
  } catch (e) {
    return `Not called. WhatsApp only lets you ask someone for a call after they wrote to this number in the last 24 hours (${e instanceof Error ? e.message : "refused"}). Tell the customer to ask the other side to send any message to this WhatsApp number, then try again.`;
  }
  asked.set(to, o);
  return "A call request was sent to them on WhatsApp. The call starts by itself when they tap allow. Tell the customer that.";
}

// What the WhatsApp agent may do on the phone.
const phone: Phone = {
  callCustomer: async (to) => dial({ to, customer: "", job: "", inbound: true, chat: true, context: await voiceContext(to), memory: await memoryOf(to), language: await lang(to) }),
  async callOtherSide(b, report) {
    // A real phone line rings anyone; WhatsApp only people who agreed to be called.
    if (SIP) {
      await phoneCall(b, report);
      return "The call is being placed from our number. The customer gets the result when it ends.";
    }
    const said = await viaWhatsapp({ brief: b, report });
    if (said) return said;
    await dial(b, (o) => report(`The call ended. ${o?.summary ?? ""}${o?.next_step ? `\nNext step: ${o.next_step}` : ""}`));
    return "The call is being placed. The customer gets the result when it ends.";
  },
};
await start(metaSend, phone); // follow-ups wake the agent and reach people on WhatsApp

const json = (res: ServerResponse, code: number, body: unknown) =>
  res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(body));

async function readBody(req: IncomingMessage) {
  let s = "";
  for await (const chunk of req) s += chunk;
  return JSON.parse(s || "{}");
}

// What the settings page and the dashboard show for one person.
async function settingsPage(who: string, googleConnect: string | null) {
  const a = await account(who);
  return {
    number: `+${who.slice(0, -4).replace(/\d/g, "•")}${who.slice(-4)}`,
    voices: VOICES,
    integrations: [
      { name: "WhatsApp", state: "connected", detail: "Chat and calls with Pariti on this number." },
      { name: "Google", state: a.google ? "connected" : "waiting", detail: googleOn() ? (a.google ? `Mail, Drive and calendar of ${a.google}.` : "Lets Pariti look through your mail and files, and add to your calendar.") : "Google sign-in is being set up." },
      { name: "Phone calls", state: SIP ? "connected" : "waiting", detail: SIP ? "Pariti calls and answers from its own number." : "Pariti's own phone number is being set up." },
    ],
    googleConnect,
    ...a,
  };
}
// A change from the settings page or the dashboard: voice, language, forget a fact, disconnect Google, delete everything.
async function change(who: string, body: any) {
  if (body.disconnectGoogle || body.erase) await disconnectGoogle(who);
  await changeAccount(who, body);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://x");
    if (req.method === "POST" && url.pathname === "/call") {
      if (!SECRET || req.headers["x-voice-secret"] !== SECRET) return json(res, 401, { error: "Wrong or missing secret." });
      const body = await readBody(req);
      if (!body.to || !body.customer || !body.job) return json(res, 400, { error: "Need to, customer and job." });
      const id = randomUUID();
      const call: Call = { brief: { provider: env("PROVIDER", "gemini"), ...body }, status: "dialing", transcript: [] };
      calls.set(id, call);
      const wss = PUBLIC_URL.replace(/^http/, "ws");
      const made = await twilio("Calls.json", {
        To: body.to,
        From: env("TWILIO_FROM"),
        Twiml: `<Response><Connect><Stream url="${wss}/media"><Parameter name="id" value="${id}"/></Stream></Connect></Response>`,
      });
      call.sid = made.sid;
      return json(res, 200, { id });
    }
    if (url.pathname === "/meta") {
      // WhatsApp from Meta directly. GET is Meta checking the address is ours; POST is a message.
      if (req.method === "GET") {
        const ok = url.searchParams.get("hub.verify_token") === env("META_VERIFY_TOKEN") && env("META_VERIFY_TOKEN");
        return res.writeHead(ok ? 200 : 403).end(ok ? url.searchParams.get("hub.challenge") : "");
      }
      let raw = "";
      for await (const chunk of req) raw += chunk;
      if (!metaSigned(raw, String(req.headers["x-hub-signature-256"] ?? ""))) return json(res, 403, {});
      res.writeHead(200).end();
      const body = JSON.parse(raw || "{}");
      // The other side answered "may Pariti call you?".
      for (const r of metaCallReplies(body)) {
        const o = asked.get(r.from);
        if (!o) continue;
        asked.delete(r.from);
        if (r.yes) whatsappCall(o).catch((e) => o.report(e instanceof Error ? e.message : "The call could not start."));
        else o.report("They declined the call on WhatsApp.");
      }
      for (const p of metaMessages(body)) whatsapp(p, metaSend, phone).catch((e) => console.error("whatsapp", e));
      // A voice call to our WhatsApp number: the voice agent (agent/bot.py, Pipecat) answers it.
      if (body.entry?.some((e: any) => e.changes?.some((ch: any) => ch.value?.calls?.length)))
        fetch(`${env("AGENT_URL", "http://127.0.0.1:8788")}/call`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-voice-secret": SECRET },
          body: raw,
        }).catch((err) => console.error("voice agent:", err.message));
      return;
    }
    // The voice agent asks what to say to this caller, and hands back every tool call.
    // Google sign-in (Composio). The browser comes here directly, so these two need no secret; the signed token and state are the proof.
    if (url.pathname === "/google/start") {
      const to = await googleStartUrl(url.searchParams.get("t") ?? "", url.searchParams.get("back") ?? "").catch(() => null);
      if (!to) return json(res, 403, { error: "This link has expired, or Google is not set up. Send “settings” to Pariti on WhatsApp for a new one." });
      res.writeHead(302, { location: to }).end();
      return;
    }
    if (url.pathname === "/google/callback") {
      try {
        // Composio adds ?status=success (or failed) and the connected account id to our callback.
        res.writeHead(302, { location: await googleFinish(url.searchParams.get("state") ?? "", url.searchParams.get("status") ?? "") }).end();
      } catch (e) {
        json(res, 400, { error: e instanceof Error ? e.message : "Google did not connect." });
      }
      return;
    }
    // The settings page (web/app/settings), through the website with the shared secret.
    if (url.pathname === "/settings") {
      if (!SECRET || req.headers["x-voice-secret"] !== SECRET) return json(res, 401, {});
      const body = req.method === "POST" ? await readBody(req) : {};
      const t = body.t ?? url.searchParams.get("t") ?? "";
      const who = linkOwner(t);
      if (!who) return json(res, 403, { error: "This link has expired. Send “settings” to Pariti on WhatsApp for a new one." });
      if (req.method === "POST") await change(who, body);
      return json(res, 200, await settingsPage(who, googleConnectUrl(t)));
    }
    // The website dashboard (web/app/app) for a person signed in with Clerk. The website checks the sign-in
    // and sends the Clerk user id with the shared secret.
    if (req.method === "POST" && url.pathname === "/link/code") {
      if (!SECRET || req.headers["x-voice-secret"] !== SECRET) return json(res, 401, {});
      const { clerkUserId } = await readBody(req);
      if (!clerkUserId) return json(res, 400, { error: "Need clerkUserId." });
      return json(res, 200, { code: await linkCode(String(clerkUserId)) });
    }
    if (url.pathname === "/account") {
      if (!SECRET || req.headers["x-voice-secret"] !== SECRET) return json(res, 401, {});
      const body = req.method === "POST" ? await readBody(req) : {};
      const clerk = String(body.clerk ?? url.searchParams.get("clerk") ?? "");
      if (!clerk) return json(res, 400, { error: "Need clerk." });
      const who = await phoneOf(clerk);
      if (!who) return json(res, 200, { linked: false });
      if (req.method === "POST") await change(who, body);
      if (body.erase) return json(res, 200, { linked: false });
      // Google sign-in opens in the browser, so it gets a token of its own that works for one hour.
      return json(res, 200, { linked: true, ...(await settingsPage(who, googleConnectUrl(token(who, 3600), "app"))) });
    }
    if (url.pathname === "/voice/brief" || url.pathname === "/voice/tool") {
      if (!SECRET || req.headers["x-voice-secret"] !== SECRET) return json(res, 401, {});
      if (req.method === "GET") {
        const from = url.searchParams.get("from") ?? "";
        const language = await lang(from);
        const b: Brief = { to: from, customer: "", job: "", provider: "gemini", inbound: true, chat: true, context: await voiceContext(from), memory: await memoryOf(from), language };
        return json(res, 200, {
          instructions: instructions(b),
          language: language === "Hungarian" ? "hu-HU" : "en-US",
          voice: (await meta(from)).settings?.voice || "auto",
          tools: [{ name: OUTCOME.name, description: OUTCOME.description, parameters: OUTCOME.parameters }, ...(await voiceTools())],
        });
      }
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const { from = "", name = "", args = {}, ref = "" } = JSON.parse(raw || "{}");
      if (ref && (name === OUTCOME.name || name === "call_failed")) {
        // A call we placed: its result goes to the customer who asked for it.
        const report = placed.get(ref);
        placed.delete(ref);
        if (name === "call_failed") report?.(`The WhatsApp call did not connect: ${args.reason ?? "no answer"}.`);
        else report?.(`The call ended. ${args.summary ?? ""}${args.next_step ? `\nNext step: ${args.next_step}` : ""}`);
        return json(res, 200, { result: "ok", hangup: true });
      }
      if (name !== OUTCOME.name)
        return json(res, 200, { result: await voiceAct(from, name, args, metaSend).catch((e) => `Failed: ${e instanceof Error ? e.message : e}`) });
      if (from && args.summary) {
        await rememberCall(from, args.summary);
        const known = await voiceContext(from);
        metaSend(from, `From our call: ${args.summary}${known ? "" : "\n\nSend me a photo or PDF of the document and I'll start."}`).catch((e) => console.error("follow-up", e));
      }
      return json(res, 200, { result: "ok", hangup: true });
    }

    if (req.method === "POST" && url.pathname === "/call-me") {
      // The customer typed their number on the site: ring them and interview them.
      if (!SECRET || req.headers["x-voice-secret"] !== SECRET) return json(res, 401, { error: "Wrong or missing secret." });
      const { to } = await readBody(req);
      if (!/^\+[1-9]\d{7,14}$/.test(to ?? "")) return json(res, 400, { error: "Enter the number with its country code, like +36 20 123 4567." });
      const now = Date.now();
      while (rang.length && now - rang[0].at > 3600_000) rang.shift();
      if (rang.some((r) => r.to === to && now - r.at < 600_000)) return json(res, 429, { error: "We just called that number. Try again in ten minutes." });
      if (rang.length >= 30) return json(res, 429, { error: "Too many calls right now. Try again later." });
      rang.push({ to, at: now });
      if (SIP) {
        // Our own phone line: the voice agent rings them and runs the call.
        await phone.callCustomer(to);
        return json(res, 200, { id: "phone" });
      }
      const id = randomUUID();
      const call: Call = { brief: { to, customer: "", job: "", provider: env("PROVIDER", "gemini") as Brief["provider"], inbound: true }, status: "dialing", transcript: [] };
      calls.set(id, call);
      const made = await twilio("Calls.json", {
        To: to,
        From: env("TWILIO_FROM"),
        Twiml: `<Response><Connect><Stream url="${PUBLIC_URL.replace(/^http/, "ws")}/media"><Parameter name="id" value="${id}"/></Stream></Connect></Response>`,
      });
      call.sid = made.sid;
      return json(res, 200, { id });
    }
    if (req.method === "POST" && url.pathname === "/voice") {
      // Someone rang our number. Twilio asks what to do; we connect the call to the model.
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const params = Object.fromEntries(new URLSearchParams(raw));
      if (!signed(`${PUBLIC_URL}/voice`, params, String(req.headers["x-twilio-signature"] ?? ""))) return json(res, 403, {});
      const id = randomUUID();
      calls.set(id, {
        brief: { to: params.From, customer: "", job: "", provider: env("PROVIDER", "gemini") as Brief["provider"], inbound: true },
        sid: params.CallSid,
        status: "ringing",
        transcript: [],
      });
      const wss = PUBLIC_URL.replace(/^http/, "ws");
      return res
        .writeHead(200, { "Content-Type": "text/xml" })
        .end(`<Response><Connect><Stream url="${wss}/media"><Parameter name="id" value="${id}"/></Stream></Connect></Response>`);
    }
    if (req.method === "POST" && url.pathname === "/whatsapp") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const params = Object.fromEntries(new URLSearchParams(raw));
      if (!signed(`${PUBLIC_URL}/whatsapp`, params, String(req.headers["x-twilio-signature"] ?? ""))) return json(res, 403, {});
      res.writeHead(200, { "Content-Type": "text/xml" }).end("<Response/>");
      const from = env("TWILIO_WHATSAPP_FROM", "whatsapp:+14155238886"); // Twilio's shared sandbox number by default
      whatsapp(params, async (to, body) => {
        for (let i = 0; i < body.length; i += 1500) await twilio("Messages.json", { From: from, To: to, Body: body.slice(i, i + 1500) });
      }, phone).catch((e) => console.error("whatsapp", e));
      return;
    }
    const m = url.pathname.match(/^\/calls\/([\w-]+)$/);
    if (req.method === "GET" && m) {
      const c = calls.get(m[1]);
      return c ? json(res, 200, { status: c.status, transcript: c.transcript, outcome: c.outcome }) : json(res, 404, {});
    }
    json(res, 404, {});
  } catch (e) {
    json(res, 500, { error: e instanceof Error ? e.message : "Failed." });
  }
});

new WebSocketServer({ server, path: "/media" }).on("connection", (phone) => {
  let model: Model | undefined;
  let call: Call | undefined;
  let streamSid = "";
  const toPhone = (o: unknown) => phone.readyState === WebSocket.OPEN && phone.send(JSON.stringify(o));

  phone.on("message", async (raw) => {
    const e = JSON.parse(String(raw));
    if (e.event === "start") {
      streamSid = e.start.streamSid;
      call = calls.get(e.start.customParameters?.id);
      if (!call) return phone.close();
      call.status = "talking";
      const c = call;
      const hooks: Hooks = {
        play: (mulaw) => toPhone({ event: "media", streamSid, media: { payload: mulaw.toString("base64") } }),
        clear: () => toPhone({ event: "clear", streamSid }),
        say(who, text) {
          const last = c.transcript[c.transcript.length - 1];
          if (last?.who === who) last.text += text;
          else c.transcript.push({ who, text });
        },
        done(outcome) {
          c.outcome = outcome;
          c.onDone?.(outcome);
          if (c.brief.inbound)
            twilio("Messages.json", {
              From: env("TWILIO_WHATSAPP_FROM", "whatsapp:+14155238886"),
              To: `whatsapp:${c.brief.to}`,
              Body: `Pariti here. From our call: ${(outcome as { summary?: string }).summary ?? ""}\n\nSend me a photo or PDF of the document and I'll start.`,
            }).catch((e) => console.error("follow-up:", e.message));
          setTimeout(() => hangUp(c), 1500); // let the goodbye finish playing
        },
      };
      try {
        model = await (c.brief.provider === "openai" ? openai : gemini)(c.brief, hooks);
      } catch (err) {
        console.error("model:", err);
        c.status = "failed";
        hangUp(c);
      }
    } else if (e.event === "media") model?.audioIn(Buffer.from(e.media.payload, "base64"));
    else if (e.event === "stop") phone.close();
  });
  phone.on("close", () => {
    model?.close();
    if (call && call.status !== "failed") call.status = "ended";
  });
});

// Twilio's trial WhatsApp sender has no "message comes in" address to set, so on a trial we ask
// Twilio for new incoming messages every few seconds instead. Same handler either way.
if (env("WHATSAPP_POLL")) {
  const sid = env("TWILIO_ACCOUNT_SID");
  const auth = { Authorization: "Basic " + Buffer.from(`${sid}:${env("TWILIO_AUTH_TOKEN")}`).toString("base64") };
  const api = "https://api.twilio.com";
  const me = env("TWILIO_WHATSAPP_FROM");
  const seen = new Set<string>();
  let first = true;
  type Msg = { sid: string; direction: string; from: string; body: string; num_media: string; subresource_uris: { media: string } };
  const say = async (to: string, body: string) => {
    for (let i = 0; i < body.length; i += 1500) await twilio("Messages.json", { From: me, To: to, Body: body.slice(i, i + 1500) });
  };
  const poll = async () => {
    try {
      const res = await fetch(`${api}/2010-04-01/Accounts/${sid}/Messages.json?To=${encodeURIComponent(me)}&PageSize=20`, { headers: auth });
      const { messages = [] } = (await res.json()) as { messages?: Msg[] };
      for (const m of messages.reverse()) {
        if (seen.has(m.sid)) continue;
        seen.add(m.sid);
        if (first || m.direction !== "inbound" || /^join /i.test(m.body)) continue;
        const p: Record<string, string> = { From: m.from, Body: m.body, NumMedia: m.num_media };
        if (Number(m.num_media) > 0) {
          const list = (await (await fetch(api + m.subresource_uris.media, { headers: auth })).json()) as {
            media_list: { uri: string; content_type: string }[];
          };
          list.media_list.forEach((x, i) => {
            p[`MediaUrl${i}`] = api + x.uri.replace(/\.json$/, "");
            p[`MediaContentType${i}`] = x.content_type;
          });
        }
        whatsapp(p, say, phone).catch((e) => console.error("whatsapp", e));
      }
      first = false;
    } catch (e) {
      console.error("poll", e);
    }
    setTimeout(poll, 3000);
  };
  poll();
}

server.listen(PORT, () => console.log(`voice bridge on :${PORT}, provider ${env("PROVIDER", "gemini")}, public ${PUBLIC_URL || "(PUBLIC_URL not set)"}`));

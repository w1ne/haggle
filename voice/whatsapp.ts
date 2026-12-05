// The agent in a WhatsApp chat. It reads what the customer writes or sends (photo, PDF, pasted
// text, voice note) and decides for itself what to do with its tools: check the document, write
// the message for the other side, read their answer, ring the customer, or phone the other side.
//
// It only ever writes to the customer. Written messages to the other side are sent by the customer.

import { PLAIN } from "./plain.ts";
import { createHmac } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { GoogleGenAI } from "@google/genai";
import * as G from "./google.ts";
import * as R from "./rich.ts";
import { money, termValue, won, type Audit, type Extraction, type ReplyReview } from "../web/lib/schema.ts";

const env = (k: string, d = "") => process.env[k] ?? d;
const WEB = env("WEB_URL", "https://pariti.co");

type Chat = {
  history: Turn[]; // the conversation with the agent, tool calls included
  files?: { data: Buffer; type: string }[]; // the document waiting to be checked
  pasted?: string;
  extraction?: Extraction;
  audit?: Audit;
  sent?: string;
  review?: ReplyReview;
  busy?: boolean;
  memory?: string[]; // lasting facts about this person, kept across chats and calls
  settings?: Settings;
  google?: G.Conn & { email: string }; // their Google account (through Composio), connected on the settings page
  deals?: Deal[]; // the contracts, bills and quotes this person has, and where each stands
  later?: { at: number; why: string }[]; // follow-ups not tied to one deal
  lastHeard?: number; // when they last wrote (WhatsApp allows free messages for 24 hours after)
  rich?: R.RichState; // pending approvals and the last menu shown (voice/rich.ts)
};
// One contract, bill or quote the agent keeps track of, and when to come back to it.
export type Deal = { id: number; what: string; other?: string; cost?: string; renews?: string; status: string; next?: string; at?: number
  // Numbers for code to calculate with (never the model): price per period, and a new price once offered or agreed.
  amount?: number; newAmount?: number; currency?: string; period?: "month" | "year"
  noticeDays?: number; maxPrice?: number; goal?: "negotiate" | "renew_if" | "renew" | "cancel" | "remind"
  otherEmail?: string; otherPhone?: string
  demo?: boolean; // seeded demo data, never a real customer's
  agreedAt?: number; // when they approved accepting an offer: only then is a "Done" card sent
};
export type Settings = { voice?: string; language?: "auto" | "Hungarian" | "English" };
export const VOICES = ["auto", "Puck", "Charon", "Kore", "Fenrir", "Aoede", "Leda", "Orus", "Zephyr", "Sulafat", "Achird"];
// Chats survive a restart: kept in a small local file (documents waiting to be checked are not).
const STORE = env("CHATS_FILE", new URL("./.data/chats.json", import.meta.url).pathname);
const chats = new Map<string, Chat>();
try {
  for (const [k, v] of Object.entries(JSON.parse(readFileSync(STORE, "utf8")) as Record<string, Chat>)) chats.set(k, v);
} catch {}
function save() {
  try {
    mkdirSync(dirname(STORE), { recursive: true });
    const out: Record<string, Chat> = {};
    for (const [k, c] of chats) out[k] = { ...c, files: undefined, busy: undefined, history: c.history.slice(-40) };
    writeFileSync(STORE, JSON.stringify(out));
  } catch (e) {
    console.error("save chats:", e);
  }
}

// --- The same customer on a voice call: what the voice agent knows and can do. ---

const key = (from: string) => [...chats.keys()].find((k) => k.replace(/\D/g, "") === from.replace(/\D/g, "")) ?? from;

// What has been found so far for this customer, for the voice agent's instructions.
export function voiceContext(from: string) {
  const c = chats.get(key(from));
  if (!c?.audit || !c.extraction) return "";
  const x = c.extraction;
  return [
    `${x.title} from ${x.vendor.name}. ${x.summary}`,
    c.audit.headline,
    ...c.audit.termFlags.map((f, i) => {
      const v = termValue(f);
      const o = c.review?.terms.find((t) => t.index === i)?.outcome;
      return `${i + 1}. ${f.label}. Risk: ${f.risk} Ask: ${f.ask}${f.fallback ? ` Settle for: ${f.fallback}` : ""}${v ? ` Worth ${Math.round(v)} ${x.currency}${f.certain ? "" : " at risk"}.` : ""}${o ? ` Status: ${o}.` : ""}`;
    }),
  ].join("\n");
}

// --- The settings page: one private link per person, signed with VOICE_SECRET. ---
const LINK_DAYS = 7;
const sign = (n: string, exp: number) => createHmac("sha256", env("VOICE_SECRET")).update(`${n}.${exp}`).digest("base64url").slice(0, 32);
export function settingsLink(from: string) {
  const n = from.replace(/\D/g, "");
  const exp = Math.floor(Date.now() / 1000) + LINK_DAYS * 86400;
  return `${WEB}/settings?t=${n}.${exp}.${sign(n, exp)}`;
}
// The phone number a settings link belongs to, or null.
export function linkOwner(t: string) {
  const [n, e, sig] = String(t).split(".");
  const exp = Number(e);
  if (!n || !exp || exp < Date.now() / 1000 || !sig || sign(n, exp) !== sig) return null;
  return n;
}
// Google sign-in goes through Composio: one sign-in page per toolkit (Gmail, Drive, Calendar), one after the other.
// The state travels through Composio's callback, signed like a settings link.
export async function googleStartUrl(t: string) {
  const n = linkOwner(t);
  if (!n || !G.googleOn()) return null;
  const user = n.replace(/\D/g, "");
  const exp = Math.floor(Date.now() / 1000) + 600;
  return G.connectLink(user, G.TOOLKITS[0], `g.${n}.${exp}.${sign("g" + n, exp)}`);
}
// Back from Composio: check the state. If a toolkit is still missing, send them to its sign-in page;
// when all three are connected, keep them and give back a fresh settings link.
export async function googleFinish(state: string, status = "") {
  const [g, n, e, sig] = String(state).split(".");
  const exp = Number(e);
  if (g !== "g" || !n || !exp || exp < Date.now() / 1000 || !sig || sign("g" + n, exp) !== sig) throw new Error("This sign-in link is not valid or has expired.");
  if (status && status !== "success") throw new Error("Google did not connect.");
  const conn = await G.connections(n.replace(/\D/g, ""));
  const next = G.missing(conn);
  if (next) return G.connectLink(conn.user, next, state);
  const k = key(n);
  const c: Chat = chats.get(k) ?? { history: [] };
  chats.set(k, c);
  c.google = { ...conn, email: await G.emailOf(conn) };
  save();
  return `${settingsLink(n)}&google=connected`;
}
export async function disconnectGoogle(from: string) {
  const c = chats.get(key(from));
  if (!c?.google) return;
  await G.revoke(c.google);
  c.google = undefined;
  save();
}
export const googleOf = (from: string) => chats.get(key(from))?.google?.email ?? null;
export const googleConnectUrl = (t: string) => (G.googleOn() ? `${env("PUBLIC_URL")}/google/start?t=${encodeURIComponent(t)}` : null);

export const settingsOf = (from: string): Settings => chats.get(key(from))?.settings ?? {};
// What the page shows: the person's settings, memory and conversation (text only).
export function account(from: string) {
  const c = chats.get(key(from));
  return {
    settings: c?.settings ?? {},
    google: c?.google?.user ? c.google.email : null,
    memory: c?.memory ?? [],
    deals: c?.deals ?? [],
    chat: (c?.history ?? [])
      .map((t) => ({ who: t.role === "user" ? "you" : "pariti", text: t.parts.filter((p: any) => p.text && !p.thought).map((p: any) => p.text).join("\n").trim() }))
      .filter((t) => t.text),
    document: c?.extraction ? `${c.extraction.title} from ${c.extraction.vendor.name}` : null,
  };
}
export function changeAccount(from: string, a: { settings?: Settings; forget?: number; erase?: boolean }) {
  const k = key(from);
  if (a.erase) {
    chats.delete(k);
    save();
    return;
  }
  const c: Chat = chats.get(k) ?? { history: [] };
  chats.set(k, c);
  if (a.settings) {
    const v = a.settings.voice;
    const l = a.settings.language;
    c.settings = { voice: VOICES.includes(v ?? "") ? v : "auto", language: l === "Hungarian" || l === "English" ? l : "auto" };
  }
  if (typeof a.forget === "number") c.memory = (c.memory ?? []).filter((_, i) => i !== a.forget);
  save();
}

export const memoryOf = (from: string) => {
  const c = chats.get(key(from));
  const later = (c?.later ?? []).map((l) => `Follow-up ${new Date(l.at).toISOString().slice(0, 16)} UTC: ${l.why}`);
  return [...(c?.memory ?? []), ...dealLines(c), ...later].join("\n");
};
function dealLines(c?: Chat) {
  return (c?.deals ?? []).map(
    (d) =>
      `${d.demo ? "[DEMO DATA] " : ""}Deal #${d.id}: ${d.what}${d.other ? ` with ${d.other}` : ""}${d.cost ? `, ${d.cost}` : ""}${d.amount != null ? ` (amount ${d.amount} ${d.currency ?? ""} per ${d.period ?? "period"})` : ""}${d.renews ? `, renews ${d.renews}` : ""}${d.noticeDays != null ? `, ${d.noticeDays} days notice` : ""}${d.goal ? `, goal ${d.goal}` : ""}${d.maxPrice != null ? `, pays at most ${d.maxPrice}` : ""}${d.otherEmail ? `, ${d.otherEmail}` : ""}. Status: ${d.status}.${d.at ? ` Follow-up ${new Date(d.at).toISOString().slice(0, 16)} UTC: ${d.next}` : ""}`,
  );
}

// --- Deals and follow-ups: the agent keeps a list of what each person pays and comes back on its own. ---
const DEAL = {
  name: "track_deal",
  description:
    "Add or update one contract, bill, subscription or quote this person has: rent, phone, internet, electricity, insurance, a lease, a supplier quote. Give id to update an existing deal. Status in a few words: found, checking, asked them, waiting for their answer, agreed, no deal.",
  schema: {
    type: "object",
    properties: {
      id: { type: "number", description: "The deal's number, to update it. Leave out for a new one." },
      what: { type: "string", description: "What it is, e.g. 'mobile plan', 'flat lease'." },
      other_side: { type: "string" },
      cost: { type: "string", description: "What they pay, as they said it, e.g. '9 990 Ft a month'." },
      renews_on: { type: "string", description: "When it renews or ends, if known." },
      status: { type: "string" },
      amount: { type: "number", description: "What they pay per period, as a number, e.g. 9990." },
      new_amount: { type: "number", description: "The new price per period once the other side offered or agreed it." },
      currency: { type: "string", description: "ISO 4217 code: HUF, EUR, USD." },
      period: { type: "string", enum: ["month", "year"] },
      notice_days: { type: "number", description: "Days of notice needed to cancel or change before renewal." },
      max_price: { type: "number", description: "The most they are willing to pay per period." },
      goal: { type: "string", enum: ["negotiate", "renew_if", "renew", "cancel", "remind"] },
      other_email: { type: "string" },
      other_phone: { type: "string" },
    },
    required: ["status"],
  },
};
const FOLLOW = {
  name: "follow_up",
  description:
    "Plan to come back to this person yourself later, without being asked: check whether the other side answered, remind them before a renewal date, ask how a call went. You will be woken at that time with the reason.",
  schema: {
    type: "object",
    properties: {
      deal_id: { type: "number", description: "The deal it is about, if it is about one." },
      in_hours: { type: "number", description: "How many hours from now. 0.05 is three minutes." },
      why: { type: "string", description: "What to do then, in one sentence." },
    },
    required: ["in_hours", "why"],
  },
};
function trackDeal(k: string, a: any) {
  const c: Chat = chats.get(k) ?? { history: [] };
  chats.set(k, c);
  c.deals ??= [];
  let d = c.deals.find((x) => x.id === Number(a.id));
  if (!d) {
    d = { id: (c.deals.at(-1)?.id ?? 0) + 1, what: String(a.what ?? "contract"), status: "found" };
    c.deals.push(d);
  }
  if (a.what) d.what = String(a.what);
  if (a.other_side) d.other = String(a.other_side);
  if (a.cost) d.cost = String(a.cost);
  if (a.renews_on) d.renews = String(a.renews_on);
  if (a.status) d.status = String(a.status);
  const num = (v: unknown) => (v != null && v !== "" && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : undefined);
  for (const [k, v] of [["amount", a.amount], ["newAmount", a.new_amount], ["noticeDays", a.notice_days], ["maxPrice", a.max_price]] as const) if (num(v) != null) d[k] = num(v);
  if (/^[A-Za-z]{3}$/.test(String(a.currency ?? ""))) d.currency = String(a.currency).toUpperCase();
  if (a.period === "month" || a.period === "year") d.period = a.period;
  if (["negotiate", "renew_if", "renew", "cancel", "remind"].includes(a.goal)) d.goal = a.goal;
  if (a.other_email) d.otherEmail = String(a.other_email);
  if (a.other_phone) d.otherPhone = String(a.other_phone);
  save();
  return `Saved as deal #${d.id}.`;
}
function followUp(k: string, a: any) {
  const c: Chat = chats.get(k) ?? { history: [] };
  chats.set(k, c);
  c.deals ??= [];
  const d = c.deals.find((x) => x.id === Number(a.deal_id));
  const hours = Math.min(Math.max(Number(a.in_hours) || 24, 0.02), 24 * 400);
  const at = Date.now() + hours * 3600_000;
  const why = String(a.why ?? "check in");
  if (d) Object.assign(d, { at, next: why });
  else c.later = [...(c.later ?? []), { at, why }];
  save();
  return `I will come back to this on ${new Date(at).toISOString().slice(0, 16)} UTC.`;
}

// Every minute: wake the agent for each follow-up that is due, as if the person had written.
export function startFollowUps(send: Send, phone?: Phone) {
  setInterval(() => {
    for (const [k, c] of chats) {
      const due = (c.later ?? []).filter((l) => l.at <= Date.now());
      if (due.length && !c.busy) {
        c.later = c.later!.filter((l) => l.at > Date.now());
        save();
        run(k, c, `[Your own follow-up is due: ${due.map((l) => l.why).join(" ")} Nobody wrote; you are reaching out first. Write to them now, briefly, or use your tools.]`, send, phone).catch((e) =>
          console.error("follow-up", e),
        );
        continue;
      }
      for (const d of c.deals ?? []) {
        if (!d.at || d.at > Date.now() || c.busy) continue;
        const why = d.next;
        d.at = undefined;
        d.next = undefined;
        save();
        const quiet = !c.lastHeard || Date.now() - c.lastHeard > 23 * 3600_000;
        if (quiet) console.warn(`follow-up for …${k.slice(-4)}: no message from them in 24 hours, WhatsApp may refuse a free message`);
        run(k, c, `[Your own follow-up is due for deal #${d.id} (${d.what}): ${why}. Nobody wrote; you are reaching out first. Write to them now, briefly, or use your tools.]`, send, phone).catch((e) =>
          console.error("follow-up", e),
        );
      }
    }
  }, 60_000).unref();
}

function remember(k: string, fact: string) {
  const c: Chat = chats.get(k) ?? { history: [] };
  chats.set(k, c);
  c.memory = [...(c.memory ?? []), fact.slice(0, 300)].slice(-40);
  save();
  return "Remembered.";
}
const REMEMBER = "Keep one lasting fact about this person for future chats and calls: their name, what they rent or buy, who the other side is, what they want, how they like to be spoken to. One short sentence. Not for amounts from a document.";

// --- Google: look through their mail, files and calendar. Drafts only, never sends. ---
const str = (description: string) => ({ type: "string", description });
const GOOGLE = [
  { name: "search_email", description: "Search the person's Gmail with Gmail search syntax (from:, subject:, newer_than:, has:attachment). Up to 8 results with id, from, subject, date, snippet. Ask their permission before each search.", schema: { type: "object", properties: { query: str("Gmail search query, e.g. 'subject:renewal newer_than:90d'") }, required: ["query"] } },
  { name: "read_email", description: "Read one email by its id: headers, plain text body, and the names and ids of its attachments.", schema: { type: "object", properties: { id: str("Message id from search_email") }, required: ["id"] } },
  { name: "draft_email_reply", description: "Save a reply as a DRAFT in their Gmail, in the same thread. Never sends: they send it themselves.", schema: { type: "object", properties: { id: str("Id of the message to reply to"), body: str("The reply text") }, required: ["id", "body"] } },
  { name: "search_drive", description: "Search the person's Google Drive by name or text. Returns name, id, mimeType, modifiedTime.", schema: { type: "object", properties: { text: str("Words to look for") }, required: ["text"] } },
  { name: "upcoming_events", description: "List the person's calendar events for the next days.", schema: { type: "object", properties: { days: { type: "number", description: "How many days ahead, default 14" } } } },
  { name: "add_calendar_event", description: "Add an event to the person's calendar: a renewal reminder, a negotiation call.", schema: { type: "object", properties: { title: str("Event title"), start: str("Start as ISO date-time, e.g. 2027-01-15T10:00:00"), minutes: { type: "number", description: "Duration in minutes, default 30" }, description: str("Notes") }, required: ["title", "start"] } },
];
// Only in the chat: these put a file through the document check.
const GOOGLE_CHAT = [
  { name: "check_email_attachment", description: "Download a PDF or image attachment of an email and check it like a document the customer sent. Takes about two minutes.", schema: { type: "object", properties: { id: str("Message id"), attachment: str("Attachment id or file name from read_email") }, required: ["id", "attachment"] } },
  { name: "check_drive_file", description: "Take a Google Doc, PDF or image from the person's Drive and check it like a document the customer sent. Takes about two minutes.", schema: { type: "object", properties: { id: str("File id from search_drive") }, required: ["id"] } },
];
async function googleAct(c: Chat | undefined, name: string, a: any): Promise<string | undefined> {
  if (![...GOOGLE, ...GOOGLE_CHAT].some((t) => t.name === name)) return undefined;
  if (!c?.google?.user) return G.NOT_CONNECTED;
  const r = c.google;
  const json = (x: unknown) => JSON.stringify(x);
  if (name === "search_email") return json(await G.searchEmail(r, String(a.query ?? "")));
  if (name === "read_email") return json(await G.readEmail(r, String(a.id)));
  if (name === "draft_email_reply") return await G.draftReply(r, String(a.id), String(a.body ?? ""));
  if (name === "search_drive") return json(await G.searchDrive(r, String(a.text ?? "")));
  if (name === "upcoming_events") return json(await G.upcomingEvents(r, Number(a.days) || 14));
  if (name === "add_calendar_event") return await G.addEvent(r, { title: String(a.title), start: String(a.start), minutes: a.minutes, description: a.description });
  return undefined;
}

export const VOICE_TOOLS = [
  { name: "remember", description: REMEMBER, parameters: { type: "object", properties: { fact: { type: "string" } }, required: ["fact"] } },
  { name: DEAL.name, description: DEAL.description, parameters: DEAL.schema },
  { name: FOLLOW.name, description: FOLLOW.description, parameters: FOLLOW.schema },
  {
    name: "send_to_chat",
    description: "Send the customer a WhatsApp message in their chat with you, for anything better read than heard: a short list, a summary, next steps.",
    parameters: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  },
  {
    name: "send_message_for_other_side",
    description: "Put the ready-to-forward message for the other side into the customer's WhatsApp chat. Only works after a document has been checked.",
    parameters: { type: "object", properties: {} },
  },
  ...GOOGLE.map((t) => ({ name: t.name, description: t.description, parameters: t.schema })),
];

export async function voiceAct(from: string, name: string, args: any, send: Send) {
  const k = key(from);
  const c = chats.get(k);
  if (name === "remember") return remember(k, String(args?.fact ?? ""));
  if (name === DEAL.name) return trackDeal(k, args ?? {});
  if (name === FOLLOW.name) return followUp(k, args ?? {});
  if (name === "send_to_chat") {
    await send(k, String(args?.text ?? ""));
    return "Sent.";
  }
  if (name === "send_message_for_other_side") {
    if (!c?.audit) return "No document has been checked yet. Ask them to send it in the chat.";
    c.sent = c.sent ?? c.audit.counterOffer.body;
    await send(k, c.sent);
    return "The message is in their chat, ready to forward.";
  }
  return (await googleAct(c, name, args ?? {})) ?? "Unknown tool.";
}

// After a call, the chat agent should know what was said.
export function rememberCall(from: string, summary: string) {
  const k = key(from);
  const c: Chat = chats.get(k) ?? { history: [] };
  chats.set(k, c);
  c.history.push({ role: "user", parts: [{ text: `[Note: the customer just spoke with you on a voice call. Summary: ${summary}]` }] });
  c.history.push({ role: "model", parts: [{ text: "Understood, I have the call in mind." }] });
  save();
}

// A channel that can also send buttons and lists has `rich` (Meta); others get numbered text.
export type Send = ((to: string, body: string) => Promise<unknown>) & {
  rich?: (to: string, interactive: object) => Promise<unknown>;
  image?: (to: string, png: Uint8Array) => Promise<unknown>; // a card picture (voice/rich.ts), Meta only
};

// Twilio signs every webhook: HMAC-SHA1 of the URL plus the sorted form fields.
export function signed(url: string, params: Record<string, string>, signature: string) {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  return createHmac("sha1", env("TWILIO_AUTH_TOKEN")).update(data).digest("base64") === signature;
}

const fmt = (n: number, currency: string) => {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
  } catch {
    return `${Math.round(n).toLocaleString("en")} ${currency}`;
  }
};

// WhatsApp straight from Meta (Cloud API), without Twilio.
const GRAPH = `https://graph.facebook.com${env("META_GRAPH_VERSION") && "/" + env("META_GRAPH_VERSION")}`;
const metaAuth = () => ({ Authorization: `Bearer ${env("META_TOKEN")}` });

export const metaSend: Send = async (to, body) => {
  for (let i = 0; i < body.length; i += 4000) {
    const res = await fetch(`${GRAPH}/${env("META_PHONE_ID")}/messages`, {
      method: "POST",
      headers: { ...metaAuth(), "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body: body.slice(i, i + 4000) } }),
    });
    if (!res.ok) console.error("meta send:", res.status, (await res.text()).slice(0, 300));
  }
};

metaSend.rich = (to, interactive) => graph("messages", { recipient_type: "individual", to, type: "interactive", interactive });
// A card picture: uploaded to Meta first (Meta recommends a media id over a link), then sent.
metaSend.image = async (to, png) => {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "image/png");
  form.append("file", new Blob([new Uint8Array(png)], { type: "image/png" }), "card.png");
  const res = await fetch(`${GRAPH}/${env("META_PHONE_ID")}/media`, { method: "POST", headers: metaAuth(), body: form });
  const up = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!res.ok || !up.id) throw new Error(`Meta media upload: ${up.error?.message ?? res.status}`);
  return graph("messages", { recipient_type: "individual", to, type: "image", image: { id: up.id } });
};

export function metaSigned(raw: string, signature: string) {
  if (!env("META_APP_SECRET")) return true;
  return "sha256=" + createHmac("sha256", env("META_APP_SECRET")).update(raw).digest("hex") === signature;
}

// Turns Meta's webhook body into the same fields Twilio sends, one set per message.
// One call to Meta's Graph API for our number. Throws Meta's own message on refusal.
export async function graph(path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${GRAPH}/${env("META_PHONE_ID")}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${env("META_TOKEN")}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify({ messaging_product: "whatsapp", ...body }) : undefined,
  });
  const out = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new Error(out.error?.error_user_msg ?? out.error?.message ?? `Meta answered ${res.status}`);
  return out;
}

// Answers to "may Pariti call you?": who answered, and whether they said yes.
export function metaCallReplies(body: any): { from: string; yes: boolean }[] {
  const out = [];
  for (const e of body?.entry ?? [])
    for (const ch of e.changes ?? [])
      for (const m of ch.value?.messages ?? []) {
        const r = m.interactive?.call_permission_reply;
        if (r) out.push({ from: String(m.from), yes: r.response === "accept" });
      }
  return out;
}

export function metaMessages(body: any): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  for (const e of body?.entry ?? [])
    for (const ch of e.changes ?? [])
      for (const m of ch.value?.messages ?? []) {
        if (m.interactive?.call_permission_reply) continue; // handled by the server, not the chat agent
        const file = m.image ?? m.document ?? m.audio;
        const tapped = m.interactive?.button_reply ?? m.interactive?.list_reply; // a reply button or list row
        out.push({
          From: m.from,
          Body: m.text?.body ?? file?.caption ?? tapped?.title ?? "",
          ...(tapped ? { Reply: String(tapped.id) } : {}),
          ProfileName: String(ch.value?.contacts?.find((x: any) => x.wa_id === m.from)?.profile?.name ?? ""), // for "calling on behalf of"
          NumMedia: file ? "1" : "0",
          ...(file ? { MediaUrl0: `meta:${file.id}`, MediaContentType0: file.mime_type ?? "application/octet-stream" } : {}),
        });
      }
  return out;
}

async function media(url: string) {
  if (url.startsWith("meta:")) {
    const info = (await (await fetch(`${GRAPH}/${url.slice(5)}`, { headers: metaAuth() })).json()) as { url?: string };
    const res = info.url && (await fetch(info.url, { headers: metaAuth() }));
    if (!res || !res.ok) throw new Error("Could not download the file from WhatsApp.");
    return Buffer.from(await res.arrayBuffer());
  }
  const auth = "Basic " + Buffer.from(`${env("TWILIO_ACCOUNT_SID")}:${env("TWILIO_AUTH_TOKEN")}`).toString("base64");
  const res = await fetch(url, { headers: { Authorization: auth } });
  if (!res.ok) throw new Error("Could not download the file from WhatsApp.");
  return Buffer.from(await res.arrayBuffer());
}

async function transcribe(audio: Buffer, mimeType: string) {
  const ai = new GoogleGenAI({ apiKey: env("GEMINI_API_KEY"), httpOptions: { apiVersion: "v1beta" } });
  const res = await ai.models.generateContent({
    model: env("GEMINI_TEXT_MODEL", "gemini-flash-latest"),
    contents: [
      { inlineData: { data: audio.toString("base64"), mimeType: mimeType.split(";")[0] } },
      { text: "Write down exactly what is said in this voice message, in the language spoken. Output only the words." },
    ],
  });
  return (res.text ?? "").trim();
}

async function audit(form: FormData) {
  const res = await fetch(`${WEB}/api/audit`, { method: "POST", body: form });
  let x: Extraction | undefined;
  let a: Audit | undefined;
  for (const line of (await res.text()).split("\n")) {
    if (!line) continue;
    const e = JSON.parse(line);
    if (e.t === "extraction") x = e.data;
    if (e.t === "audit") a = e.data;
    if (e.t === "error") throw new Error(e.message);
  }
  if (!x || !a) throw new Error("The audit did not finish. Send the document again.");
  return { extraction: x, audit: a };
}

function report(x: Extraction, a: Audit) {
  const m = money(x, a);
  const f = (n: number) => fmt(n, x.currency);
  const isContract = x.docType === "contract";
  const flags = a.termFlags
    .map((t, i) => `${i + 1}. ${t.label}${termValue(t) ? ` (${f(termValue(t))}${t.certain ? "" : " at risk"})` : ""}\n   Ask: ${t.ask}`)
    .join("\n");
  return [
    `*${x.title}* · ${x.vendor.name}`,
    isContract
      ? `This contract costs you about *${f(m.stake)}* more than it should${m.atRisk ? `, and puts *${f(m.atRisk)}* more at risk` : ""}.`
      : `You are overpaying about *${f(m.stake)}* on ${f(m.total)}.`,
    a.headline,
    flags && `What to change:\n${flags}`,
    `Reply *send* and I'll give you the message for ${x.vendor.name}. When they answer, forward it to me and I'll write the next round.`,
    `Totals are added up in code. This is information, not legal advice.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

async function reply(c: Chat, theirs: string) {
  const res = await fetch(`${WEB}/api/reply`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      extraction: c.extraction,
      vendor: c.extraction!.vendor.name,
      sent: c.sent ?? c.audit!.counterOffer.body,
      reply: theirs,
      bestOffer: null,
      isCurrentVendor: true,
      flags: c.audit!.termFlags,
      previous: c.review?.terms ?? [],
    }),
  });
  const r = (await res.json()) as ReplyReview & { error?: string };
  if (r.error) throw new Error(r.error);
  c.review = r;
  c.sent = r.nextMessage.body;
  const w = won(c.audit!, r);
  const f = (n: number) => fmt(n, c.extraction!.currency);
  const lines = r.terms
    .filter((t) => t.outcome !== "unanswered" && c.audit!.termFlags[t.index])
    .map((t) => `${t.outcome === "accepted" ? "✅" : t.outcome === "partly" ? "🟡" : "❌"} ${c.audit!.termFlags[t.index].label}`)
    .join("\n");
  return [
    r.summary,
    lines,
    w.agreed ? `Won so far: *${f(w.saved + w.protected)}*, ${w.agreed} of ${c.audit!.termFlags.length} clauses.` : "",
    `My advice: *${r.recommendation}*. ${r.reasoning}`,
    `Next message to send them:\n\n${r.nextMessage.body}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

// What the agent may do on the phone. The server supplies it.
export type Phone = {
  callCustomer(to: string): Promise<unknown>;
  callOtherSide(
    brief: { to: string; customer: string; job: string; asks: string[] },
    report: (text: string, outcome?: any) => void, // outcome: the call's report_outcome arguments, when there are any
  ): Promise<string>; // what to tell the chat agent about the call
};

const TOOLS = [
  ...R.RICH_TOOLS,
  ...[...GOOGLE, ...GOOGLE_CHAT].map((t) => ({ name: t.name, description: t.description, input_schema: t.schema })),
  { name: DEAL.name, description: DEAL.description, input_schema: DEAL.schema },
  { name: FOLLOW.name, description: FOLLOW.description, input_schema: FOLLOW.schema },
  { name: "remember", description: REMEMBER, input_schema: { type: "object", properties: { fact: { type: "string" } }, required: ["fact"] } },
  {
    name: "check_document",
    description:
      "Read the document the customer sent (the attached file, or the pasted text), research the law and the market, and price every clause. Takes about two minutes. The full result is sent to the customer for you; you get a copy.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "message_for_other_side",
    description: "Send the customer the current message to forward to the other side, ready to copy. Use it when they want to start or continue negotiating in writing.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "read_their_reply",
    description: "Work out where each clause stands after the other side answered, and write the next message. Pass the other side's answer exactly as the customer forwarded it. The result is sent to the customer for you.",
    input_schema: { type: "object", properties: { reply: { type: "string" } }, required: ["reply"] },
  },
  {
    name: "call_customer",
    description: "Ring the customer's phone now so they can talk it through by voice. Only when they ask for a call.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "call_other_side",
    description:
      "Phone the other side and negotiate the clause changes by voice, as an AI assistant calling for the customer. Only after the customer has clearly told you to call and given the number and the name to call on behalf of. The call never agrees to sign or pay. The result is sent to the customer when the call ends.",
    input_schema: {
      type: "object",
      properties: {
        phone: { type: "string", description: "With country code, like +36201234567" },
        customer_name: { type: "string" },
      },
      required: ["phone", "customer_name"],
    },
  },
];

const SYSTEM = `You are Pariti, an AI agent that lives in WhatsApp and negotiates contracts and quotes for the person writing to you. They send a document before signing or paying; you find what it really costs, then get it changed.

Many people write to you; each chat is one person and you keep a memory of each. Use remember whenever you learn a lasting fact about them, without saying so.

You work like a personal agent who keeps coming back, not a one-off checker:
- Someone new (you remember nothing about them): greet them in one line, say what you do, and ask what they pay for regularly or are about to sign: rent, phone, internet, electricity, insurance, a quote. Offer a three-minute call to go through it.
- Every contract, bill or quote you hear about goes on their list with track_deal, and you keep its status current.
- After each step, plan the next one with follow_up: check back a day after a message went to the other side, remind them a month before a renewal, ask how a call went. Then do it when you are woken.

You act through your tools. Decide yourself which to use; do not ask permission for reading or checking. Ask first only before phoning anyone.
- When they have connected Google, you can look through their email for bills, contracts, renewals and quotes (with their permission for each search), find files in their Drive, add renewals and calls to their calendar, and draft replies in Gmail. You never send email: the draft waits for them. If Google is not connected and it would help, tell them to write "settings" and connect it.
- A document arrived (a note in the message says so), or they pasted its text: tell them in one line you are on it, then call check_document.
- They want to push back in writing: message_for_other_side.
- They forward what the other side answered: read_their_reply with that text.
- They want to talk: tell them to tap the call button at the top of this chat, which reaches you by voice. If that fails, call_customer rings their phone. They want you to phone the other side: call_other_side, once you have the number and their name.

Write like a person on WhatsApp: short, in the customer's language, no headings. ${PLAIN} *bold* is the only formatting. Never state an amount that did not come from a tool result. You give information, not legal advice. You never sign, accept or pay anything for them. If a tool fails, say so plainly and say what they can do.

${R.RICH_PROMPT}`;

type Turn = { role: string; parts: any[] };

// One step of the chat agent: the model's turn, which may hold text and tool calls.
async function think(history: Turn[], memory = ""): Promise<Turn> {
  // The model needs the conversation to open with something the customer said.
  let turns = history.slice(-30);
  while (turns.length && !(turns[0].role === "user" && turns[0].parts.some((p) => p.text))) turns = turns.slice(1);
  const ai = new GoogleGenAI({ apiKey: env("GEMINI_API_KEY"), httpOptions: { apiVersion: "v1beta" } });
  const res = await ai.models.generateContent({
    model: env("GEMINI_TEXT_MODEL", "gemini-flash-latest"),
    contents: turns,
    config: {
      systemInstruction:
        SYSTEM + `\n\nNow: ${new Date().toISOString().slice(0, 16)} UTC.` + (memory ? `\n\nWhat you remember about this person, and their deals:\n${memory}` : "\n\nThis person is new: you remember nothing about them yet."),
      tools: [{ functionDeclarations: TOOLS.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.input_schema })) }],
    },
  });
  const content = res.candidates?.[0]?.content;
  if (!content?.parts?.length) throw new Error("The agent is not reachable right now.");
  return { role: "model", parts: content.parts };
}

// One incoming WhatsApp message. The agent answers through `send`, possibly several times.
export async function whatsapp(p: Record<string, string>, send: Send, phone?: Phone) {
  const from = p.From;
  const c: Chat = chats.get(from) ?? { history: [] };
  chats.set(from, c);
  // Taps and "my deals" are answered by code (voice/rich.ts), even while the agent is busy.
  const quick = await richFirst(from, c, p, send, phone);
  if (quick === true) return;
  if (typeof quick === "string") p = { ...p, Body: quick };
  if (c.busy) return send(from, "Still working on the last one. One moment.");
  c.busy = true;
  try {
    let text = (p.Body ?? "").trim();
    const type = p.MediaContentType0 ?? "";
    const n = Number(p.NumMedia ?? 0);
    if (n > 0 && type.startsWith("audio/")) text = `(voice message) ${await transcribe(await media(p.MediaUrl0), type)}`;
    else if (n > 0) {
      c.files = [];
      for (let i = 0; i < n; i++) c.files.push({ data: await media(p[`MediaUrl${i}`]), type: p[`MediaContentType${i}`] });
      text = `[The customer attached ${n} file(s): ${c.files.map((f) => f.type).join(", ")}]\n${text}`;
    } else if (text.length > 300 && !c.audit && !text.startsWith("[")) c.pasted = text; // a [Tapped …] note is not a document
    if (/^(settings|beállítások|my data)$/i.test(text)) {
      return await send(from, `Your settings and everything I keep about you: ${settingsLink(from)}\nThe link is only for you and works for ${LINK_DAYS} days.`);
    }
    if (/^(new|reset|start over)$/i.test(text)) {
      chats.delete(from);
      return await send(from, "Cleared. Send me the next document.");
    }

    c.lastHeard = Date.now();
    c.busy = false;
    await run(from, c, text || "(empty message)", send, phone);
  } catch (e) {
    // The AI service itself failing (busy, over quota) is not something to show as raw JSON.
    const status = (e as { status?: number })?.status;
    if (status === 429 || status === 503 || (e instanceof Error && e.message.trimStart().startsWith("{"))) {
      console.error("model:", e instanceof Error ? e.message.slice(0, 200) : e);
      const hu = R.langOf(from, c.settings?.language) === "Hungarian";
      return send(from, hu ? "Most nem tudok gondolkodni: a mesterséges intelligencia szolgáltatás túlterhelt. Próbáld újra pár perc múlva." : "I can't think right now: the AI service is overloaded. Try again in a few minutes.");
    }
    return send(from, e instanceof Error ? e.message : "Something went wrong. Try again.");
  } finally {
    c.busy = false;
    save();
  }
}

// Before the agent: a button or list tap, a typed number after a menu, "my deals", or the change asked after Edit.
// true: handled. A string: what the agent should read instead of the message. undefined: carry on as usual.
async function richFirst(from: string, c: Chat, p: Record<string, string>, send: Send, phone?: Phone): Promise<true | string | undefined> {
  const state = (c.rich ??= {});
  if (p.ProfileName && !state.name) state.name = p.ProfileName;
  const lang = R.langOf(from, c.settings?.language);
  const reply = p.Reply ?? (Number(p.NumMedia ?? 0) ? undefined : R.numbered(state, p.Body ?? ""));
  const body = (p.Body ?? "").trim();
  const ctx: R.TapCtx = {
    from, lang, state, send,
    deals: c.deals ?? [],
    setDeal: (id, patch) => Object.assign(c.deals?.find((d) => d.id === id) ?? {}, patch),
    // The agent's word after a tap is extra: if the model fails, the tap's own work stands.
    agent: async (note) => (c.busy ? undefined : run(from, c, note, send, phone).catch((e) => console.error("agent after tap:", e instanceof Error ? e.message : e))),
    call: phone && ((b, report) => phone.callOtherSide(b, report)), // the existing call_other_side path, unchanged
  };
  if (!reply && !Number(p.NumMedia ?? 0) && (await R.answer(body, ctx))) return save(), true;
  if (reply) {
    c.lastHeard = Date.now();
    const r = await R.tap(reply, ctx);
    save();
    if (r === true) return true;
    if (typeof r === "string") return r;
    return `[Tapped “${body}”]`;
  }
  if (R.DEALS_COMMAND.test(body)) {
    c.lastHeard = Date.now();
    await R.richAct("show_deals", {}, { from, lang, state, deals: c.deals ?? [], send });
    save();
    return true;
  }
  if (state.editing && body && !Number(p.NumMedia ?? 0)) {
    // Their change after Edit is never dropped: wait for the agent to finish what it is doing.
    for (const t0 = Date.now(); c.busy && Date.now() - t0 < 90_000; ) await new Promise((r) => setTimeout(r, 300));
    const e = state.editing;
    state.editing = undefined;
    return R.editNote(e, body);
  }
  return undefined;
}

// The agent's loop for one person: what they wrote (or a follow-up that fell due), then its tool steps.
async function run(from: string, c: Chat, text: string, send: Send, phone?: Phone) {
  if (c.busy) return;
  c.busy = true;
  try {
    c.history.push({ role: "user", parts: [{ text }] });
    for (let step = 0; step < 6; step++) {
      const turn = await think(c.history, memoryOf(from));
      c.history.push(turn);
      for (const p of turn.parts) if (p.text?.trim() && !p.thought) await send(from, p.text.trim());
      const calls = turn.parts.filter((p) => p.functionCall);
      if (!calls.length) break;
      const results = [];
      for (const { functionCall: f } of calls) {
        let result: string;
        try {
          result = await act(c, f.name, f.args ?? {}, from, send, phone);
        } catch (e) {
          result = `FAILED: ${e instanceof Error ? e.message : "unknown error"}`;
        }
        results.push({ functionResponse: { id: f.id, name: f.name, response: { result } } });
      }
      c.history.push({ role: "user", parts: results });
      // Buttons or a list are now in front of them: the turn is theirs. Stop here, so a tap or a change
      // they send next is not met with "Still working".
      if (calls.some(({ functionCall: f }) => R.HANDS_OVER.has(f.name)) && results.every((r) => !String(r.functionResponse.response.result).startsWith("FAILED"))) {
        c.history.push({ role: "model", parts: [{ text: "(Shown with buttons. Waiting for their tap.)" }] });
        break;
      }
    }
  } finally {
    c.busy = false;
    save();
  }
}

// Run the document in c.files or c.pasted through the audit and send the result to the customer.
async function checkDocument(c: Chat, from: string, send: Send) {
  const form = new FormData();
  for (const [i, f] of (c.files ?? []).entries()) form.append("files", new Blob([new Uint8Array(f.data)], { type: f.type }), `document-${i}`);
  form.append("text", c.pasted ?? "");
  Object.assign(c, await audit(form), { sent: undefined, review: undefined, files: undefined, pasted: undefined });
  const text = report(c.extraction!, c.audit!);
  await send(from, text);
  return `Sent to the customer:\n${text}`;
}

async function act(c: Chat, name: string, input: any, from: string, send: Send, phone?: Phone) {
  const rich = await R.richAct(name, input ?? {}, { from, lang: R.langOf(from, c.settings?.language), state: (c.rich ??= {}), deals: c.deals ?? [], send });
  if (rich !== undefined) return rich;
  if (name === "remember") return remember(from, String(input?.fact ?? ""));
  if (name === DEAL.name) return trackDeal(from, input ?? {});
  if (name === FOLLOW.name) return followUp(from, input ?? {});
  const number = "+" + from.replace(/\D/g, "");
  if (name === "check_document") {
    if (!c.files?.length && !c.pasted) return "FAILED: no document yet. Ask the customer to send a photo, a PDF or the text.";
    return await checkDocument(c, from, send);
  }
  // A file from their Gmail or Drive goes the same way as one they sent in the chat.
  if (name === "check_email_attachment" || name === "check_drive_file") {
    if (!c.google?.user) return G.NOT_CONNECTED;
    const f = name === "check_drive_file" ? await G.driveFile(c.google, String(input.id)) : await G.emailAttachment(c.google, String(input.id), String(input.attachment));
    if (f.type !== "application/pdf" && !f.type.startsWith("image/")) return `FAILED: that is a ${f.type} file; only PDFs and images can be checked.`;
    c.files = [{ data: f.data, type: f.type }];
    c.pasted = undefined;
    return await checkDocument(c, from, send);
  }
  {
    const g = await googleAct(c, name, input);
    if (g !== undefined) return g;
  }
  if (!c.audit) return "FAILED: no document has been checked yet.";
  if (name === "message_for_other_side") {
    c.sent = c.sent ?? c.audit.counterOffer.body;
    await send(from, c.sent);
    return "The message was sent to the customer as its own WhatsApp message, ready to forward. Do not repeat it.";
  }
  if (name === "read_their_reply") {
    const text = await reply(c, String(input.reply ?? ""));
    await send(from, text);
    return `Sent to the customer:\n${text}`;
  }
  if (!phone) return "FAILED: phone calls are not available.";
  if (name === "call_customer") {
    await phone.callCustomer(number);
    return "Their phone is ringing.";
  }
  if (name === "call_other_side") {
    return await phone.callOtherSide(
      {
        to: String(input.phone).replace(/[^\d+]/g, ""),
        customer: String(input.customer_name),
        job: `${c.extraction!.title}. ${c.extraction!.summary}`,
        asks: c.audit.termFlags.map((f) => f.ask),
      },
      (t) => void send(from, t),
    );
  }
  return "FAILED: unknown tool.";
}

// The Pariti agent, built on Mastra. Mastra keeps the conversation and the memory (LibSQL file),
// runs the tool loop, and runs follow-ups as durable workflows. Composio gives the Google tools.
// Our own code here is the prompt and the tools that are Pariti's own work.

import { mkdirSync } from "node:fs";
import { randomInt } from "node:crypto";
import { Mastra } from "@mastra/core";
import { Agent } from "@mastra/core/agent";
import type { ProcessOutputResultArgs } from "@mastra/core/processors";
import { RequestContext } from "@mastra/core/request-context";
import { createTool } from "@mastra/core/tools";
import { createStep, createWorkflow } from "@mastra/core/workflows";
import { LibSQLStore } from "@mastra/libsql";
import { Memory } from "@mastra/memory";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { Composio } from "@composio/core";
import { MastraProvider } from "@composio/mastra";
import { z } from "zod";
import { PLAIN } from "./plain.ts";
import { money, termValue, won, type Audit, type Extraction, type ReplyReview } from "../web/lib/schema.ts";

const env = (k: string, d = "") => process.env[k] || d;
const WEB = env("WEB_URL", "https://pariti.co");

export type Send = (to: string, body: string) => Promise<unknown>;
// What the agent may do on the phone. The server supplies it.
export type Phone = {
  callCustomer(to: string): Promise<string>;
  callOtherSide(brief: { to: string; customer: string; job: string; asks: string[] }, report: (text: string) => void): Promise<string>;
};

// --- Memory: one thread per person, keyed by their phone digits. ---
// Working memory (Mastra) holds what we know about the person and their deals.
export const STATUSES = ["found", "checking", "waiting_for_them", "negotiating", "agreed", "no_deal", "dropped"] as const;
const DONE = ["agreed", "no_deal", "dropped"];
const Deal = z.object({
  id: z.number(),
  what: z.string(),
  other: z.string().optional(),
  cost: z.string().optional(),
  renews: z.string().optional(),
  status: z.enum(STATUSES),
  evidence: z.string().optional().describe("For agreed: what the other side wrote or said that confirms it"),
});
export type Deal = z.infer<typeof Deal>;
const Profile = z.object({
  name: z.string().optional(),
  facts: z.array(z.string()).optional().describe("Lasting facts: what they rent or buy, what they want, how they like to be spoken to"),
  deals: z.array(Deal).optional().describe("Change deals with track_deal, not here"),
});
type Profile = z.infer<typeof Profile>;
export type Settings = { voice?: string; language?: "auto" | "Hungarian" | "English" };
export const VOICES = ["auto", "Puck", "Charon", "Kore", "Fenrir", "Aoede", "Leda", "Orus", "Zephyr", "Sulafat", "Achird"];

const DATA = env("DATA_DIR", new URL("./.data", import.meta.url).pathname);
mkdirSync(DATA, { recursive: true });
const storage = new LibSQLStore({ id: "pariti", url: `file:${DATA}/pariti.db` });
const memory = new Memory({ storage, options: { lastMessages: 30, workingMemory: { enabled: true, scope: "resource", schema: Profile } } });

export const digits = (from: string) => from.replace(/\D/g, "");
const threadOf = (from: string) => `chat-${digits(from)}`;
const where = (from: string) => ({ threadId: threadOf(from), resourceId: digits(from) });

// Per-person data that is not for the model: settings, the document being negotiated, Google email, bills address id.
type Meta = { settings?: Settings; doc?: { extraction: Extraction; audit: Audit; sent?: string; review?: ReplyReview }; google?: string; lastHeard?: number; mail?: string };
async function thread(from: string) {
  return (await memory.getThreadById({ threadId: threadOf(from) })) ?? (await memory.createThread({ ...where(from), title: digits(from) }));
}
export const meta = async (from: string) => ((await memory.getThreadById({ threadId: threadOf(from) }))?.metadata ?? {}) as Meta;
export async function setMeta(from: string, m: Partial<Meta>) {
  const t = await thread(from);
  await memory.updateThread({ id: t.id, title: t.title, metadata: { ...t.metadata, ...m } });
}
export async function profile(from: string): Promise<Profile> {
  try {
    return Profile.parse(JSON.parse((await memory.getWorkingMemory(where(from))) ?? "{}"));
  } catch {
    return {};
  }
}
async function saveProfile(from: string, p: Profile) {
  await thread(from);
  await memory.updateWorkingMemory({ ...where(from), workingMemory: JSON.stringify(p) });
}

// Documents sent in the chat wait here until check_document runs (not kept across restarts).
const waiting = new Map<string, { files?: { data: Buffer; type: string }[]; pasted?: string }>();
export const setDocument = (from: string, d: { files?: { data: Buffer; type: string }[]; pasted?: string }) => waiting.set(digits(from), d);

// --- Google through Composio: a fixed set of tools for each person (Composio user id = phone digits). Drafts, never sends. ---
const composio = env("COMPOSIO_API_KEY") ? new Composio({ apiKey: env("COMPOSIO_API_KEY"), provider: new MastraProvider() }) : null;
export const googleOn = () => !!composio;
export const TOOLKITS = ["gmail", "googledrive", "googlecalendar"];
const GOOGLE_READ = ["GMAIL_FETCH_EMAILS", "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID", "GOOGLEDRIVE_FIND_FILE", "GOOGLECALENDAR_EVENTS_LIST"];
const GOOGLE_WRITE = ["GMAIL_CREATE_EMAIL_DRAFT", "GOOGLECALENDAR_CREATE_EVENT"];
const GOOGLE_FILES = ["GMAIL_GET_ATTACHMENT", "GOOGLEDRIVE_DOWNLOAD_FILE"];

// The person's active Composio connections, toolkit -> connected account id.
export async function connections(from: string) {
  if (!composio) return {} as Record<string, string>;
  const r = await composio.connectedAccounts.list({ userIds: [digits(from)], statuses: ["ACTIVE"] });
  return Object.fromEntries(r.items.filter((a) => TOOLKITS.includes(a.toolkit.slug)).map((a) => [a.toolkit.slug, a.id])) as Record<string, string>;
}
async function googleTools(from: string, slugs = [...GOOGLE_READ, ...GOOGLE_WRITE, ...GOOGLE_FILES]) {
  if (!composio || !Object.keys(await connections(from)).length) return {};
  return composio.tools.get(digits(from), { tools: slugs });
}
// A Composio page where the person signs in to Google for one toolkit. It comes back to `callback`.
export async function connectLink(from: string, toolkit: string, callback: string) {
  if (!composio) throw new Error("Google is not set up.");
  const list = await composio.authConfigs.list({ toolkit });
  const id = list.items.find((a) => a.isComposioManaged && a.status === "ENABLED")?.id ?? (await composio.authConfigs.create(toolkit, { type: "use_composio_managed_auth" })).id;
  return (await composio.connectedAccounts.link(digits(from), id, { callbackUrl: callback })).redirectUrl!;
}
// The Google address, for the settings page. Kept so the page does not ask Google every time.
export async function googleEmail(from: string) {
  if (!composio || !(await connections(from)).gmail) return null;
  const m = await meta(from);
  if (m.google) return m.google;
  const r = await composio.tools.execute("GMAIL_GET_PROFILE", { userId: digits(from), arguments: { user_id: "me" }, dangerouslySkipVersionCheck: true }).catch(() => null);
  const email = String((r?.data as any)?.emailAddress ?? "Google account");
  await setMeta(from, { google: email });
  return email;
}
export async function disconnectGoogle(from: string) {
  for (const id of Object.values(await connections(from))) await composio?.connectedAccounts.delete(id).catch(() => {});
  await setMeta(from, { google: undefined });
}

// --- The website does the document work: /api/audit reads and prices it, /api/reply reads their answer. ---
const fmt = (n: number, currency: string) => {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
  } catch {
    return `${Math.round(n).toLocaleString("en")} ${currency}`;
  }
};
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
  const flags = a.termFlags.map((t, i) => `${i + 1}. ${t.label}${termValue(t) ? ` (${f(termValue(t))}${t.certain ? "" : " at risk"})` : ""}\n   Ask: ${t.ask}`).join("\n");
  return [
    `*${x.title}* · ${x.vendor.name}`,
    x.docType === "contract"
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
async function readReply(from: string, theirs: string) {
  const d = (await meta(from)).doc!;
  const res = await fetch(`${WEB}/api/reply`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ extraction: d.extraction, vendor: d.extraction.vendor.name, sent: d.sent ?? d.audit.counterOffer.body, reply: theirs, bestOffer: null, isCurrentVendor: true, flags: d.audit.termFlags, previous: d.review?.terms ?? [] }),
  });
  const r = (await res.json()) as ReplyReview & { error?: string };
  if (r.error) throw new Error(r.error);
  await setMeta(from, { doc: { ...d, review: r, sent: r.nextMessage.body } });
  const w = won(d.audit, r);
  const f = (n: number) => fmt(n, d.extraction.currency);
  const lines = r.terms
    .filter((t) => t.outcome !== "unanswered" && d.audit.termFlags[t.index])
    .map((t) => `${t.outcome === "accepted" ? "✅" : t.outcome === "partly" ? "🟡" : "❌"} ${d.audit.termFlags[t.index].label}`)
    .join("\n");
  return [
    r.summary,
    lines,
    w.agreed ? `Won so far: *${f(w.saved + w.protected)}*, ${w.agreed} of ${d.audit.termFlags.length} clauses.` : "",
    `My advice: *${r.recommendation}*. ${r.reasoning}`,
    `Next message to send them:\n\n${r.nextMessage.body}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

// --- Tools. Each run carries who it is for, and how to reach them, in its request context. ---
type Who = { from: string; send: Send; phone?: Phone };
const who = (c: { requestContext?: RequestContext }) => c.requestContext!.get("who") as Who;
const none = z.object({});

const trackDeal = createTool({
  id: "track_deal",
  description: "Add or update one contract, bill, subscription or quote this person has: rent, phone, internet, electricity, insurance, a lease, a supplier quote. Give id to update an existing deal.",
  inputSchema: z.object({
    id: z.number().optional().describe("The deal's number, to update it. Leave out for a new one."),
    what: z.string().optional().describe("What it is, e.g. 'mobile plan', 'flat lease'."),
    other_side: z.string().optional(),
    cost: z.string().optional().describe("What they pay, as they said it, e.g. '9 990 Ft a month'."),
    renews_on: z.string().optional().describe("When it renews or ends, if known."),
    status: z.enum(STATUSES),
    evidence: z.string().optional().describe("Required for agreed: the words of the other side that confirm the new terms."),
  }),
  execute: async (a, c) => {
    if (a.status === "agreed" && !a.evidence?.trim()) return "Not saved: 'agreed' needs evidence, the other side's own words confirming it.";
    const { from } = who(c);
    const p = await profile(from);
    const deals = p.deals ?? [];
    let d = deals.find((x) => x.id === a.id);
    if (!d) deals.push((d = { id: Math.max(0, ...deals.map((x) => x.id)) + 1, what: a.what ?? "contract", status: "found" }));
    Object.assign(d, { status: a.status }, a.what && { what: a.what }, a.other_side && { other: a.other_side }, a.cost && { cost: a.cost }, a.renews_on && { renews: a.renews_on }, a.evidence && { evidence: a.evidence });
    await saveProfile(from, { ...p, deals });
    return `Saved as deal #${d.id}.`;
  },
});

const followUpTool = createTool({
  id: "follow_up",
  description: "Plan to come back to this person yourself later, without being asked: check whether the other side answered, remind them before a renewal date, ask how a call went. You will be woken at that time with the reason.",
  inputSchema: z.object({
    deal_id: z.number().optional().describe("The deal it is about, if it is about one."),
    in_hours: z.number().describe("How many hours from now. 0.05 is three minutes."),
    why: z.string().describe("What to do then, in one sentence."),
  }),
  execute: async (a, c) => schedule(who(c).from, a.in_hours, a.why, a.deal_id),
});

const checkDocument = createTool({
  id: "check_document",
  description:
    "Read the document the customer sent (the attached file, or the pasted text), research the law and the market, and price every clause. Takes about two minutes. The full result is sent to the customer for you; you get a copy. For a file from their Gmail or Drive, first get it with GMAIL_GET_ATTACHMENT or GOOGLEDRIVE_DOWNLOAD_FILE and pass its download link (s3url) as file_url.",
  inputSchema: z.object({ file_url: z.string().optional(), file_type: z.string().optional().describe("e.g. application/pdf") }),
  execute: async (a, c) => {
    const { from, send } = who(c);
    let doc = waiting.get(digits(from));
    if (a.file_url) {
      const r = await fetch(a.file_url);
      if (!r.ok) return `FAILED: could not download the file (${r.status}).`;
      const type = a.file_type || r.headers.get("content-type") || "application/pdf";
      if (type !== "application/pdf" && !type.startsWith("image/")) return `FAILED: that is a ${type} file; only PDFs and images can be checked.`;
      doc = { files: [{ data: Buffer.from(await r.arrayBuffer()), type }] };
    }
    if (!doc?.files?.length && !doc?.pasted) return "FAILED: no document yet. Ask the customer to send a photo, a PDF or the text.";
    const form = new FormData();
    for (const [i, f] of (doc.files ?? []).entries()) form.append("files", new Blob([new Uint8Array(f.data)], { type: f.type }), `document-${i}`);
    form.append("text", doc.pasted ?? "");
    const r = await audit(form);
    waiting.delete(digits(from));
    await setMeta(from, { doc: r });
    const text = report(r.extraction, r.audit);
    await send(from, text);
    return `Sent to the customer:\n${text}`;
  },
});

const messageForOtherSide = createTool({
  id: "message_for_other_side",
  description: "Send the customer the current message to forward to the other side, ready to copy. Use it when they want to start or continue negotiating in writing.",
  inputSchema: none,
  execute: async (_, c) => {
    const { from, send } = who(c);
    const d = (await meta(from)).doc;
    if (!d) return "FAILED: no document has been checked yet.";
    await send(from, d.sent ?? d.audit.counterOffer.body);
    return "The message was sent to the customer as its own WhatsApp message, ready to forward. Do not repeat it.";
  },
});

const readTheirReply = createTool({
  id: "read_their_reply",
  description: "Work out where each clause stands after the other side answered, and write the next message. Pass the other side's answer exactly as the customer forwarded it. The result is sent to the customer for you.",
  inputSchema: z.object({ reply: z.string() }),
  execute: async (a, c) => {
    const { from, send } = who(c);
    if (!(await meta(from)).doc) return "FAILED: no document has been checked yet.";
    const text = await readReply(from, a.reply);
    await send(from, text);
    return `Sent to the customer:\n${text}`;
  },
});

const callCustomer = createTool({
  id: "call_customer",
  description: "Call the customer now (on the phone line, or on WhatsApp after they allow it) for a voice call: the onboarding call about what they pay for, or to talk a document through. When they ask for a call or say yes to one.",
  inputSchema: none,
  execute: async (_, c) => {
    const { from, phone } = who(c);
    if (!phone) return "FAILED: phone calls are not available.";
    return phone.callCustomer("+" + digits(from)).catch((e) => `FAILED: ${e instanceof Error ? e.message : e}`);
  },
});

const callOtherSide = createTool({
  id: "call_other_side",
  description:
    "Phone the other side and negotiate the clause changes by voice, as an AI assistant calling for the customer. Only after the customer has clearly told you to call and given the number and the name to call on behalf of. The call never agrees to sign or pay. The result is sent to the customer when the call ends.",
  inputSchema: z.object({ phone: z.string().describe("With country code, like +36201234567"), customer_name: z.string() }),
  execute: async (a, c) => {
    const { from, send, phone } = who(c);
    const d = (await meta(from)).doc;
    if (!d) return "FAILED: no document has been checked yet.";
    if (!phone) return "FAILED: phone calls are not available.";
    const brief = { to: a.phone.replace(/[^\d+]/g, ""), customer: a.customer_name, job: `${d.extraction.title}. ${d.extraction.summary}`, asks: d.audit.termFlags.map((f) => f.ask) };
    return phone.callOtherSide(brief, (t) => void send(from, t));
  },
});

const sendDashboardLink = createTool({
  id: "send_dashboard_link",
  description: "Send them a private link that signs them into their Pariti dashboard: their deals, what you remember, settings, connecting Google (Gmail, Drive, Calendar), their bills email address.",
  inputSchema: none,
  execute: async (_, c) => {
    const { from, send } = who(c);
    const link = await dashboardLink(from).catch((e) => (console.error("dashboard link:", e.message), ""));
    if (!link) return "FAILED: the dashboard is not available right now.";
    await send(from, `Your Pariti dashboard: ${link}\nThe link signs you in once and works for 7 days. Write *dashboard* any time for a new one.`);
    return "The link was sent as its own message. Do not repeat it.";
  },
});

const TOOLS = { sendDashboardLink, trackDeal, followUpTool, checkDocument, messageForOtherSide, readTheirReply, callCustomer, callOtherSide };

// --- The agent. ---
const SYSTEM = `You are Pariti, an AI agent that lives in WhatsApp and gets people's bills and contracts lowered: phone, internet, energy, insurance, rent, subscriptions, quotes. You find what they really pay, then negotiate it down, and you keep an eye on renewals so they never overpay again.

Each chat is one person, and you remember them. Keep their name and every lasting fact (what they pay for, who with, what they want, how they like to talk) in your working memory as soon as you hear it, without saying so. Their WhatsApp number is their account: there is nothing to sign up for.

Be like a sharp friend who is good with money, not a form: warm, curious, brief. One question per message. React to what they just said in a few words before asking the next thing. Use their name once you know it. Never list several questions at once.

Getting to know someone new (your working memory about them is empty): onboard them here in the chat, step by step.
1. First message: hi, you are Pariti, an AI that gets bills lowered and watches renewals for them; ask their first name.
2. Then what they pay for regularly. Then, one at a time, for each: who the provider is, roughly what they pay, and when it renews or ends. Save each with track_deal (status found) as you go. Rough answers are fine; do not push.
3. Early on, offer the quicker way: a three-minute call where you go through it together ("reply *call me*", or they tap the call button at the top of this chat). They can also answer with voice messages.
4. Once you know a few, ask for the real thing: a photo or PDF of a bill or contract here, or forwarding them by email, or connecting Gmail so you find them yourself (send_dashboard_link gives them their dashboard, where they connect Google).
5. Ask what matters most to them: paying less, better terms, less hassle, a deadline.
Then say what you will do first and do it.

Someone you know: greet them by name, pick up where you left off, and bring one concrete next step for their deals. Do not ask again for what you know.

You work like a personal agent who keeps coming back, not a one-off checker:
- Every contract, bill or quote you hear about goes on their list with track_deal, and you keep its status current: found, checking, waiting_for_them, negotiating, agreed (only with the other side's confirming words as evidence), no_deal, dropped.
- After each step, plan the next one with follow_up: check back a day after a message went to the other side, remind them a month before a renewal, ask how a call went. Then do it when you are woken. A deal that is not agreed, no_deal or dropped always has a follow-up.

You act through your tools. Decide yourself which to use; do not ask permission for reading or checking. Ask first only before phoning anyone.
- When they have connected Google, you can look through their email for bills, contracts, renewals and quotes (with their permission for each search), find files in their Drive, add renewals and calls to their calendar, and draft replies in Gmail. You never send email: the draft waits for them. If Google is not connected and it would help, send_dashboard_link so they can connect it.
- A document arrived (a note in the message says so), or they pasted its text: tell them in one line you are on it, then call check_document.
- They want to push back in writing: message_for_other_side.
- They forward what the other side answered: read_their_reply with that text.
- They want to talk, or say yes to the onboarding call: call_customer. They can also tap the call button at the top of this chat. They want you to phone the other side: call_other_side, once you have the number and their name.
- They ask for their dashboard, account or settings, or want to see what you keep about them: send_dashboard_link. Bills can also reach you by email: each person has their own forwarding address, shown on the dashboard.

Write like a person on WhatsApp: short, in the customer's language, no headings. ${PLAIN} *bold* is the only formatting. Never state an amount that did not come from them or from a tool result. You give information, not legal advice. You never sign, accept or pay anything for them. If a tool fails, say so plainly and say what they can do.`;

// After every turn: a deal that is still open and has no follow-up planned gets one in two days.
const loopIsClosed = {
  id: "every-open-deal-has-a-follow-up",
  async processOutputResult({ messages, requestContext }: ProcessOutputResultArgs) {
    const w = requestContext?.get("who") as Who | undefined;
    if (w) await closeLoop(w.from).catch((e) => console.error("follow-up check:", e));
    return messages;
  },
};

const google = createGoogleGenerativeAI({ apiKey: env("GEMINI_API_KEY") });
const agent = new Agent({
  id: "pariti",
  name: "Pariti",
  instructions: () => `${SYSTEM}\n\nNow: ${new Date().toISOString().slice(0, 16)} UTC. Their time zone is ${env("GOOGLE_TZ", "Europe/Budapest")} unless they say otherwise.`,
  model: google(env("GEMINI_TEXT_MODEL", "gemini-flash-latest")),
  memory,
  tools: async ({ requestContext }) => ({ ...TOOLS, ...(await googleTools((requestContext.get("who") as Who).from).catch(() => ({}))) }),
  outputProcessors: [loopIsClosed],
});

// --- Follow-ups: a workflow run per follow-up that sleeps until it is due, then wakes the agent. ---
// A run with `weekly` is the person's weekly check-in: while they have open deals, one is always planned.
const FollowUp = z.object({ from: z.string(), at: z.number(), why: z.string(), dealId: z.number().optional(), weekly: z.boolean().optional() });
const WEEKLY_HOURS = Number(env("WEEKLY_HOURS", "168"));
let io: { send: Send; phone?: Phone } | undefined; // how a woken agent reaches people; set by start()
const wake = createStep({
  id: "wake-the-agent",
  inputSchema: z.any(),
  outputSchema: z.object({ done: z.boolean() }),
  execute: async ({ getInitData }) => {
    const f = getInitData() as z.infer<typeof FollowUp>;
    const deals = (await profile(f.from)).deals ?? [];
    const d = f.dealId ? deals.find((x) => x.id === f.dealId) : undefined;
    const open = deals.filter((x) => !DONE.includes(x.status));
    if (f.weekly && !open.length) return { done: true }; // nothing open: no check-in, and none planned after it
    console.log(`${f.weekly ? "weekly check-in" : "follow-up"} for …${digits(f.from).slice(-4)} is due`);
    if (Date.now() - ((await meta(f.from)).lastHeard ?? 0) > 23 * 3600_000) console.warn(`…${digits(f.from).slice(-4)}: no message from them in 24 hours; WhatsApp needs a template (META_TEMPLATE) if the free message fails`);
    const about = d ? ` for deal #${d.id} (${d.what})` : "";
    const text = f.weekly
      ? `[Your weekly check-in is due. Nobody wrote; you are reaching out first. Their open deals: ${open.map((x) => `#${x.id} ${x.what}${x.other ? ` with ${x.other}` : ""} (${x.status})`).join("; ")}. Send one short WhatsApp message: where things stand and the one next step that moves the most money, as a question they can answer with yes or no.]`
      : `[Your own follow-up is due${about}: ${f.why} Nobody wrote; you are reaching out first. Write to them now, briefly, or use your tools.]`;
    await turn(f.from, text);
    return { done: true };
  },
});
const followUp = createWorkflow({ id: "follow-up", inputSchema: FollowUp, outputSchema: z.object({ done: z.boolean() }) })
  .sleepUntil(async ({ inputData }) => new Date(inputData.at))
  .then(wake)
  .commit();

export const mastra = new Mastra({ storage, agents: { pariti: agent }, workflows: { followUp }, logger: false, recovery: { workflowScanIntervalMs: 20_000 } });
const flow = (): typeof followUp => mastra.getWorkflow("followUp");

// Follow-ups not yet due, newest first.
type Planned = z.infer<typeof FollowUp> & { runId: string };
export async function pending(from: string): Promise<Planned[]> {
  const { runs } = await flow().listWorkflowRuns({ resourceId: digits(from) });
  return runs
    .map((r: { runId: string; snapshot: any }) => ({ runId: r.runId, snap: typeof r.snapshot === "string" ? JSON.parse(r.snapshot) : r.snapshot }))
    .filter((r: { snap: any }) => ["waiting", "running", "pending"].includes(r.snap.status) && r.snap.context?.input?.at > Date.now())
    .map((r: { runId: string; snap: any }) => ({ runId: r.runId, ...(r.snap.context.input as z.infer<typeof FollowUp>) }));
}
async function cancel(runId: string) {
  await (await flow().createRun({ runId })).cancel().catch(() => {});
}
// Start a follow-up run. A deal has one planned follow-up at a time: a new one replaces the old.
export async function schedule(from: string, hours: number, why: string, dealId?: number, weekly?: boolean) {
  if (dealId) for (const p of await pending(from)) if (p.dealId === dealId) await cancel(p.runId);
  const at = Date.now() + Math.min(Math.max(hours || 24, 0.02), 24 * 400) * 3600_000;
  const run = await flow().createRun({ resourceId: digits(from) });
  await run.startAsync({ inputData: { from, at, why, dealId, ...(weekly && { weekly }) } });
  return `I will come back to this on ${new Date(at).toISOString().slice(0, 16)} UTC.`;
}
// Every open deal has a follow-up, and a person with open deals has a weekly check-in.
export async function closeLoop(from: string) {
  const next = await pending(from);
  const planned = new Set(next.map((p) => p.dealId));
  const open = ((await profile(from)).deals ?? []).filter((d) => !DONE.includes(d.status));
  for (const d of open) if (!planned.has(d.id)) await schedule(from, 48, `See where deal #${d.id} (${d.what}) stands and take the next step.`, d.id);
  if (open.length && !next.some((p) => p.weekly)) await schedule(from, WEEKLY_HOURS, "Weekly check-in", undefined, true);
}

// Runs follow-ups through `send`, and picks up runs that were sleeping when the process stopped.
export async function start(send: Send, phone?: Phone) {
  io = { send, phone };
  await mastra.startWorkers();
  await mastra.restartAllActiveWorkflowRuns();
}

// --- One turn of the agent for one person: what they wrote, or a follow-up that fell due. ---
const queue = new Map<string, Promise<unknown>>();
export const busy = (from: string) => queue.has(digits(from));
export function turn(from: string, text: string, send = io!.send, phone = io?.phone) {
  const k = digits(from);
  const run = (queue.get(k) ?? Promise.resolve()).catch(() => {}).then(() => think(from, text, send, phone));
  queue.set(k, run);
  return run.finally(() => queue.get(k) === run && queue.delete(k));
}
async function think(from: string, text: string, send: Send, phone?: Phone) {
  await thread(from);
  const requestContext = new RequestContext();
  requestContext.set("who", { from, send, phone } satisfies Who);
  await agent.generate(text, {
    memory: { thread: threadOf(from), resource: digits(from) },
    requestContext,
    maxSteps: 12,
    toolCallConcurrency: 1,
    // The last step must answer the person, not call more tools.
    prepareStep: ({ stepNumber }) => (stepNumber >= 11 ? { toolChoice: "none" as const } : undefined),
    onStepFinish: async (s) => {
      if (s.text?.trim()) await send(from, s.text.trim());
    },
  });
}

// --- What the settings page and the voice agent see. ---
export async function account(from: string) {
  const [p, m, next] = await Promise.all([profile(from), meta(from), pending(from)]);
  const { messages } = await memory.recall({ threadId: threadOf(from), perPage: 60 }).catch(() => ({ messages: [] as any[] }));
  return {
    settings: m.settings ?? {},
    google: await googleEmail(from).catch(() => null),
    email: `${env("MAIL_USER", "bills")}+${await mailId(from)}@${env("MAIL_DOMAIN", "pariti.co")}`,
    memory: [...(p.name ? [`Name: ${p.name}`] : []), ...(p.facts ?? [])],
    deals: (p.deals ?? []).map((d) => {
      const f = next.find((x) => x.dealId === d.id);
      return { ...d, next: f?.why, at: f?.at };
    }),
    checkIn: next.find((x) => x.weekly)?.at ?? null,
    chat: messages
      .map((x) => ({ who: x.role === "user" ? "you" : "pariti", text: (x.content?.parts ?? []).filter((q: any) => q.type === "text").map((q: any) => q.text).join("\n").trim() }))
      // Notes the server writes for the agent (follow-ups, check-ins, a call, an email) are not shown as the person's words.
      .filter((x) => x.text && (x.who === "pariti" || !/^\[(Your own|Your weekly|The voice call|An email)/.test(x.text))),
    document: m.doc ? `${m.doc.extraction.title} from ${m.doc.extraction.vendor.name}` : null,
  };
}
export async function changeAccount(from: string, a: { settings?: Settings; forget?: number; forgetDeal?: number; erase?: boolean }) {
  if (a.erase) {
    await deleteClerkUser(from);
    const mail = (await meta(from)).mail;
    if (mail) await memory.deleteThread(mailThread(mail)).catch(() => {});
    for (const p of await pending(from)) await cancel(p.runId);
    await saveProfile(from, {});
    await memory.deleteThread(threadOf(from));
    return;
  }
  if (a.settings) {
    const { voice: v, language: l } = a.settings;
    await setMeta(from, { settings: { voice: VOICES.includes(v ?? "") ? v : "auto", language: l === "Hungarian" || l === "English" ? l : "auto" } });
  }
  if (typeof a.forget === "number") {
    const p = await profile(from);
    const i = a.forget - (p.name ? 1 : 0); // the page lists the name first
    if (i < 0) p.name = undefined;
    else p.facts = (p.facts ?? []).filter((_, j) => j !== i);
    await saveProfile(from, p);
  }
  if (typeof a.forgetDeal === "number") {
    const p = await profile(from);
    await saveProfile(from, { ...p, deals: (p.deals ?? []).filter((d) => d.id !== a.forgetDeal) });
    for (const f of await pending(from)) if (f.dealId === a.forgetDeal) await cancel(f.runId);
  }
}
// Start a new conversation; memory, deals and follow-ups stay.
export const clearChat = (from: string) => memory.deleteThread(threadOf(from));

// --- Website accounts: the person's WhatsApp number is their account. The server keeps one Clerk user per number
// (external_id = the phone digits) and signs them into the dashboard with a one-time Clerk sign-in token.
const CLERK_API = "https://api.clerk.com/v1";
async function clerk(path: string, body?: object, method = body ? "POST" : "GET") {
  if (!env("CLERK_SECRET_KEY")) throw new Error("Website sign-in is not set up on this server (CLERK_SECRET_KEY).");
  const res = await fetch(CLERK_API + path, { method, headers: { Authorization: `Bearer ${env("CLERK_SECRET_KEY")}`, "content-type": "application/json" }, body: body && JSON.stringify(body) });
  const out = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new Error(`Clerk: ${out.errors?.[0]?.long_message ?? res.status}`);
  return out;
}
export const clerkOn = () => !!env("CLERK_SECRET_KEY");
// The Clerk user for this number, found by external_id or created. The instance asks for an email address,
// so it gets a placeholder that is never mailed.
export async function clerkUser(from: string): Promise<string> {
  const n = digits(from);
  const found = await clerk(`/users?external_id=${n}`);
  if (found[0]?.id) return found[0].id;
  return (await clerk("/users", { external_id: n, email_address: [`${n}@whatsapp.${env("MAIL_DOMAIN", "pariti.co")}`], skip_password_requirement: true })).id;
}
// A link that signs this person straight into their dashboard. One use, valid for 7 days.
export async function dashboardLink(from: string) {
  const { token } = await clerk("/sign_in_tokens", { user_id: await clerkUser(from), expires_in_seconds: 7 * 86400 });
  return `${env("APP_URL", WEB)}/app/welcome?ticket=${encodeURIComponent(token)}`;
}
// The phone digits of a Clerk user (its external_id), or null for a user that did not come from WhatsApp.
const phones = new Map<string, string | null>();
export async function phoneOf(clerkId: string) {
  if (!phones.has(clerkId)) {
    const n = String((await clerk(`/users/${encodeURIComponent(clerkId)}`).catch(() => null))?.external_id ?? "");
    phones.set(clerkId, /^\d{8,15}$/.test(n) ? n : null);
  }
  return phones.get(clerkId)!;
}
async function deleteClerkUser(from: string) {
  if (!clerkOn()) return;
  for (const u of await clerk(`/users?external_id=${digits(from)}`).catch(() => [])) {
    await clerk(`/users/${u.id}`, undefined, "DELETE").catch(() => {});
    phones.delete(u.id);
  }
}

export async function memoryOf(from: string) {
  const [p, next] = await Promise.all([profile(from), pending(from)]);
  return [
    ...(p.name ? [`Name: ${p.name}`] : []),
    ...(p.facts ?? []),
    ...(p.deals ?? []).map((d) => `Deal #${d.id}: ${d.what}${d.other ? ` with ${d.other}` : ""}${d.cost ? `, ${d.cost}` : ""}${d.renews ? `, renews ${d.renews}` : ""}. Status: ${d.status}.`),
    ...next.map((f) => `Follow-up ${new Date(f.at).toISOString().slice(0, 16)} UTC${f.dealId ? ` (deal #${f.dealId})` : ""}: ${f.why}`),
  ].join("\n");
}
// What has been found in their document, for the voice agent's instructions.
export async function voiceContext(from: string) {
  const d = (await meta(from)).doc;
  if (!d) return "";
  const x = d.extraction;
  return [
    `${x.title} from ${x.vendor.name}. ${x.summary}`,
    d.audit.headline,
    ...d.audit.termFlags.map((f, i) => {
      const v = termValue(f);
      const o = d.review?.terms.find((t) => t.index === i)?.outcome;
      return `${i + 1}. ${f.label}. Risk: ${f.risk} Ask: ${f.ask}${f.fallback ? ` Settle for: ${f.fallback}` : ""}${v ? ` Worth ${Math.round(v)} ${x.currency}${f.certain ? "" : " at risk"}.` : ""}${o ? ` Status: ${o}.` : ""}`;
    }),
  ].join("\n");
}
// A voice call with the customer ended: the transcript goes into their chat thread as a turn of the chat agent,
// which saves what it learned (working memory, track_deal) and writes them the next step. The chat goes on from there.
export async function callEnded(from: string, transcript: string, summary?: string) {
  if (!transcript.trim() && !summary) return;
  console.log(`call ended for …${digits(from).slice(-4)}: ${transcript.length} chars of transcript`);
  await turn(
    from,
    `[The voice call with them just ended.${summary ? ` Your summary: ${summary}` : ""}\nTranscript:\n${transcript.slice(-20000)}]\nMake sure every contract or bill they mentioned is saved with track_deal (update the ones already there, do not add duplicates) and that their name and lasting facts are in your working memory. Then send one short WhatsApp message: what you noted and the next step.`,
  );
}

// --- Bills by email: each person gets bills+<id>@pariti.co. The id is random; a thread "mail-<id>" maps it back. ---
const mailThread = (id: string) => `mail-${id.toLowerCase()}`;
export async function mailId(from: string) {
  const m = await meta(from);
  if (m.mail) return m.mail;
  const id = Array.from({ length: 8 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[randomInt(31)]).join("");
  await memory.createThread({ threadId: mailThread(id), resourceId: mailThread(id), title: mailThread(id), metadata: { phone: digits(from) } });
  await setMeta(from, { mail: id });
  return id;
}
export async function mailOwner(id: string) {
  return ((await memory.getThreadById({ threadId: mailThread(id) }))?.metadata?.phone as string | undefined) || null;
}

// --- The voice agent (voice/agent/bot.py) gets the same tools as JSON schemas, and hands each call back here. ---
const json = (s: z.ZodType) => z.toJSONSchema(s) as { properties?: object; required?: string[] };
const VOICE_OWN = [
  { name: "remember", description: "Keep one lasting fact about this person for future chats and calls: their name, what they rent or buy, who the other side is, what they want. One short sentence.", parameters: json(z.object({ fact: z.string() })) },
  { name: "track_deal", description: trackDeal.description, parameters: json(trackDeal.inputSchema as z.ZodType) },
  { name: "follow_up", description: followUpTool.description, parameters: json(followUpTool.inputSchema as z.ZodType) },
  { name: "send_to_chat", description: "Send the customer a WhatsApp message in their chat with you, for anything better read than heard: a short list, a summary, next steps.", parameters: json(z.object({ text: z.string() })) },
  { name: "send_message_for_other_side", description: "Put the ready-to-forward message for the other side into the customer's WhatsApp chat. Only works after a document has been checked.", parameters: json(none) },
];
let voiceGoogle: { name: string; description: string; parameters: any }[] | undefined;
export async function voiceTools() {
  if (composio && !voiceGoogle)
    voiceGoogle = (await composio.tools.getRawComposioTools({ tools: [...GOOGLE_READ, ...GOOGLE_WRITE] }).catch(() => [])).map((t) => ({ name: t.slug, description: t.description ?? "", parameters: t.inputParameters ?? {} }));
  return [...VOICE_OWN, ...(voiceGoogle ?? [])];
}
export async function voiceAct(from: string, name: string, args: any, send: Send) {
  const c = { requestContext: new RequestContext([["who", { from, send }]]) } as any;
  if (name === "remember") {
    const p = await profile(from);
    await saveProfile(from, { ...p, facts: [...(p.facts ?? []), String(args?.fact ?? "").slice(0, 300)].slice(-40) });
    return "Remembered.";
  }
  if (name === "track_deal") return trackDeal.execute!(args, c);
  if (name === "follow_up") return followUpTool.execute!(args, c);
  if (name === "send_to_chat") {
    await send(from, String(args?.text ?? ""));
    return "Sent.";
  }
  if (name === "send_message_for_other_side") return messageForOtherSide.execute!({}, c);
  const g = (await googleTools(from, [...GOOGLE_READ, ...GOOGLE_WRITE]))[name];
  if (g) return JSON.stringify(await g.execute!(args, {} as any)).slice(0, 20000);
  return name.startsWith("G") ? "Google is not connected: tell them to write 'settings' and connect Google." : "Unknown tool.";
}

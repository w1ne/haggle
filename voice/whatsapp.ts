// The agent in a WhatsApp chat. The customer sends a contract or quote (photo, PDF, pasted text
// or a voice note), gets the audit back, asks for the message to the other side, then forwards
// the other side's answer and gets the next round.
//
// It only ever writes to the customer. Messages to the other side are sent by the customer.

import { createHmac } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import { money, termValue, won, type Audit, type Extraction, type ReplyReview } from "../web/lib/schema.ts";

const env = (k: string, d = "") => process.env[k] ?? d;
const WEB = env("WEB_URL", "https://haggle.shylenkoa.workers.dev");

type Chat = { extraction?: Extraction; audit?: Audit; sent?: string; review?: ReplyReview; busy?: boolean };
const chats = new Map<string, Chat>();

export type Send = (to: string, body: string) => Promise<unknown>;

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

export function metaSigned(raw: string, signature: string) {
  if (!env("META_APP_SECRET")) return true;
  return "sha256=" + createHmac("sha256", env("META_APP_SECRET")).update(raw).digest("hex") === signature;
}

// Turns Meta's webhook body into the same fields Twilio sends, one set per message.
export function metaMessages(body: any): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  for (const e of body?.entry ?? [])
    for (const ch of e.changes ?? [])
      for (const m of ch.value?.messages ?? []) {
        const file = m.image ?? m.document ?? m.audio;
        out.push({
          From: m.from,
          Body: m.text?.body ?? file?.caption ?? "",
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
  const ai = new GoogleGenAI({ apiKey: env("GEMINI_API_KEY") });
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

// One incoming WhatsApp message. Answers through `send`, possibly several times.
export async function whatsapp(p: Record<string, string>, send: Send) {
  const from = p.From;
  const c = chats.get(from) ?? {};
  chats.set(from, c);
  if (c.busy) return send(from, "Still working on the last one. One moment.");
  c.busy = true;
  try {
    let text = (p.Body ?? "").trim();
    const type = p.MediaContentType0 ?? "";
    const hasFile = Number(p.NumMedia ?? 0) > 0;

    if (hasFile && type.startsWith("audio/")) {
      text = await transcribe(await media(p.MediaUrl0), type);
      if (!text) return await send(from, "I could not make out the voice message. Try again, or type it.");
    }

    if ((hasFile && !type.startsWith("audio/")) || (!c.audit && text.length > 300)) {
      await send(from, "Got it. Reading it and checking the law and the market. About two minutes.");
      const form = new FormData();
      if (hasFile) {
        const n = Number(p.NumMedia);
        for (let i = 0; i < n; i++) {
          const t = p[`MediaContentType${i}`];
          form.append("files", new Blob([await media(p[`MediaUrl${i}`])], { type: t }), `document-${i}`);
        }
        form.append("text", text);
      } else form.append("text", text);
      Object.assign(c, await audit(form), { sent: undefined, review: undefined });
      return await send(from, report(c.extraction!, c.audit!));
    }

    if (!c.audit)
      return await send(
        from,
        "Hi, I'm Haggle. Send me a photo or PDF of a contract before you sign it, or a quote before you pay it. I'll tell you what it really costs and negotiate it down with you.",
      );

    if (/^(send|go|yes|ok|küld|mehet)\b/i.test(text) && text.length < 20) {
      c.sent = c.sent ?? c.audit.counterOffer.body;
      await send(from, `Copy this and send it to ${c.extraction!.vendor.name}:`);
      return await send(from, c.sent);
    }
    if (/^(new|reset|start over)\b/i.test(text) && text.length < 20) {
      chats.delete(from);
      return await send(from, "Cleared. Send me the next document.");
    }

    await send(from, "Reading their answer.");
    return await send(from, await reply(c, text));
  } catch (e) {
    return send(from, e instanceof Error ? e.message : "Something went wrong. Try again.");
  } finally {
    c.busy = false;
  }
}

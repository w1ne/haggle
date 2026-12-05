// WhatsApp glue: messages in from Meta (or Twilio), messages out, the settings link, Google sign-in.
// The agent itself, its memory and its tools are in agent.ts (Mastra).

import { createHmac } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import * as A from "./agent.ts";
import type { Phone, Send } from "./agent.ts";

const env = (k: string, d = "") => process.env[k] || d;
const WEB = env("WEB_URL", "https://pariti.co");

// --- The settings page: one private link per person, signed with VOICE_SECRET. ---
const LINK_DAYS = 7;
const sign = (n: string, exp: number) => createHmac("sha256", env("VOICE_SECRET")).update(`${n}.${exp}`).digest("base64url").slice(0, 32);
// A signed token for this phone number, valid for `seconds`.
export function token(from: string, seconds: number) {
  const n = A.digits(from);
  const exp = Math.floor(Date.now() / 1000) + seconds;
  return `${n}.${exp}.${sign(n, exp)}`;
}
export const settingsLink = (from: string) => `${WEB}/settings?t=${token(from, LINK_DAYS * 86400)}`;
// The phone number a settings link belongs to, or null.
export function linkOwner(t: string) {
  const [n, e, sig] = String(t).split(".");
  const exp = Number(e);
  if (!n || !exp || exp < Date.now() / 1000 || !sig || sign(n, exp) !== sig) return null;
  return n;
}

// Google sign-in goes through Composio: one sign-in page per toolkit (Gmail, Drive, Calendar), one after the other.
// The state travels through Composio's callback, signed like a settings link.
// The state starts with "g" when the person came from the settings link, "ga" when from the website dashboard (/app).
const callback = (state: string) => `${env("PUBLIC_URL")}/google/callback?${new URLSearchParams({ state })}`;
const doneUrl = (kind: string, n: string) => (kind === "ga" ? `${WEB}/app?google=connected` : `${settingsLink(n)}&google=connected`);
export async function googleStartUrl(t: string, back = "") {
  const n = linkOwner(t);
  if (!n || !A.googleOn()) return null;
  const kind = back === "app" ? "ga" : "g";
  const exp = Math.floor(Date.now() / 1000) + 600;
  const have = await A.connections(n);
  const next = A.TOOLKITS.find((t) => !have[t]);
  if (!next) return doneUrl(kind, n); // all three are connected already
  return A.connectLink(n, next, callback(`${kind}.${n}.${exp}.${sign(kind + n, exp)}`));
}
// Back from Composio: check the state. If a toolkit is still missing, send them to its sign-in page;
// when all three are connected, send them back to the page they came from.
export async function googleFinish(state: string, status = "") {
  const [kind, n, e, sig] = String(state).split(".");
  const exp = Number(e);
  if ((kind !== "g" && kind !== "ga") || !n || !exp || exp < Date.now() / 1000 || !sig || sign(kind + n, exp) !== sig) throw new Error("This sign-in link is not valid or has expired.");
  if (status && status !== "success") throw new Error("Google did not connect.");
  const have = await A.connections(n);
  const next = A.TOOLKITS.find((t) => !have[t]);
  if (next) return A.connectLink(n, next, callback(state));
  await A.setMeta(n, { google: undefined }); // read the address again
  await A.googleEmail(n);
  return doneUrl(kind, n);
}
export const googleConnectUrl = (t: string, back = "") =>
  A.googleOn() ? `${env("PUBLIC_URL")}/google/start?${new URLSearchParams(back ? { t, back } : { t })}` : null;

// Twilio signs every webhook: HMAC-SHA1 of the URL plus the sorted form fields.
export function signed(url: string, params: Record<string, string>, signature: string) {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  return createHmac("sha1", env("TWILIO_AUTH_TOKEN")).update(data).digest("base64") === signature;
}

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

// One incoming WhatsApp message. The agent answers through `send`, possibly several times.
export async function whatsapp(p: Record<string, string>, send: Send, phone?: Phone) {
  const from = p.From;
  if (A.busy(from)) return send(from, "Still working on the last one. One moment.");
  try {
    let text = (p.Body ?? "").trim();
    const type = p.MediaContentType0 ?? "";
    const n = Number(p.NumMedia ?? 0);
    if (n > 0 && type.startsWith("audio/")) text = `(voice message) ${await transcribe(await media(p.MediaUrl0), type)}`;
    else if (n > 0) {
      const files = [];
      for (let i = 0; i < n; i++) files.push({ data: await media(p[`MediaUrl${i}`]), type: p[`MediaContentType${i}`] });
      A.setDocument(from, { files });
      text = `[The customer attached ${n} file(s): ${files.map((f) => f.type).join(", ")}]\n${text}`;
    } else if (text.length > 300) A.setDocument(from, { pasted: text });
    // "link CODE": the code from the website dashboard (pariti.co/app) links this number to that account.
    const code = text.match(/^link\s+([A-Za-z0-9]{6})$/i)?.[1];
    if (code) {
      const ok = await A.useLinkCode(code, from);
      return await send(from, ok ? `Linked to your Pariti account. See it at ${WEB}/app` : `That code is wrong or has expired. Get a new one at ${WEB}/app`);
    }
    if (/^(settings|beállítások|my data)$/i.test(text)) {
      return await send(from, `Your settings and everything I keep about you: ${settingsLink(from)}\nThe link is only for you and works for ${LINK_DAYS} days.`);
    }
    if (/^(new|reset|start over)$/i.test(text)) {
      await A.clearChat(from);
      return await send(from, "Cleared. Send me the next document.");
    }
    await A.setMeta(from, { lastHeard: Date.now() });
    await A.turn(from, text || "(empty message)", send, phone);
  } catch (e) {
    console.error("whatsapp turn:", e);
    return send(from, e instanceof Error ? e.message : "Something went wrong. Try again.");
  }
}

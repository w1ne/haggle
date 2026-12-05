// Google for one person: Gmail, Drive and Calendar over plain REST. The agent only reads mail and
// files, writes drafts (never sends) and adds calendar events. Tokens belong to the person's Chat.

const env = (k: string, d = "") => process.env[k] ?? d;

export const SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/calendar.events",
];
export const NOT_CONNECTED = "Google is not connected: tell them to write 'settings' and connect Google.";
export const googleOn = () => !!env("GOOGLE_CLIENT_ID");
export const redirectUri = () => `${env("PUBLIC_URL")}/google/callback`;

// The Google consent page for this signed state.
export function consentUrl(state: string) {
  const q = new URLSearchParams({
    client_id: env("GOOGLE_CLIENT_ID"),
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

// Trade the code from the consent page for a refresh token and the person's email.
export async function exchangeCode(code: string) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env("GOOGLE_CLIENT_ID"),
      client_secret: env("GOOGLE_CLIENT_SECRET"),
      redirect_uri: redirectUri(),
      grant_type: "authorization_code",
    }),
  });
  const b: any = await r.json().catch(() => ({}));
  if (!r.ok || !b.refresh_token) throw new Error(`Google refused the code: ${b.error_description ?? b.error ?? r.status}`);
  const id = JSON.parse(Buffer.from(String(b.id_token).split(".")[1] ?? "e30", "base64url").toString());
  return { email: String(id.email ?? "unknown"), refresh: String(b.refresh_token) };
}

export async function revoke(refresh: string) {
  await fetch("https://oauth2.googleapis.com/revoke", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: refresh }),
  }).catch(() => {});
  cache.delete(refresh);
}

// An access token from the refresh token, kept until a minute before it expires.
const cache = new Map<string, { token: string; exp: number }>();
async function access(refresh: string) {
  const hit = cache.get(refresh);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refresh,
      client_id: env("GOOGLE_CLIENT_ID"),
      client_secret: env("GOOGLE_CLIENT_SECRET"),
      grant_type: "refresh_token",
    }),
  });
  const b: any = await r.json().catch(() => ({}));
  if (!r.ok || !b.access_token) throw new Error(`Google access was refused (${b.error ?? r.status}). Ask them to connect Google again in settings.`);
  cache.set(refresh, { token: b.access_token, exp: Date.now() + Number(b.expires_in ?? 3600) * 1000 });
  return b.access_token as string;
}

async function api(refresh: string, url: string, init: RequestInit & { json?: unknown } = {}): Promise<any> {
  const headers: Record<string, string> = { authorization: `Bearer ${await access(refresh)}` };
  if (init.json !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(init.json);
  }
  const r = await fetch(url, { ...init, headers });
  if (!r.ok) throw new Error(`Google said ${r.status}: ${(await r.text().catch(() => "")).slice(0, 200)}`);
  return init.method === "GET" || !init.method ? r : r.json();
}
const getJson = async (refresh: string, url: string) => (await api(refresh, url, { method: "GET" })).json();
const getBytes = async (refresh: string, url: string) => Buffer.from(await (await api(refresh, url, { method: "GET" })).arrayBuffer());

// --- Gmail ---
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const head = (m: any, name: string): string => m.payload?.headers?.find((h: any) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

export async function searchEmail(refresh: string, query: string) {
  const list = await getJson(refresh, `${GMAIL}/messages?${new URLSearchParams({ q: query, maxResults: "8" })}`);
  const out = [];
  for (const { id } of list.messages ?? []) {
    const m = await getJson(refresh, `${GMAIL}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`);
    out.push({ id, from: head(m, "From"), subject: head(m, "Subject"), date: head(m, "Date"), snippet: m.snippet ?? "" });
  }
  return out;
}

const decode = (s: string) => Buffer.from(s, "base64url").toString("utf8");
const strip = (h: string) =>
  h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();

// Walk the message parts: the readable text (plain preferred over html) and the attachments.
function parts(p: any, acc: { plain: string[]; html: string[]; files: { name: string; id: string; type: string }[] }) {
  if (p.filename && p.body?.attachmentId) acc.files.push({ name: p.filename, id: p.body.attachmentId, type: p.mimeType });
  else if (p.mimeType === "text/plain" && p.body?.data) acc.plain.push(decode(p.body.data));
  else if (p.mimeType === "text/html" && p.body?.data) acc.html.push(decode(p.body.data));
  for (const c of p.parts ?? []) parts(c, acc);
  return acc;
}

export async function readEmail(refresh: string, id: string) {
  const m = await getJson(refresh, `${GMAIL}/messages/${encodeURIComponent(id)}?format=full`);
  const a = parts(m.payload ?? {}, { plain: [], html: [], files: [] });
  const text = (a.plain.length ? a.plain.join("\n") : strip(a.html.join("\n"))).slice(0, 8000);
  return {
    id,
    threadId: m.threadId,
    from: head(m, "From"),
    to: head(m, "To"),
    subject: head(m, "Subject"),
    date: head(m, "Date"),
    text,
    attachments: a.files.map((f) => ({ name: f.name, id: f.id, type: f.type })),
  };
}

export async function emailAttachment(refresh: string, messageId: string, attachmentId: string) {
  const m = await getJson(refresh, `${GMAIL}/messages/${encodeURIComponent(messageId)}?format=full`);
  const f = parts(m.payload ?? {}, { plain: [], html: [], files: [] }).files.find((x) => x.id === attachmentId || x.name === attachmentId);
  if (!f) throw new Error("No such attachment on that message.");
  const b = await getJson(refresh, `${GMAIL}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(f.id)}`);
  return { data: Buffer.from(String(b.data), "base64url"), type: f.type };
}

// A draft in the same thread. It is never sent: the person sends it from Gmail.
export async function draftReply(refresh: string, messageId: string, body: string) {
  const m = await getJson(refresh, `${GMAIL}/messages/${encodeURIComponent(messageId)}?format=metadata&metadataHeaders=From&metadataHeaders=Reply-To&metadataHeaders=Subject&metadataHeaders=Message-ID&metadataHeaders=References`);
  const to = head(m, "Reply-To") || head(m, "From");
  const subject = /^re:/i.test(head(m, "Subject")) ? head(m, "Subject") : `Re: ${head(m, "Subject")}`;
  const msgId = head(m, "Message-ID");
  const lines = [
    `To: ${to}`,
    `Subject: ${/^[\x20-\x7e]*$/.test(subject) ? subject : `=?UTF-8?B?${Buffer.from(subject).toString("base64")}?=`}`,
    ...(msgId ? [`In-Reply-To: ${msgId}`, `References: ${[head(m, "References"), msgId].filter(Boolean).join(" ")}`] : []),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(body).toString("base64").replace(/(.{76})/g, "$1\r\n"),
  ];
  const raw = Buffer.from(lines.join("\r\n")).toString("base64url");
  const d = await api(refresh, `${GMAIL}/drafts`, { method: "POST", json: { message: { raw, threadId: m.threadId } } });
  return `Draft saved in their Gmail, replying to ${to} with subject "${subject}" (draft ${d.id}). It is not sent: they open Gmail and send it themselves.`;
}

// --- Drive ---
const DRIVE = "https://www.googleapis.com/drive/v3/files";
export async function searchDrive(refresh: string, text: string) {
  const t = text.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const q = `(name contains '${t}' or fullText contains '${t}') and trashed = false`;
  const r = await getJson(refresh, `${DRIVE}?${new URLSearchParams({ q, pageSize: "10", fields: "files(id,name,mimeType,modifiedTime)" })}`);
  return r.files ?? [];
}
// A Google Doc comes out as a PDF; a PDF or image is downloaded as it is.
export async function driveFile(refresh: string, id: string) {
  const meta = await getJson(refresh, `${DRIVE}/${encodeURIComponent(id)}?fields=name,mimeType`);
  if (meta.mimeType === "application/vnd.google-apps.document")
    return { data: await getBytes(refresh, `${DRIVE}/${encodeURIComponent(id)}/export?mimeType=application%2Fpdf`), type: "application/pdf", name: meta.name };
  if (meta.mimeType !== "application/pdf" && !String(meta.mimeType).startsWith("image/")) throw new Error(`Cannot check a ${meta.mimeType} file. Only Google Docs, PDFs and images.`);
  return { data: await getBytes(refresh, `${DRIVE}/${encodeURIComponent(id)}?alt=media`), type: meta.mimeType as string, name: meta.name as string };
}

// --- Calendar ---
const CAL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
export async function upcomingEvents(refresh: string, days: number) {
  const now = Date.now();
  const q = new URLSearchParams({
    timeMin: new Date(now).toISOString(),
    timeMax: new Date(now + Math.min(Math.max(days, 1), 365) * 86400_000).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "25",
  });
  const r = await getJson(refresh, `${CAL}?${q}`);
  return (r.items ?? []).map((e: any) => ({ title: e.summary ?? "(no title)", start: e.start?.dateTime ?? e.start?.date, end: e.end?.dateTime ?? e.end?.date, description: (e.description ?? "").slice(0, 200) }));
}

export async function addEvent(refresh: string, a: { title: string; start: string; minutes?: number; description?: string }) {
  const minutes = Math.min(Math.max(Number(a.minutes) || 30, 5), 24 * 60);
  const start = String(a.start);
  const zoned = /(Z|[+-]\d\d:?\d\d)$/.test(start);
  const tz = env("GOOGLE_TZ", "Europe/Budapest");
  const ms = Date.parse(zoned ? start : `${start}Z`);
  if (isNaN(ms)) throw new Error("The start time is not a valid ISO date and time.");
  // Without an offset the time is the person's local time; Google needs the zone named.
  const end = new Date(ms + minutes * 60_000).toISOString();
  const body = {
    summary: a.title,
    description: a.description ?? "",
    start: zoned ? { dateTime: start } : { dateTime: start, timeZone: tz },
    end: zoned ? { dateTime: end } : { dateTime: end.slice(0, 19), timeZone: tz },
  };
  const e = await api(refresh, CAL, { method: "POST", json: body });
  return `Added to their calendar: "${a.title}" at ${start}${zoned ? "" : ` (${tz})`} for ${minutes} minutes.${e.htmlLink ? ` ${e.htmlLink}` : ""}`;
}

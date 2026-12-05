// Google for one person: Gmail, Drive and Calendar through Composio (composio.dev), which holds the
// Google sign-in for us, so we need no Google app of our own. Plain REST, no SDK.
// The agent only reads mail and files, writes drafts (never sends) and adds calendar events.
// One Composio user per person: the user id is their phone digits.

const env = (k: string, d = "") => process.env[k] ?? d;
const API = "https://backend.composio.dev/api/v3.1";

// Composio keeps one connection per toolkit, so a person has three: Gmail, Drive and Calendar.
export const TOOLKITS = ["gmail", "googledrive", "googlecalendar"] as const;
export type Toolkit = (typeof TOOLKITS)[number];
// What we keep per person: the Composio user id and the connected account id of each toolkit.
export type Conn = { user: string; accounts: Partial<Record<Toolkit, string>> };

export const NOT_CONNECTED = "Google is not connected: tell them to write 'settings' and connect Google.";
export const googleOn = () => !!env("COMPOSIO_API_KEY");
export const callbackUrl = (state: string) => `${env("PUBLIC_URL")}/google/callback?${new URLSearchParams({ state })}`;

async function composio(path: string, init: { method?: string; json?: unknown } = {}): Promise<any> {
  const r = await fetch(`${API}${path}`, {
    method: init.method ?? "GET",
    headers: { "x-api-key": env("COMPOSIO_API_KEY"), ...(init.json !== undefined ? { "content-type": "application/json" } : {}) },
    body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
  });
  const b: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Composio said ${r.status}: ${String(b?.error?.message ?? "").slice(0, 200)}`);
  return b;
}

// --- Connecting ---
// The Composio-managed auth config of a toolkit: from the environment, else found or made once.
const authIds = new Map<string, string>();
async function authConfig(toolkit: Toolkit) {
  const set = env(`COMPOSIO_${{ gmail: "GMAIL", googledrive: "DRIVE", googlecalendar: "CALENDAR" }[toolkit]}_AUTH`);
  if (set) return set;
  const hit = authIds.get(toolkit);
  if (hit) return hit;
  const list = await composio(`/auth_configs?${new URLSearchParams({ toolkit_slug: toolkit, is_composio_managed: "true" })}`);
  let id: string | undefined = (list.items ?? []).find((a: any) => a.is_composio_managed && a.status !== "DISABLED")?.id;
  if (!id) {
    const made = await composio("/auth_configs", { method: "POST", json: { toolkit: { slug: toolkit }, auth_config: { type: "use_composio_managed_auth" } } });
    id = made.auth_config?.id;
  }
  if (!id) throw new Error(`Composio gave no auth config for ${toolkit}.`);
  authIds.set(toolkit, id);
  return id;
}

// A Composio page where the person signs in to Google for one toolkit; it returns to our callback.
export async function connectLink(user: string, toolkit: Toolkit, state: string) {
  const l = await composio("/connected_accounts/link", { method: "POST", json: { auth_config_id: await authConfig(toolkit), user_id: user, callback_url: callbackUrl(state) } });
  if (!l.redirect_url) throw new Error("Composio gave no sign-in link.");
  return String(l.redirect_url);
}

// The person's active connections, newest first. Missing toolkits tell the caller what to connect next.
export async function connections(user: string): Promise<Conn> {
  const r = await composio(`/connected_accounts?${new URLSearchParams({ user_ids: user, statuses: "ACTIVE", order_by: "created_at", order_direction: "desc", limit: "100" })}`);
  const accounts: Conn["accounts"] = {};
  for (const a of r.items ?? []) {
    const t = a.toolkit?.slug as Toolkit;
    if ((TOOLKITS as readonly string[]).includes(t) && !accounts[t]) accounts[t] = a.id;
  }
  return { user, accounts };
}
export const missing = (c: Conn) => TOOLKITS.find((t) => !c.accounts[t]);

// Delete the connections at Composio. Google access ends there.
export async function revoke(c: Conn) {
  for (const id of Object.values(c.accounts)) await composio(`/connected_accounts/${encodeURIComponent(id!)}`, { method: "DELETE" }).catch(() => {});
}

// --- Running a tool ---
// Composio answers { data, successful, error }. Some tools wrap their result once more in response_data.
async function run(c: Conn, toolkit: Toolkit, tool: string, args: Record<string, unknown>): Promise<any> {
  const id = c.accounts[toolkit];
  if (!id) throw new Error(NOT_CONNECTED);
  const r = await composio(`/tools/execute/${tool}`, { method: "POST", json: { user_id: c.user, connected_account_id: id, arguments: args } });
  if (!r.successful) throw new Error(`Google said no: ${String(r.error ?? "unknown error").slice(0, 200)}`);
  const d = r.data ?? {};
  return d.response_data ?? d;
}

// The person's address, for the settings page. Not worth failing a connect over.
export async function emailOf(c: Conn) {
  try {
    const d = await run(c, "gmail", "GMAIL_GET_PROFILE", { user_id: "me" });
    return String(d.emailAddress ?? d.email ?? "Google account");
  } catch {
    return "Google account";
  }
}

// A file result is a link to download (s3url / url) or the bytes in base64.
async function fileBytes(f: any): Promise<Buffer> {
  if (typeof f === "string") return Buffer.from(f, "base64");
  const url = f?.s3url ?? f?.url;
  if (url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Could not download the file (${r.status}).`);
    return Buffer.from(await r.arrayBuffer());
  }
  const b = f?.content ?? f?.data ?? f?.base64;
  if (b) return Buffer.from(String(b), "base64");
  throw new Error("The file came back empty.");
}

// --- Gmail ---
const emailOnly = (s: string) => /<([^>]+)>/.exec(s)?.[1] ?? s.trim();
const msgOf = (m: any) => ({
  id: String(m.messageId ?? m.id ?? ""),
  from: String(m.sender ?? m.from ?? ""),
  subject: String(m.subject ?? ""),
  date: String(m.messageTimestamp ?? m.date ?? ""),
});

export async function searchEmail(c: Conn, query: string) {
  const d = await run(c, "gmail", "GMAIL_FETCH_EMAILS", { query, max_results: 8, verbose: true, include_payload: false });
  return (d.messages ?? []).map((m: any) => ({ ...msgOf(m), snippet: String(m.preview?.body ?? m.preview ?? m.snippet ?? m.messageText ?? "").slice(0, 200) }));
}

const strip = (h: string) =>
  h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();

async function message(c: Conn, id: string) {
  return run(c, "gmail", "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID", { message_id: id, format: "full" });
}
const filesOf = (m: any): { name: string; id: string; type: string }[] =>
  (m.attachmentList ?? []).map((a: any) => ({ name: String(a.filename ?? a.name ?? ""), id: String(a.attachmentId ?? ""), type: String(a.mimeType ?? "") }));

export async function readEmail(c: Conn, id: string) {
  const m = await message(c, id);
  const text = (/<\w+[^>]*>/.test(m.messageText ?? "") ? strip(String(m.messageText)) : String(m.messageText ?? "")).slice(0, 8000);
  return { ...msgOf({ ...m, messageId: m.messageId ?? id }), threadId: m.threadId, to: String(m.to ?? ""), text, attachments: filesOf(m) };
}

export async function emailAttachment(c: Conn, messageId: string, attachmentId: string) {
  const f = filesOf(await message(c, messageId)).find((x) => x.id === attachmentId || x.name === attachmentId);
  if (!f) throw new Error("No such attachment on that message.");
  const d = await run(c, "gmail", "GMAIL_GET_ATTACHMENT", { message_id: messageId, attachment_id: f.id, file_name: f.name });
  return { data: await fileBytes(d.file ?? d.attachment ?? d), type: f.type };
}

// A draft in the same thread. It is never sent: the person sends it from Gmail.
// No subject is given: that keeps the draft in the thread with the "Re:" subject.
export async function draftReply(c: Conn, messageId: string, body: string) {
  const m = await message(c, messageId);
  const to = emailOnly(String(m.replyTo ?? m.sender ?? m.from ?? ""));
  const d = await run(c, "gmail", "GMAIL_CREATE_EMAIL_DRAFT", { thread_id: m.threadId, recipient_email: to, body, is_html: false });
  const subject = /^re:/i.test(m.subject ?? "") ? m.subject : `Re: ${m.subject ?? ""}`;
  return `Draft saved in their Gmail, replying to ${to} with subject "${subject}" (draft ${d.id ?? d.draft_id ?? d.response_data?.id ?? "created"}). It is not sent: they open Gmail and send it themselves.`;
}

// --- Drive ---
export async function searchDrive(c: Conn, text: string) {
  const t = text.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const q = `(name contains '${t}' or fullText contains '${t}') and trashed = false`;
  const d = await run(c, "googledrive", "GOOGLEDRIVE_FIND_FILE", { q, pageSize: 10, fields: "files(id,name,mimeType,modifiedTime)" });
  return d.files ?? [];
}
// A Google Doc comes out as a PDF; a PDF or image is downloaded as it is.
export async function driveFile(c: Conn, id: string) {
  const meta = await run(c, "googledrive", "GOOGLEDRIVE_FIND_FILE", { q: `'${id.replace(/['\\]/g, "")}' = id`, pageSize: 1, fields: "files(id,name,mimeType)" });
  const f = (meta.files ?? [])[0];
  if (!f) throw new Error("No such file in their Drive.");
  const doc = f.mimeType === "application/vnd.google-apps.document";
  if (!doc && f.mimeType !== "application/pdf" && !String(f.mimeType).startsWith("image/")) throw new Error(`Cannot check a ${f.mimeType} file. Only Google Docs, PDFs and images.`);
  const d = await run(c, "googledrive", "GOOGLEDRIVE_DOWNLOAD_FILE", { fileId: id, ...(doc ? { mime_type: "application/pdf" } : {}) });
  return { data: await fileBytes(d.downloaded_file_content ?? d.file ?? d), type: doc ? "application/pdf" : (f.mimeType as string), name: f.name as string };
}

// --- Calendar ---
export async function upcomingEvents(c: Conn, days: number) {
  const now = Date.now();
  const d = await run(c, "googlecalendar", "GOOGLECALENDAR_EVENTS_LIST", {
    calendarId: "primary",
    timeMin: new Date(now).toISOString(),
    timeMax: new Date(now + Math.min(Math.max(days, 1), 365) * 86400_000).toISOString(),
    singleEvents: true,
    orderBy: "startTime",
    maxResults: 25,
  });
  return (d.items ?? d.events ?? []).map((e: any) => ({ title: e.summary ?? "(no title)", start: e.start?.dateTime ?? e.start?.date, end: e.end?.dateTime ?? e.end?.date, description: (e.description ?? "").slice(0, 200) }));
}

export async function addEvent(c: Conn, a: { title: string; start: string; minutes?: number; description?: string }) {
  const minutes = Math.min(Math.max(Number(a.minutes) || 30, 5), 24 * 60);
  const start = String(a.start);
  const zoned = /(Z|[+-]\d\d:?\d\d)$/.test(start);
  const tz = env("GOOGLE_TZ", "Europe/Budapest");
  if (isNaN(Date.parse(zoned ? start : `${start}Z`))) throw new Error("The start time is not a valid ISO date and time.");
  // With an offset, send the moment in UTC. Without one it is the person's local time, in the named zone.
  const begin = zoned ? new Date(start).toISOString().slice(0, 19) : start.slice(0, 19);
  const e = await run(c, "googlecalendar", "GOOGLECALENDAR_CREATE_EVENT", {
    summary: a.title,
    description: a.description ?? "",
    calendar_id: "primary",
    start_datetime: begin,
    timezone: zoned ? "UTC" : tz,
    event_duration_hour: Math.floor(minutes / 60),
    event_duration_minutes: minutes % 60,
    create_meeting_room: false,
    send_updates: "none",
  });
  const link = e.htmlLink ?? e.event?.htmlLink;
  return `Added to their calendar: "${a.title}" at ${start}${zoned ? "" : ` (${tz})`} for ${minutes} minutes.${link ? ` ${link}` : ""}`;
}

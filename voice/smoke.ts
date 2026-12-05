// End-to-end check of the agent server on this machine, with real Gemini and no WhatsApp or phone line.
//   cd voice && node --env-file=.env smoke.ts [bill.pdf]
// Starts server.ts on port 8799 with its own database, WhatsApp and SIP keys removed (sends are only logged),
// and a weekly check-in every 72 seconds. Checks: the routes, the onboarding call writing memory and deals,
// the call summary landing in the chat, the weekly check-in firing, a bill arriving by email.

import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 8799;
const URL_ = `http://127.0.0.1:${PORT}`;
const SECRET = process.env.VOICE_SECRET || "smoke-secret";
const PHONE = "36200000077";
const CLERK = "user_smoke";
const log: string[] = [];

const server = spawn(process.execPath, ["server.ts"], {
  cwd: import.meta.dirname,
  env: { ...process.env, PORT: String(PORT), DATA_DIR: mkdtempSync(join(tmpdir(), "pariti-smoke-")), VOICE_SECRET: SECRET, META_TOKEN: "", META_PHONE_ID: "", SIP_USER: "", AGENT_URL: "http://127.0.0.1:9", WEEKLY_HOURS: "0.02" },
});
for (const s of [server.stdout, server.stderr]) s.on("data", (d) => (process.stdout.write(`  [server] ${d}`), log.push(String(d))));
process.on("exit", () => server.kill());

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name: string, ok: unknown) => (console.log(`${ok ? "PASS" : "FAIL"} ${name}`), ok || failed++);
const call = (path: string, init: RequestInit = {}) => fetch(URL_ + path, { ...init, headers: { "content-type": "application/json", "x-voice-secret": SECRET, ...init.headers } });
const json = async (path: string, init?: RequestInit) => (await call(path, init)).json() as Promise<any>;
const post = (path: string, body: unknown) => json(path, { method: "POST", body: JSON.stringify(body) });
const waitFor = async (what: () => Promise<unknown> | unknown, seconds: number) => {
  for (let i = 0; i < seconds; i++, await sleep(1000)) if (await what()) return true;
  return false;
};

await waitFor(() => fetch(URL_).then(() => true, () => false), 30);

// Routes and their guards.
check("unknown path is 404", (await fetch(`${URL_}/nope`)).status === 404);
check("/settings without the secret is 401", (await fetch(`${URL_}/settings`)).status === 401);
check("/settings with a bad link is 403", (await call("/settings?t=bad")).status === 403);
check("/meta verification", process.env.META_VERIFY_TOKEN ? (await (await fetch(`${URL_}/meta?hub.mode=subscribe&hub.verify_token=${process.env.META_VERIFY_TOKEN}&hub.challenge=42`)).text()) === "42" : true);
check("/meta wrong verify token is 403", (await fetch(`${URL_}/meta?hub.verify_token=wrong&hub.challenge=1`)).status === 403);
const metaBody = (text: string) => JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from: PHONE, text: { body: text } }] } }] }] });
const sig = (raw: string) => "sha256=" + createHmac("sha256", process.env.META_APP_SECRET ?? "").update(raw).digest("hex");
if (process.env.META_APP_SECRET) check("/meta bad signature is 403", (await fetch(`${URL_}/meta`, { method: "POST", body: metaBody("hi"), headers: { "x-hub-signature-256": "sha256=0" } })).status === 403);

// Link a website account to the phone, the way the dashboard does.
const { code } = await post("/link/code", { clerkUserId: CLERK });
check("/link/code gives a code", /^[A-Z0-9]{6}$/.test(code));
check("/account before linking", (await json(`/account?clerk=${CLERK}`)).linked === false);
const raw = metaBody(`link ${code}`);
check("/meta takes a signed message", (await fetch(`${URL_}/meta`, { method: "POST", body: raw, headers: { "x-hub-signature-256": sig(raw) } })).status === 200);
check("linked, and the onboarding call is offered", await waitFor(async () => (await json(`/account?clerk=${CLERK}`)).linked, 10));
check("/call-me without a phone line or WhatsApp fails cleanly", (await call("/call-me", { method: "POST", body: JSON.stringify({ clerk: CLERK }) })).status === 503);

// The onboarding call, as the voice agent runs it: brief, tool calls, then hang-up with the transcript.
const brief = await json(`/voice/brief?from=${PHONE}`);
check("/voice/brief is the onboarding interview", /onboarding/.test(brief.instructions) && brief.tools.some((t: any) => t.name === "track_deal"));
const tool = (name: string, args: object) => post("/voice/tool", { from: PHONE, name, args });
await tool("remember", { fact: "Name is Anna; wants to pay less" });
await tool("track_deal", { what: "mobile plan", other_side: "Yettel", cost: "12 990 Ft a month", renews_on: "2027-03-01", status: "found" });
check("report_outcome hangs up", (await tool("report_outcome", { reached_person: true, summary: "Anna pays Yettel 12 990 Ft a month and Digi 8 000 Ft for internet." })).hangup === true);
await tool("call_ended", {
  transcript: "Pariti: Hi, I'm Pariti, an AI. What do you pay for?\nThem: Yettel mobile, 12 990 a month, ends in March. And Digi home internet, 8 000 forint a month, no contract.\nPariti: Got it. Anything else?\nThem: Netflix, 4 490 a month. I want to pay less.",
});
const after = await waitFor(async () => (await json(`/account?clerk=${CLERK}`)).deals?.length >= 2, 120);
const a = await json(`/account?clerk=${CLERK}`);
console.log("  deals:", a.deals.map((d: any) => `${d.id} ${d.what} ${d.other ?? ""} ${d.cost ?? ""} ${d.status}`).join(" | "));
console.log("  memory:", a.memory.join(" | "));
check("call saved deals into Mastra memory", after && a.deals.some((d: any) => /yettel/i.test(d.other ?? d.what)));
check("call facts in memory", a.memory.some((m: string) => /anna|pay less/i.test(m)));
check("chat continues from the call", a.chat.some((m: any) => m.who === "pariti"));
check("weekly check-in planned (or already fired: 72 s in this test)", !!a.checkIn || log.some((l) => l.includes("weekly check-in for")));
check("bills address shown", /^bills\+[a-z0-9]{8}@pariti\.co$/.test(a.email));

// Memory on the dashboard: forget one deal.
const n = a.deals.length;
await post("/account", { clerk: CLERK, forgetDeal: a.deals[a.deals.length - 1].id });
check("forget a deal", (await json(`/account?clerk=${CLERK}`)).deals.length === n - 1);

// A bill forwarded by email.
const pdf = readFileSync(process.argv[2] ?? join(import.meta.dirname, "..", "docs", "sample-bill.pdf")).toString("base64");
const mime = [
  `From: Anna <anna@example.com>`, `To: ${a.email}`, `Subject: Fwd: Yettel invoice`, `MIME-Version: 1.0`, `Content-Type: multipart/mixed; boundary="b1"`, ``,
  `--b1`, `Content-Type: text/plain; charset=utf-8`, ``, `My phone bill, can you check it?`, ``,
  `--b1`, `Content-Type: application/pdf; name="invoice.pdf"`, `Content-Disposition: attachment; filename="invoice.pdf"`, `Content-Transfer-Encoding: base64`, ``, pdf.replace(/(.{76})/g, "$1\n"), `--b1--`, ``,
].join("\r\n");
const mail = (to: string) => fetch(`${URL_}/email`, { method: "POST", body: mime, headers: { "x-voice-secret": SECRET, "x-to": to } });
check("/email to an unknown address is 404", (await mail("bills+zzzzzzzz@pariti.co")).status === 404);
const got = await (await mail(a.email)).json();
check("/email takes the PDF", got.ok && got.files === 1);
check("the document check ran on it", await waitFor(async () => (await json(`/account?clerk=${CLERK}`)).document, 240));

// The weekly check-in fires (every 72 seconds in this test).
check("weekly check-in fired", await waitFor(() => log.some((l) => l.includes("weekly check-in for")), 150));
check("its message was attempted and skipped cleanly", await waitFor(() => log.join("").includes("whatsapp: not set up on this server"), 60));

console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);

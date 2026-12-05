// The proactive loop on a real, connected Google account, with WhatsApp switched off (messages are printed).
//   cd voice && node --env-file=.env inbox-check.ts <composio user id = phone digits>
// Looks back over Gmail and Drive, reviews new bills (document check, deal, proposal with buttons), answers
// "Yes, negotiate" (a Gmail draft, never sent), checks that nothing is reviewed twice, turns the Composio
// triggers on and checks a signed webhook. Deletes the drafts and triggers it made; the Google connection stays.
import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const user = process.argv[2];
if (!user) throw new Error("usage: inbox-check.ts <phone digits>");
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "pariti-inbox-"));
process.env.META_TOKEN = "";
process.env.COMPOSIO_WEBHOOK_SECRET = "whsec_" + randomBytes(24).toString("base64");
const A = await import("./agent.ts");
const { Composio } = await import("@composio/core");
const composio = new Composio({ apiKey: process.env.COMPOSIO_API_KEY! });
const run = (slug: string, args: Record<string, unknown>) => composio.tools.execute(slug, { userId: user, arguments: args, dangerouslySkipVersionCheck: true }) as Promise<any>;
let failed = 0;
const check = (name: string, ok: unknown) => (console.log(`${ok ? "PASS" : "FAIL"} ${name}`), ok || failed++);
const said: { body: string; buttons?: string[] }[] = [];
await A.start(async (_to, body, buttons) => void (said.push({ body, buttons }), console.log(`pariti> ${body}${buttons ? `  [${buttons.join(" | ")}]` : ""}`)));
await A.setMeta(user, { lastHeard: Date.now() });
const draftsBefore = new Set(((await run("GMAIL_LIST_DRAFTS", { user_id: "me", max_results: 50 })).data?.drafts ?? []).map((d: any) => d.id));

// 1. The daily look-back.
await A.scanGoogle(user);
const proposal = said.find((m) => m.buttons?.length);
check("a found bill became a proposal with buttons", proposal);
const deals = (await A.profile(user)).deals ?? [];
console.log("  deals:", deals.map((d) => `${d.id} ${d.what}/${d.other}/${d.cost}/${d.status}`).join(" | "));
check("the bill is a deal in memory", deals.length > 0);

// 2. Nothing is reviewed twice.
const seen = (await A.meta(user)).seen ?? [];
const gmailKey = seen.find((k) => k.startsWith("gmail:"));
check("an email already reviewed is skipped", gmailKey && !(await A.review(user, { key: gmailKey, label: "again", text: "x".repeat(500) })));

// 3. "Yes, negotiate": a draft to the provider, never sent.
if (proposal) {
  said.length = 0;
  await A.turn(user, proposal.buttons![0]);
  const drafts = ((await run("GMAIL_LIST_DRAFTS", { user_id: "me", max_results: 50 })).data?.drafts ?? []).filter((d: any) => !draftsBefore.has(d.id));
  check("yes leads to a Gmail draft", drafts.length > 0);
  for (const d of drafts) console.log("  delete draft:", (await run("GMAIL_DELETE_DRAFT", { user_id: "me", draft_id: d.id })).successful);
  check("a follow-up is planned", (await A.pending(user)).some((p) => !p.scan && !p.weekly));
}

// 4. Composio triggers: on for this person; a signed webhook is verified, a forged one is not.
const before = new Set(((await composio.triggers.listActive({ userIds: [user] } as any)).items ?? []).map((t: any) => t.id));
await A.watchGoogle(user);
const made = ((await composio.triggers.listActive({ userIds: [user] } as any)).items ?? []).filter((t: any) => !before.has(t.id));
console.log("  triggers:", made.map((t: any) => t.triggerName ?? t.slug).join(", ") || "(already on)");
check("Gmail and Drive triggers are on", ((await composio.triggers.listActive({ userIds: [user] } as any)).items ?? []).length >= 2);
for (const t of made) await composio.triggers.delete(t.id);
const body = JSON.stringify({ id: "msg_1", type: "composio.trigger.message", metadata: { log_id: "l", trigger_slug: "GMAIL_NEW_GMAIL_MESSAGE", trigger_id: "t", connected_account_id: "c", auth_config_id: "a", user_id: user }, data: { message_id: "x" }, timestamp: new Date().toISOString() });
const id = "msg_1", ts = String(Math.floor(Date.now() / 1000));
const secret = Buffer.from(process.env.COMPOSIO_WEBHOOK_SECRET.slice(6), "base64");
const sig = (key: Buffer | string) => "v1," + createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64");
const headers = (s: string) => (k: string) => ({ "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": s, "x-composio-webhook-version": "V3" })[k];
const ok = await A.verifyComposio(body, headers(sig(secret))).catch(() => A.verifyComposio(body, headers(sig(process.env.COMPOSIO_WEBHOOK_SECRET!)))).catch((e) => (console.log("  verify:", e.message), null));
check("signed webhook verified", ok?.userId === user);
check("forged webhook refused", !(await A.verifyComposio(body, headers("v1,AAAA")).catch(() => null)));

console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);

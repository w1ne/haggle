// Gmail, Drive and Calendar through Composio, driven by the Mastra agent, for one connected person.
//   cd voice && DATA_DIR=/tmp/x node --env-file=.env composio-check.ts <composio user id = phone digits>
// Reads bills, drafts an email (never sends), adds a calendar event, then deletes the draft and the event it made.
import { Composio } from "@composio/core";
import { connections, turn } from "./agent.ts";

const user = process.argv[2];
if (!user) throw new Error("usage: composio-check.ts <phone digits>");
const composio = new Composio({ apiKey: process.env.COMPOSIO_API_KEY! });
const run = (slug: string, args: Record<string, unknown>) => composio.tools.execute(slug, { userId: user, arguments: args, dangerouslySkipVersionCheck: true });
const TAG = `PARITI-TEST-${Date.now().toString(36)}`;
let failed = 0;
const check = (name: string, ok: unknown) => (console.log(`${ok ? "PASS" : "FAIL"} ${name}`), ok || failed++);

console.log("connected:", Object.keys(await connections(user)).join(", "));
const said: string[] = [];
const ask = async (text: string) => {
  said.length = 0;
  console.log(`\nyou> ${text}`);
  await turn(user, text, async (_to, body) => void (said.push(body), console.log(`pariti> ${body}`)));
  return said.join("\n");
};

check("reads bills from Gmail", (await ask("Look through my Gmail for my most recent bill or invoice. Just tell me who it is from and the amount; do not check the document.")).length > 0);
check("finds files in Drive", (await ask("Is there any bill, invoice or contract PDF in my Google Drive? Just list up to three names.")).length > 0);
await ask(`Draft an email (do not send) to billing@example.com asking to lower my monthly price. Subject exactly: ${TAG}`);
await ask(`Add a calendar event on 2027-03-01 at 09:00 titled exactly "${TAG} renewal deadline".`);

// Find what the agent made, check it, delete it.
const drafts: any = await run("GMAIL_LIST_DRAFTS", { user_id: "me", max_results: 20, verbose: true });
const mine = (drafts.data?.drafts ?? []).filter((d: any) => JSON.stringify(d).includes(TAG));
check("draft created in Gmail (not sent)", mine.length > 0);
for (const d of mine) console.log("delete draft:", (await run("GMAIL_DELETE_DRAFT", { user_id: "me", draft_id: d.id })).successful);
const events: any = await run("GOOGLECALENDAR_EVENTS_LIST", { calendarId: "primary", q: TAG, timeMin: "2027-02-27T00:00:00Z", timeMax: "2027-03-03T00:00:00Z" });
const ev = (events.data?.items ?? []).filter((e: any) => String(e.summary ?? "").includes(TAG));
check("calendar event created", ev.length > 0);
for (const e of ev) console.log("delete event:", (await run("GOOGLECALENDAR_DELETE_EVENT", { calendar_id: "primary", event_id: e.id })).successful);
const sent: any = await run("GMAIL_FETCH_EMAILS", { user_id: "me", query: `in:sent subject:${TAG}`, max_results: 5 });
check("nothing was sent", !(sent.data?.messages ?? []).length);
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);

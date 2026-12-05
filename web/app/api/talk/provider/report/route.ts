import { z } from "zod";
import { offersText, readOutcome } from "@/lib/negotiator";

// The /talk test page: read the offers again from the transcript of a browser call.

export const maxDuration = 300;

const Body = z.object({
  lines: z.array(z.object({ who: z.enum(["agent", "them"]), text: z.string().max(2000) })).max(400),
  kind: z.enum(["current", "other"]),
  own: z.unknown().optional(), // what the live model gave to report_outcome, or null
});

export async function POST(req: Request) {
  if (!process.env.GEMINI_API_KEY) return Response.json({ error: "Reports are not set up on this server." }, { status: 500 });
  const raw = await req.text();
  if (raw.length > 1_000_000) return Response.json({ error: "The transcript is too long." }, { status: 413 });
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(JSON.parse(raw));
  } catch {
    return Response.json({ error: "The transcript is not valid: at most 400 lines of 2000 characters each." }, { status: 400 });
  }
  if (!body.lines.some((l) => l.who === "them")) return Response.json({ error: "The provider said nothing on this call, so there is nothing to report." }, { status: 400 });
  try {
    const { outcome, warnings } = await readOutcome(body.lines, body.kind);
    return Response.json({ text: offersText(outcome), warnings, outcome, ownText: offersText(body.own) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Could not read the call." }, { status: 502 });
  }
}

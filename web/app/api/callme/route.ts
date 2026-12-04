// "Call me": passes the customer's number to the agent server, which rings them.

export async function POST(req: Request) {
  const base = process.env.VOICE_URL;
  const secret = process.env.VOICE_SECRET;
  if (!base || !secret) return Response.json({ error: "Phone calls are not switched on yet." }, { status: 503 });
  const { to = "" } = (await req.json().catch(() => ({}))) as { to?: string };
  const res = await fetch(`${base}/call-me`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-voice-secret": secret },
    body: JSON.stringify({ to: String(to).replace(/[^\d+]/g, "") }),
  }).catch(() => null);
  if (!res) return Response.json({ error: "The phone agent is not reachable right now." }, { status: 502 });
  return Response.json(await res.json().catch(() => ({ error: "Failed." })), { status: res.status });
}

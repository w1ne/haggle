// The settings page's data: passed to the agent server, which checks the person's private link.

async function forward(init: RequestInit, query = "") {
  const base = process.env.VOICE_URL;
  const secret = process.env.VOICE_SECRET;
  if (!base || !secret) return Response.json({ error: "Settings are not switched on yet." }, { status: 503 });
  const res = await fetch(`${base}/settings${query}`, {
    ...init,
    headers: { "Content-Type": "application/json", "x-voice-secret": secret },
  }).catch(() => null);
  if (!res) return Response.json({ error: "Pariti is not reachable right now." }, { status: 502 });
  return Response.json(await res.json().catch(() => ({ error: "Failed." })), { status: res.status });
}

export async function GET(req: Request) {
  const t = new URL(req.url).searchParams.get("t") ?? "";
  return forward({ method: "GET" }, `?t=${encodeURIComponent(t)}`);
}

export async function POST(req: Request) {
  return forward({ method: "POST", body: JSON.stringify(await req.json().catch(() => ({}))) });
}

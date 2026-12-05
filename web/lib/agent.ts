// Calls to the agent server (voice/server.ts) from the website's server side, with the shared secret.
// The browser never sees VOICE_SECRET.
export async function callAgent(path: string, init: RequestInit = {}) {
  const base = process.env.VOICE_URL;
  const secret = process.env.VOICE_SECRET;
  if (!base || !secret) return Response.json({ error: "Settings are not switched on yet." }, { status: 503 });
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", "x-voice-secret": secret },
  }).catch(() => null);
  if (!res) return Response.json({ error: "Pariti is not reachable right now." }, { status: 502 });
  return Response.json(await res.json().catch(() => ({ error: "Failed." })), { status: res.status });
}

// The Worker's entry: the Next.js site built by OpenNext, plus mail. Cloudflare Email Routing sends
// bills+<id>@pariti.co here; the raw message goes to the agent server (/email), which reads it.

// @ts-ignore .open-next/worker.js is made by the build
import { default as site } from "./.open-next/worker.js";

type Env = { VOICE_URL?: string; VOICE_SECRET?: string };
type Mail = { to: string; raw: ReadableStream; rawSize: number; setReject(reason: string): void };

export default {
  fetch: site.fetch,
  async email(message: Mail, env: Env) {
    if (!env.VOICE_URL || !env.VOICE_SECRET) throw new Error("VOICE_URL or VOICE_SECRET is not set");
    if (message.rawSize > 25_000_000) return message.setReject("Message too large");
    const res = await fetch(`${env.VOICE_URL}/email`, {
      method: "POST",
      headers: { "content-type": "message/rfc822", "x-voice-secret": env.VOICE_SECRET, "x-to": message.to },
      body: await new Response(message.raw).arrayBuffer(),
    });
    if (res.status === 404) return message.setReject("Unknown address");
    // Anything else that failed is thrown, so the sender's server tries again later.
    if (!res.ok) throw new Error(`agent server answered ${res.status}`);
  },
};

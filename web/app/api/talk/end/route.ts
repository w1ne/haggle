// The end of a browser voice session: the agent server keeps it only if the visitor gave their WhatsApp number.
import { callAgent } from "@/lib/agent";

export async function POST(req: Request) {
  const { transcript = "" } = (await req.json().catch(() => ({}))) as { transcript?: string };
  return callAgent("/voice/web", { method: "POST", body: JSON.stringify({ transcript: String(transcript).slice(0, 20000) }) });
}

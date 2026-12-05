// The settings page's data: passed to the agent server, which checks the person's private link.
import { callAgent } from "@/lib/agent";

export async function GET(req: Request) {
  const t = new URL(req.url).searchParams.get("t") ?? "";
  return callAgent(`/settings?t=${encodeURIComponent(t)}`);
}

export async function POST(req: Request) {
  return callAgent("/settings", { method: "POST", body: JSON.stringify(await req.json().catch(() => ({}))) });
}

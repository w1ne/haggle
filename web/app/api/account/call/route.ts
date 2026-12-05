// "Call me now" on the dashboard: the agent server rings the signed-in person's linked number.
import { auth } from "@clerk/nextjs/server";
import { callAgent } from "@/lib/agent";
import { clerkServerOn } from "@/lib/clerk";

export async function POST() {
  const id = clerkServerOn() ? (await auth()).userId : null;
  if (!id) return Response.json({ error: "Sign in first." }, { status: 401 });
  return callAgent("/call-me", { method: "POST", body: JSON.stringify({ clerk: id }) });
}

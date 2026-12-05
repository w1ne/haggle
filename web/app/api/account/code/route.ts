// A new one-time code to link the signed-in person's WhatsApp number: they send "link CODE" to Pariti.
import { auth } from "@clerk/nextjs/server";
import { callAgent } from "@/lib/agent";
import { clerkServerOn } from "@/lib/clerk";

export async function POST() {
  const id = clerkServerOn() ? (await auth()).userId : null;
  if (!id) return Response.json({ error: "Sign in first." }, { status: 401 });
  return callAgent("/link/code", { method: "POST", body: JSON.stringify({ clerkUserId: id }) });
}

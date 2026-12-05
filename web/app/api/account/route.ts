// The dashboard's data (/app), for the person signed in with Clerk.
// The agent server finds their WhatsApp number from the Clerk user id.
import { auth } from "@clerk/nextjs/server";
import { callAgent } from "@/lib/agent";
import { clerkServerOn } from "@/lib/clerk";

async function userId() {
  if (!clerkServerOn()) return null;
  return (await auth()).userId;
}
const signedOut = () => Response.json({ error: "Sign in first." }, { status: 401 });

export async function GET() {
  const id = await userId();
  if (!id) return signedOut();
  return callAgent(`/account?clerk=${encodeURIComponent(id)}`);
}

export async function POST(req: Request) {
  const id = await userId();
  if (!id) return signedOut();
  const body = await req.json().catch(() => ({}));
  return callAgent("/account", { method: "POST", body: JSON.stringify({ ...body, clerk: id }) });
}

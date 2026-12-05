// The dashboard: for people signed in on the website. Without Clerk keys it does not exist.
import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";
import { clerkServerOn } from "@/lib/clerk";
import { Dashboard } from "./dashboard";

export const metadata = { title: "Your Pariti" };
// Decided per request: the sign-in is read when the page is opened, not when the site is built.
export const dynamic = "force-dynamic";

export default async function AppPage() {
  if (!clerkServerOn()) notFound();
  const { userId, redirectToSignIn } = await auth();
  if (!userId) return redirectToSignIn();
  return <Dashboard whatsapp={process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "15556530920"} />;
}

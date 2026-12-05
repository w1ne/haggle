// The sign-in link Pariti sends on WhatsApp lands here: /app/welcome?ticket=<Clerk sign-in token>.
import { notFound } from "next/navigation";
import { clerkOn } from "@/lib/clerk";
import { Welcome } from "./welcome";

export const metadata = { title: "Signing in to Pariti" };

export default function WelcomePage() {
  if (!clerkOn()) notFound();
  return <Welcome />;
}

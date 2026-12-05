"use client";

import { useAuth, useSignIn } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

// Signs in with the one-time ticket (Clerk sign-in token) and opens the dashboard.
export function Welcome() {
  const { signIn } = useSignIn();
  const { isLoaded, isSignedIn, signOut } = useAuth();
  const router = useRouter();
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (!isLoaded || started.current) return;
    started.current = true;
    (async () => {
      const ticket = new URLSearchParams(location.search).get("ticket") ?? "";
      if (!ticket) return setError("This link is incomplete.");
      // Someone else is signed in on this browser: sign them out, then come back to this link.
      if (isSignedIn) return signOut({ redirectUrl: location.href });
      const { error } = await signIn.ticket({ ticket });
      if (error || signIn.status !== "complete") return setError("This link was used already or has expired.");
      await signIn.finalize({
        navigate: async ({ decorateUrl }) => {
          const url = decorateUrl("/app");
          if (url.startsWith("http")) window.location.href = url;
          else router.push(url);
        },
      });
    })();
  }, [isLoaded, isSignedIn, signIn, signOut, router]);

  return (
    <main className="mx-auto max-w-2xl space-y-4 px-6 py-16 text-zinc-300">
      {error ? (
        <>
          <p>{error} Write <span className="font-mono text-white">dashboard</span> to Pariti on WhatsApp for a new one.</p>
          <a className="inline-block rounded-xl bg-lime-300 px-5 py-3 font-medium text-black" href={`/wa?text=${encodeURIComponent("dashboard")}`}>
            Open WhatsApp
          </a>
        </>
      ) : (
        <p className="text-zinc-500">Signing you in…</p>
      )}
    </main>
  );
}

"use client";

// A thin bar at the top of every page rendered by the app (the home page is a plain HTML file):
// "Sign in", or a link to the dashboard and the account menu. Only shown when Clerk keys are set.
import { Show, SignInButton, UserButton } from "@clerk/nextjs";

export function AccountBar() {
  const link = "text-zinc-400 hover:text-white";
  return (
    <div className="flex items-center justify-end gap-4 px-5 pt-3 text-sm">
      <Show when="signed-out">
        <SignInButton mode="modal" forceRedirectUrl="/app">
          <button className={link}>Sign in</button>
        </SignInButton>
      </Show>
      <Show when="signed-in">
        <a href="/app" className={link}>
          Your Pariti
        </a>
        <UserButton />
      </Show>
    </div>
  );
}

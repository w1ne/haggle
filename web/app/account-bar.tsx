"use client";

// "Sign in", or a link to the dashboard and the account menu. Nothing when Clerk keys are not set.
import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import { usePathname } from "next/navigation";
import { clerkOn } from "@/lib/clerk";

export function AccountLinks({ light = false }: { light?: boolean }) {
  if (!clerkOn()) return null;
  const link = light ? "font-medium text-ink no-underline hover:text-rust" : "text-zinc-400 hover:text-white";
  return (
    <>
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
    </>
  );
}

// A thin bar at the top of every page but the landing page, which has these links in its own header.
export function AccountBar() {
  if (usePathname() === "/") return null;
  return (
    <div className="flex items-center justify-end gap-4 px-5 pt-3 text-sm">
      <AccountLinks />
    </div>
  );
}

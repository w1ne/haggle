// A thin bar at the top of every page: "Sign in", or a link to the dashboard and the account menu.
import { Show, SignInButton, UserButton } from "@clerk/nextjs";

export function AccountBar() {
  return (
    <div className="flex items-center justify-end gap-4 px-5 pt-3 text-sm">
      <Show when="signed-out">
        <SignInButton mode="modal" forceRedirectUrl="/app">
          <button className="text-zinc-400 hover:text-white">Sign in</button>
        </SignInButton>
      </Show>
      <Show when="signed-in">
        <a href="/app" className="text-zinc-400 hover:text-white">
          Your Pariti
        </a>
        <UserButton />
      </Show>
    </div>
  );
}

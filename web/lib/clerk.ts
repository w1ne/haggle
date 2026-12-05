// Website sign-in (Clerk) is on only when its keys are set. Without them the site works as before,
// with no sign-in button and no dashboard.
// The publishable key is built into the page, so it must be set when the site is built (see next.config.ts).
export const clerkOn = () => process.env.CLERK_ON === "1";
// The server side also needs the secret key (a Worker secret, read when a request comes in).
export const clerkServerOn = () => clerkOn() && !!process.env.CLERK_SECRET_KEY;

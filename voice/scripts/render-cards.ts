// Draws every card for the DEMO person and saves the PNGs, to look at them before they go into WhatsApp.
//
//   cd web && VOICE_SECRET=dev-secret npx next dev -p 3100             (or a preview build of the Worker)
//   VOICE_SECRET=dev-secret node voice/scripts/render-cards.ts http://localhost:3100 out-dir
//
// Also checks that the route refuses a forged signature and a "saving" that is not one.

import { mkdirSync, writeFileSync } from "node:fs";
import { cardUrl, type Card } from "../../web/lib/cards.ts";

const [site = "http://localhost:3100", out = "cards-out"] = process.argv.slice(2);
const secret = process.env.VOICE_SECRET ?? "dev-secret";

const demo = { demo: true, currency: "HUF", period: "month" as const };
const CARDS: Record<string, Card> = {
  "deal-en": { kind: "deal", lang: "en", ...demo, other: "Yettel", what: "mobile plan", amount: 9990, goal: "negotiate", status: "loyalty period ended" },
  "deal-n8n-en": { kind: "deal", lang: "en", ...demo, currency: "EUR", other: "n8n", what: "team plan", amount: 50, renews: "28 Dec 2026", noticeDays: 14, goal: "renew_if", maxPrice: 40, status: "renews soon" },
  "plan-en": { kind: "plan", lang: "en", ...demo, other: "Yettel", what: "mobile plan", amount: 9990, target: 7990, walkAway: 8990, channel: "write", steps: ["Ask for the price new customers get on the same plan.", "If they refuse: ask to keep the data and drop the price by 1 000 Ft.", "Above 8 990 Ft a month: compare Telekom and Vodafone before deciding."] },
  "offers-en": { kind: "offers", lang: "en", ...demo, other: "Yettel", what: "mobile plan", amount: 9990, offers: [{ label: "Keep plan, new price", amount: 7990, detail: "Same data, 12-month commitment" }, { label: "Smaller plan", amount: 6490, detail: "10 GB instead of unlimited" }, { label: "Stay as is", amount: 9990, detail: "No commitment" }] },
  "done-en": { kind: "done", lang: "en", ...demo, other: "Yettel", what: "mobile plan", before: 9990, after: 7990, date: "5 Dec 2026" },
  "deal-hu": { kind: "deal", lang: "hu", ...demo, other: "Yettel", what: "mobilcsomag", amount: 9990, goal: "negotiate", status: "lejárt a hűségidő" },
  "done-hu": { kind: "done", lang: "hu", ...demo, other: "Yettel", what: "mobilcsomag", before: 9990, after: 7990, date: "2026. december 5." },
};

mkdirSync(out, { recursive: true });
for (const [name, card] of Object.entries(CARDS)) {
  const t = Date.now();
  const res = await fetch(await cardUrl(site, card, secret));
  const png = Buffer.from(await res.arrayBuffer());
  if (!res.ok) {
    console.log(`${name}: ${res.status} ${png.toString().slice(0, 200)}`);
    continue;
  }
  writeFileSync(`${out}/${name}.png`, png);
  console.log(`${name}.png  ${res.headers.get("content-type")}  ${(png.length / 1024).toFixed(0)} KB  ${Date.now() - t} ms`);
}

// The route must refuse these.
const forged = (await cardUrl(site, CARDS["done-en"], "not-the-secret")) ;
const notSaving = await cardUrl(site, { ...(CARDS["done-en"] as any), after: 12990 }, secret);
for (const [what, url] of [["forged signature", forged], ["receipt without a saving", notSaving]])
  console.log(`${what}: ${(await fetch(url)).status}`);

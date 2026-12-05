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
const DAY = 86400_000;
const nextMonday10 = () => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7));
  d.setUTCHours(9, 0, 0, 0); // 10:00 in Budapest (CET)
  return d.getTime();
};
// The demo Yettel plan is 20 GB.
const yettel = { other: "Yettel", what: "mobile plan 20 GB", amount: 9990 };
const CARDS: Record<string, Card> = {
  "deal-en": { kind: "deal", lang: "en", ...demo, ...yettel, goal: "negotiate", status: "loyalty period ended", next: { text: "Pariti calls Yettel", at: nextMonday10() } },
  "deal-n8n-en": { kind: "deal", lang: "en", ...demo, currency: "EUR", other: "n8n", what: "team plan", amount: 50, renewsOn: "2026-12-28", noticeDays: 14, goal: "renew_if", maxPrice: 40, status: "renews soon", next: { text: "Pariti emails n8n for €40", at: Date.now() + 2 * DAY } },
  "plan-en": { kind: "plan", lang: "en", ...demo, ...yettel, target: 7990, walkAway: 8990, channel: "call", steps: ["Ask for the price new customers get on the same 20 GB plan.", "If they refuse: keep 20 GB and ask for 1 000 Ft off.", "Above 8 990 Ft a month: compare Telekom and One before deciding."] },
  "offers-en": { kind: "offers", lang: "en", ...demo, ...yettel, offers: [{ label: "Same plan, lower", amount: 7490, detail: "Same 20 GB, cancel any time", lockInMonths: null, permanent: true }, { label: "Loyalty deal", amount: 6990, detail: "Same 20 GB", lockInMonths: 12, permanent: true }] },
  "offers-3-en": { kind: "offers", lang: "en", ...demo, ...yettel, offers: [{ label: "Same plan, lower", amount: 7490, detail: "Same 20 GB, cancel any time" }, { label: "Loyalty deal", amount: 6990, detail: "Same 20 GB", lockInMonths: 12 }, { label: "Promo price", amount: 5990, detail: "Same 20 GB for 3 months, then 9 990 Ft", permanent: false }] },
  "offers-temp-en": { kind: "offers", lang: "en", ...demo, ...yettel, offers: [{ label: "Promo price", amount: 5990, detail: "For 3 months, then 9 990 Ft", permanent: false }, { label: "Loyalty deal", amount: 7990, detail: "Same 20 GB", lockInMonths: 24, permanent: true }] },
  "done-en": { kind: "done", lang: "en", ...demo, ...yettel, before: 9990, after: 7490, date: "5 Dec 2026" },
  "deal-hu": { kind: "deal", lang: "hu", ...demo, other: "Yettel", what: "mobilcsomag 20 GB", amount: 9990, goal: "negotiate", status: "lejárt a hűségidő", next: { text: "a Pariti felhívja a Yettelt", at: nextMonday10() } },
  "offers-hu": { kind: "offers", lang: "hu", ...demo, other: "Yettel", what: "mobilcsomag 20 GB", amount: 9990, offers: [{ label: "Csomag, kisebb ár", amount: 7490, detail: "Ugyanaz a 20 GB, bármikor felmondható" }, { label: "Hűségajánlat", amount: 6990, detail: "Ugyanaz a 20 GB", lockInMonths: 12 }] },
  "done-hu": { kind: "done", lang: "hu", ...demo, other: "Yettel", what: "mobilcsomag 20 GB", before: 9990, after: 7490, date: "2026. december 5." },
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
const forged = await cardUrl(site, CARDS["done-en"], "not-the-secret");
const notSaving = await cardUrl(site, { ...(CARDS["done-en"] as any), after: 12990 }, secret);
for (const [what, url] of [["forged signature", forged], ["receipt without a saving", notSaving]])
  console.log(`${what}: ${(await fetch(url)).status}`);

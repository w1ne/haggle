// Card images Pariti sends in WhatsApp: a deal, a plan, offers side by side, and the "done" receipt.
//
// The agent server describes a card as data, signs it with VOICE_SECRET, and the site draws it
// (app/api/card/route.tsx). Only signed cards are drawn, so nobody can make a "Pariti says you saved
// 1 000 000 Ft" picture on our domain. Every figure on a card that is worked out (a year's cost, a
// saving, the best offer) is worked out here, in code, never by the model.
//
// Plain TypeScript without JSX: the agent server (voice/) imports it too.

export type Lang = "en" | "hu";
export type Period = "month" | "year";
type Base = { lang: Lang; demo?: boolean; other: string; what: string; currency: string; period?: Period };

export type DealCard = Base & {
  kind: "deal"; amount?: number; renews?: string; noticeDays?: number; goal?: string; maxPrice?: number; status?: string
  renewsOn?: string; // ISO date, when known: the notice deadline is worked out from it
  next?: { text: string; at?: number }; // the next action, e.g. "Pariti calls Yettel", and when
};
export type PlanCard = Base & { kind: "plan"; amount: number; target?: number; walkAway?: number; channel?: "call" | "write"; steps: string[] };
export type Offer = { label: string; amount: number; detail?: string; lockInMonths?: number | null; permanent?: boolean };
export type OffersCard = Base & { kind: "offers"; amount?: number; offers: Offer[] };
export type DoneCard = Base & { kind: "done"; before: number; after: number; date: string; source?: string };
export type Card = DealCard | PlanCard | OffersCard | DoneCard;

// --- Money, in code ---
export const perYear = (amount: number, period: Period = "month") => amount * (period === "year" ? 1 : 12);
// What a new price saves in a year against the old one. Negative: it costs more.
export const yearlySaving = (before: number, after: number, period: Period = "month") => perYear(before - after, period);
// The cheapest offer's index, or -1.
export const cheapest = (offers: { amount: number }[]) => offers.reduce((b, o, i) => (b < 0 || o.amount < offers[b].amount ? i : b), -1);

// Which offer is best, from price AND terms. Rules, in order:
//  - a temporary price never counts as best (it goes back up);
//  - only offers that cost less than now count;
//  - an offer without lock-in beats one with lock-in, unless the lock-in one saves at least
//    10% of a year's current cost more (a small saving is not worth being tied in).
// -1 when no offer qualifies, or when there is nothing to compare against.
export const LOCK_IN_WORTH = 0.1;
// Note: code judges price, lock-in and whether the price lasts. It does not judge what the plan contains
// (data, speed): only like-for-like offers should go on one card.
export function bestOffer(now: number | undefined, offers: Offer[], period: Period = "month"): { index: number; why: "no-lock-in" | "saves-most" | "only-lasting" | null } {
  if (now == null || offers.length < 2) return { index: -1, why: null };
  const scored = offers
    .map((o, index) => ({ index, o, saving: yearlySaving(now, o.amount, period), locked: (o.lockInMonths ?? 0) > 0 }))
    .filter((x) => x.o.permanent !== false && x.saving > 0);
  const top = (xs: typeof scored) => xs.reduce<(typeof scored)[number] | null>((b, x) => (!b || x.saving > b.saving ? x : b), null);
  const free = top(scored.filter((x) => !x.locked));
  const locked = top(scored.filter((x) => x.locked));
  const lasting = scored.length === 1 && offers.some((o) => o.permanent === false) ? "only-lasting" : null;
  if (free && (!locked || locked.saving - free.saving < LOCK_IN_WORTH * perYear(now, period))) return { index: free.index, why: lasting ?? (locked ? "no-lock-in" : "saves-most") };
  if (locked) return { index: locked.index, why: lasting ?? "saves-most" };
  return { index: -1, why: null };
}

// The last day to cancel or change before a renewal: the renewal date minus the notice period.
export function noticeDeadline(renewsOn: string, noticeDays: number) {
  const d = new Date(`${renewsOn}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(renewsOn) || Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() - noticeDays);
  return d;
}
const TZ = "Europe/Budapest";
export const dayText = (d: Date, lang: Lang) => d.toLocaleDateString(lang === "hu" ? "hu-HU" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const whenText = (at: number, lang: Lang) =>
  new Date(at).toLocaleString(lang === "hu" ? "hu-HU" : "en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ });
export const daysLeft = (d: Date, now = Date.now()) => Math.ceil((d.getTime() - now) / 86400_000);

export function price(n: number, currency = "HUF", lang: Lang = "en") {
  // Forint the Hungarian way in both languages: "9 990 Ft".
  if (currency === "HUF") return `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} Ft`;
  try {
    return new Intl.NumberFormat(lang === "hu" ? "hu-HU" : "en-US", { style: "currency", currency, maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
  } catch {
    return `${n} ${currency}`;
  }
}

// --- Checking a card before it is drawn ---
const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e12;
const str = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
export function check(c: Card): string | null {
  if (!c || !["deal", "plan", "offers", "done"].includes(c.kind)) return "unknown card";
  if (c.lang !== "en" && c.lang !== "hu") return "lang";
  if (!str(c.other, 40) || !str(c.what, 60) || !/^[A-Z]{3}$/.test(c.currency ?? "")) return "other, what or currency";
  if (c.period && c.period !== "month" && c.period !== "year") return "period";
  if (c.kind === "plan" && (!num(c.amount) || !Array.isArray(c.steps) || c.steps.length > 4 || c.steps.some((s) => !str(s, 140)))) return "plan";
  if (c.kind === "offers" && (!Array.isArray(c.offers) || !c.offers.length || c.offers.length > 3 || c.offers.some((o) => !num(o.amount) || !str(o.label, 24) || (o.detail != null && !str(o.detail, 80)) || (o.lockInMonths != null && (!num(o.lockInMonths) || o.lockInMonths > 120))))) return "offers";
  if (c.kind === "deal" && ((c.renewsOn != null && !/^\d{4}-\d{2}-\d{2}$/.test(c.renewsOn)) || (c.next != null && !str(c.next.text, 80)))) return "deal";
  // A receipt only for a real saving.
  if (c.kind === "done" && (!num(c.before) || !num(c.after) || c.after >= c.before || !str(c.date, 30))) return "done: needs before > after";
  return null;
}

// --- Signing: HMAC-SHA256 with VOICE_SECRET, Web Crypto so it runs in the Worker and in Node ---
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));
async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`card.${data}`)))).slice(0, 32);
}

// The address of a card's PNG, valid for `days`.
export async function cardUrl(site: string, card: Card, secret: string, days = 7) {
  const d = b64url(new TextEncoder().encode(JSON.stringify({ ...card, exp: Math.floor(Date.now() / 1000) + days * 86400 })));
  return `${site.replace(/\/$/, "")}/api/card?d=${d}&s=${await hmac(secret, d)}`;
}

// The card in a signed address, or why not.
export async function readCard(d: string, s: string, secret: string): Promise<Card | string> {
  if (!d || !s || s.length !== 32 || d.length > 6000) return "missing";
  const want = await hmac(secret, d);
  let same = 0;
  for (let i = 0; i < 32; i++) same |= want.charCodeAt(i) ^ s.charCodeAt(i);
  if (same) return "signature";
  let c: Card & { exp?: number };
  try {
    c = JSON.parse(new TextDecoder().decode(fromB64url(d)));
  } catch {
    return "data";
  }
  if (!c.exp || c.exp < Date.now() / 1000) return "expired";
  return check(c) ?? c;
}

// --- Words on the cards ---
export const WORDS = {
  en: {
    demo: "DEMO DATA",
    month: "a month",
    year: "a year",
    perYear: (s: string) => `${s} a year`,
    renews: "Renews",
    notice: "Notice",
    days: (n: number) => `${n} days`,
    goal: "Goal",
    walkAway: "Walk away above",
    status: "Status",
    goals: { negotiate: "Lower price", renew_if: "Renew only at a good price", renew: "Renew", cancel: "Cancel", remind: "Reminder in time" } as Record<string, string>,
    plan: "The plan",
    now: "Now",
    aim: "Aim",
    ifAgreed: (s: string) => `If they agree: ${s} saved a year`,
    byCall: "By phone · Pariti says it is an AI · nothing agreed without your tap",
    byWrite: "In writing · you approve every message before it goes",
    offers: "Offers",
    yours: "What you pay now",
    best: "Best",
    cheapest: "Cheapest",
    lockIn: (m: number) => `${m}-month commitment`,
    temporary: "Temporary price",
    forNow: (s: string, period: string) => `${s} less ${period}, for now`,
    noLockIn: "No commitment",
    bestWhy: { "no-lock-in": "Best: saves without tying you in", "saves-most": "Best: saves the most", "only-lasting": "Best: the only saving that lasts" } as Record<string, string>,
    deadline: "Cancel or change by",
    daysLeft: (n: number) => (n < 0 ? "passed" : n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`),
    next: "Next",
    saves: (s: string) => `saves ${s} a year`,
    more: (s: string) => `${s} more a year`,
    same: "same as now",
    done: "Done",
    saved: "You saved",
    from: (a: string, b: string) => `${a} → ${b}`,
    agreed: (d: string) => `Agreed ${d}`,
    footer: "Amounts worked out in code · nothing agreed without your tap",
    doneFooter: "Saving worked out in code from the agreed price · keep their written confirmation",
  },
  hu: {
    demo: "DEMÓ ADAT",
    month: "havonta",
    year: "évente",
    perYear: (s: string) => `évente ${s}`,
    renews: "Megújul",
    notice: "Felmondási idő",
    days: (n: number) => `${n} nap`,
    goal: "Cél",
    walkAway: "Ennél többet nem",
    status: "Állapot",
    goals: { negotiate: "Alacsonyabb ár", renew_if: "Csak jó áron hosszabbítani", renew: "Hosszabbítás", cancel: "Lemondás", remind: "Időben szólni" } as Record<string, string>,
    plan: "A terv",
    now: "Most",
    aim: "Cél",
    ifAgreed: (s: string) => `Ha elfogadják: évente ${s} megtakarítás`,
    byCall: "Telefonon · a Pariti elmondja, hogy MI · semmi nincs elfogadva a jóváhagyásod nélkül",
    byWrite: "Írásban · minden üzenetet te hagysz jóvá, mielőtt elmegy",
    offers: "Ajánlatok",
    yours: "Amit most fizetsz",
    best: "Legjobb",
    cheapest: "Legolcsóbb",
    lockIn: (m: number) => `${m} hónap hűségidő`,
    temporary: "Ideiglenes ár",
    forNow: (s: string, period: string) => `${period} ${s}-tal kevesebb, egyelőre`,
    noLockIn: "Nincs hűségidő",
    bestWhy: { "no-lock-in": "Legjobb: megtakarítás hűségidő nélkül", "saves-most": "Legjobb: ez spórol a legtöbbet", "only-lasting": "Legjobb: az egyetlen tartós megtakarítás" } as Record<string, string>,
    deadline: "Felmondás vagy módosítás eddig",
    daysLeft: (n: number) => (n < 0 ? "lejárt" : n === 0 ? "ma" : n === 1 ? "holnap" : `${n} nap múlva`),
    next: "Következő",
    saves: (s: string) => `évente ${s} megtakarítás`,
    more: (s: string) => `évente ${s}-tal több`,
    same: "ugyanannyi",
    done: "Kész",
    saved: "Megtakarítottál",
    from: (a: string, b: string) => `${a} → ${b}`,
    agreed: (d: string) => `Megállapodva: ${d}`,
    footer: "Az összegeket kód számolja · semmi nincs elfogadva a jóváhagyásod nélkül",
    doneFooter: "A megtakarítást kód számolta a megállapodott árból · őrizd meg az írásos visszaigazolást",
  },
};

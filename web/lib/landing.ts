// Illustrative numbers for the landing page. They match the demo person in the WhatsApp demo
// (voice/scripts/seed-demo.ts): Yettel, 20 GB, 9 990 Ft a month. Savings are worked out here, not typed in.

export const WHATSAPP = "15556530920";

export function waHref(fix = "") {
  const text = fix.trim()
    ? `Hi Pariti, I want to fix ${fix.trim()}.`
    : "Hi Pariti, I want to check my contracts.";
  return `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(text)}`;
}

/** 9990 → "9 990 Ft", with non-breaking spaces so a price never splits across lines. */
export function ft(n: number) {
  return `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} Ft`;
}

export const yearlySaving = (before: number, after: number) => Math.max(0, (before - after) * 12);

export const DEMO = {
  provider: "Yettel",
  plan: "Mobile, 20 GB",
  before: 9990,
  pooled: 47,
  month: "December",
  customerNo: "1234 5678",
  rivals: ["Telekom", "One"] as const,
};

export type Option = { name: string; short: string; tag: string; price: number; pros: string; cons: string };

export const OPTIONS: Option[] = [
  {
    name: `Stay with ${DEMO.provider}`,
    short: DEMO.provider,
    tag: "Easiest",
    price: 7490,
    pros: "No switching, same number\nSame 20 GB\nStarts right away",
    cons: "Not the lowest price",
  },
  {
    name: "One",
    short: "One",
    tag: "Lowest price",
    price: 6990,
    pros: "Cheapest of the three\n30 GB of data",
    cons: "24-month contract\nNew SIM, number moved over",
  },
  {
    name: "Telekom",
    short: "Telekom",
    tag: "Shortest contract",
    price: 7290,
    pros: "Only 6 months\nSame 20 GB",
    cons: "Switching takes a few days",
  },
];

export const bestWon = Math.min(...OPTIONS.map((o) => o.price));

/* The "your contracts" card in the hero: one person's contracts, all illustrative. */

export type ContractState = "act" | "soon" | "ok";
export type Contract = {
  name: string;
  kind: string;
  cost: string;
  note: string;
  doing: string;
  state: ContractState;
  /** Money a year Pariti can save on it. */
  saves?: number;
  /** Money the person is owed. */
  owed?: number;
};

export const CONTRACTS: Contract[] = [
  { name: DEMO.provider, kind: "Mobile, 20 GB", cost: `${ft(DEMO.before)} / mo`, note: `Overpaying by ${ft(DEMO.before - OPTIONS[0].price)} a month`, doing: "Calling for you", state: "act", saves: yearlySaving(DEMO.before, OPTIONS[0].price) },
  { name: "Streaming bundle", kind: "Subscription", cost: `${ft(3490)} / mo`, note: "Not opened in 2 months", doing: "Cancel it?", state: "act", saves: 3490 * 12 },
  { name: "Webshop redesign", kind: "Freelance client", cost: ft(850000), note: "Invoice 21 days late", doing: "Reminder drafted", state: "act", owed: 850000 },
  { name: "Gym membership", kind: "Subscription", cost: `${ft(12900)} / mo`, note: "Renews 1 January", doing: "Notice due 15 Dec", state: "soon" },
  { name: "Telekom", kind: "Home internet", cost: `${ft(12990)} / mo`, note: "Loyalty ends 14 March", doing: "Reminder set", state: "soon" },
  { name: "Car insurance", kind: "Insurance", cost: `${ft(7200)} / mo`, note: "Fair price for your car", doing: "Nothing to do", state: "ok" },
];

export const yearlyToSave = CONTRACTS.reduce((s, c) => s + (c.saves ?? 0), 0);
export const owedTotal = CONTRACTS.reduce((s, c) => s + (c.owed ?? 0), 0);

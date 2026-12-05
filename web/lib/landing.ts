// Illustrative numbers for the landing page. They match the demo person in the WhatsApp demo
// (voice/scripts/seed-demo.ts): Yettel, 20 GB, 9 990 Ft a month. Savings are worked out here, not typed in.

export const WHATSAPP = "15556530920";

export const waHref = () =>
  `https://wa.me/${WHATSAPP}?text=${encodeURIComponent("Hi Pariti, I want to lower my bill.")}`;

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

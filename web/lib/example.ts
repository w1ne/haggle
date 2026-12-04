import type { Audit, Extraction } from "./schema";

// A made-up quote so visitors can see a full result without uploading anything.
// The page labels it "Example" wherever it is shown. Vendors are fictional.

export const exampleExtraction: Extraction = {
  docType: "quote",
  title: "Brake service quote",
  summary: "Front and rear brake service for a 2018 Skoda Octavia, quoted at 186 400 Ft.",
  language: "Hungarian",
  currency: "HUF",
  vendor: { name: "Example Autószerviz Kft.", email: "ajanlat@example.com", phone: null, location: "Budapest" },
  lines: [
    { description: "Front brake pads (set)", quantity: 1, unitPrice: 28900, total: 28900 },
    { description: "Front brake discs (pair)", quantity: 1, unitPrice: 54800, total: 54800 },
    { description: "Rear brake pads (set)", quantity: 1, unitPrice: 21500, total: 21500 },
    { description: "Labour, 3.5 hours", quantity: 3.5, unitPrice: 14000, total: 49000 },
    { description: "Brake fluid change", quantity: 1, unitPrice: 14900, total: 14900 },
    { description: "Brake system cleaning package", quantity: 1, unitPrice: 9800, total: 9800 },
    { description: "Workshop materials and disposal", quantity: 1, unitPrice: 7500, total: 7500 },
  ],
  statedTotal: 186400,
  terms: [{ label: "Validity", detail: "Quote valid for 5 days." }],
};

export const exampleAudit: Audit = {
  headline: "The brakes are fine. It's the “cleaning package” that needs stopping.",
  lines: [
    { index: 0, verdict: "fair", fairLow: 22000, fairHigh: 30000, reason: "In line with brand-name pads for this model.", source: null },
    { index: 1, verdict: "high", fairLow: 36000, fairHigh: 44000, reason: "The same discs sell for well under this at parts retailers.", source: null },
    { index: 2, verdict: "fair", fairLow: 17000, fairHigh: 23000, reason: "Normal price for rear pads.", source: null },
    { index: 3, verdict: "high", fairLow: 28000, fairHigh: 35000, reason: "This job is usually billed at 2 to 2.5 hours, not 3.5.", source: null },
    { index: 4, verdict: "fair", fairLow: 12000, fairHigh: 16000, reason: "Reasonable if the fluid is older than two years.", source: null },
    { index: 5, verdict: "padding", fairLow: 0, fairHigh: 0, reason: "Cleaning is part of fitting new pads. It should not be a separate charge.", source: null },
    { index: 6, verdict: "padding", fairLow: 0, fairHigh: 2000, reason: "A flat “materials” fee with nothing itemised.", source: null },
  ],
  termFlags: [
    { label: "Quote valid for 5 days", risk: "Short deadlines push you to decide before you can compare.", ask: "Ask for 14 days in writing." },
  ],
  leverage: [
    "Brake jobs are standard work that many garages nearby can do this week.",
    "The discs have a public retail price, so the mark-up is easy to show.",
  ],
  counterOffer: {
    subject: "Árajánlat pontosítása – Skoda Octavia fékszerviz",
    body:
      "Tisztelt Szerviz!\n\nKöszönöm az árajánlatot. Mielőtt döntök, három tételt szeretnék pontosítani:\n\n1. Első féktárcsák: ugyanez a típus alkatrész-kereskedésben jóval kedvezőbb áron elérhető. Tudnak ezen módosítani?\n2. Munkadíj: ez a munka jellemzően 2–2,5 óra. Mi indokolja a 3,5 órát?\n3. A „tisztító csomag” és az „anyagköltség” tételeket kérem, vegyék ki, mivel ezek a betétcsere részei.\n\nKérem, küldjenek módosított, mindent tartalmazó végösszeget írásban.\n\nKöszönettel",
    targetTotal: 152000,
  },
  rfq: {
    subject: "Árajánlatkérés – Skoda Octavia (2018) fékszerviz",
    body:
      "Tisztelt Szerviz!\n\nÁrajánlatot szeretnék kérni az alábbi munkára egy 2018-as Skoda Octavia esetében:\n\n– első fékbetétek és féktárcsák cseréje\n– hátsó fékbetétek cseréje\n– fékfolyadék-csere\n\nKérem, írják meg a teljes, mindent tartalmazó végösszeget (alkatrész, munkadíj, ÁFA), és a legkorábbi időpontot.\n\nKöszönettel",
  },
  competitors: [
    { name: "Example Garage A", url: null, email: "a@example.com", phone: null, why: "Independent garage, 2 km away, publishes hourly rates." },
    { name: "Example Garage B", url: null, email: "b@example.com", phone: null, why: "Brake specialist with same-week slots." },
    { name: "Example Garage C", url: null, email: null, phone: "+36 1 000 0000", why: "Chain workshop with fixed-price brake service." },
  ],
};

import type { Audit, Extraction } from "./schema";

// A made-up quote so visitors can see a full result without uploading anything.
// The page labels it "Example" wherever it is shown. Vendors are fictional.

export const quoteExtraction: Extraction = {
  docType: "quote",
  title: "Brake service quote",
  summary: "Front and rear brake service for a 2018 Skoda Octavia, quoted at 186 400 Ft.",
  language: "Hungarian",
  currency: "HUF",
  termMonths: null,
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

export const quoteAudit: Audit = {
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
    { label: "Quote valid for 5 days", risk: "Short deadlines push you to decide before you can compare.", ask: "Ask for 14 days in writing.", quote: null, wording: null, fallback: null, certain: false, now: null, asked: null },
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

// A made-up flat lease: the contract example.
export const exampleExtraction: Extraction = {
  docType: "contract",
  title: "Flat rental contract",
  summary: "12-month lease of a one-bedroom flat in Budapest at 280 000 Ft a month.",
  language: "Hungarian",
  currency: "HUF",
  termMonths: 12,
  vendor: { name: "Example Ingatlan Kft.", email: "berles@example.com", phone: null, location: "Budapest" },
  lines: [
    { description: "Monthly rent", quantity: 12, unitPrice: 280000, total: 3360000 },
  ],
  statedTotal: null,
  terms: [
    { label: "Deposit", detail: "Three months of rent, 840 000 Ft." },
    { label: "Rent increase", detail: "Landlord may raise the rent by 10% from month 7." },
    { label: "Early termination", detail: "Tenant pays three months of rent if leaving before the end." },
  ],
};

export const exampleAudit: Audit = {
  headline: "The rent is fine. It's the small print that's expensive.",
  lines: [
    { index: 0, verdict: "fair", fairLow: 250000, fairHigh: 300000, reason: "In line with similar flats in the district.", source: null },
  ],
  termFlags: [
    {
      label: "Rent can rise 10% after six months",
      quote: "A Bérbeadó a 7. hónaptól a bérleti díjat 10%-kal megemelheti.",
      risk: "28 000 Ft more every month for the last six months of a fixed-term lease.",
      ask: "No increase during the fixed term.",
      wording: "A bérleti díj a határozott időtartam alatt nem módosítható.",
      fallback: "An increase capped at official inflation, from month 10 at the earliest.",
      certain: true,
      now: { amount: 28000, times: 6 },
      asked: { amount: 0, times: 6 },
    },
    {
      label: "Fixed move-out cleaning fee",
      quote: "A Bérlő kiköltözéskor 60 000 Ft takarítási díjat fizet.",
      risk: "You pay even if you hand the flat back clean.",
      ask: "Remove it. You return the flat clean, or pay the actual invoice.",
      wording: "A Bérlő a lakást kitakarított állapotban adja vissza; ennek hiányában a takarítás számlával igazolt költségét téríti meg.",
      fallback: "Fee only if the flat is not clean, capped at 30 000 Ft.",
      certain: true,
      now: { amount: 60000, times: 1 },
      asked: { amount: 0, times: 1 },
    },
    {
      label: "Contract preparation fee",
      quote: "A szerződéskötés díja 50 000 Ft, amely a Bérlőt terheli.",
      risk: "A one-off charge for the landlord's own paperwork.",
      ask: "Remove it.",
      wording: "A szerződéskötés költségeit a Bérbeadó viseli.",
      fallback: "Split it in half.",
      certain: true,
      now: { amount: 50000, times: 1 },
      asked: { amount: 0, times: 1 },
    },
    {
      label: "Three months' rent if you leave early",
      quote: "Idő előtti felmondás esetén a Bérlő háromhavi bérleti díjnak megfelelő kötbért fizet.",
      risk: "840 000 Ft if a job or family change makes you move.",
      ask: "One month of rent with 30 days' notice.",
      wording: "A Bérlő a szerződést 30 napos felmondási idővel felmondhatja; ebben az esetben egyhavi bérleti díjnak megfelelő összeget fizet.",
      fallback: "Two months of rent, or none if you bring a replacement tenant.",
      certain: false,
      now: { amount: 840000, times: 1 },
      asked: { amount: 280000, times: 1 },
    },
    {
      label: "Three-month deposit",
      quote: "A Bérlő háromhavi bérleti díjnak megfelelő óvadékot fizet.",
      risk: "840 000 Ft of your money held by the landlord for a year.",
      ask: "Two months, returned within 15 days of moving out.",
      wording: "Az óvadék összege kéthavi bérleti díj, amelyet a Bérbeadó a kiköltözést követő 15 napon belül visszafizet.",
      fallback: "Three months, but with the 15-day return deadline in writing.",
      certain: false,
      now: { amount: 840000, times: 1 },
      asked: { amount: 560000, times: 1 },
    },
  ],
  leverage: [
    "You are ready to sign this week if the terms are fair.",
    "A fixed-term lease already protects the landlord's income, so a mid-term increase is hard to justify.",
  ],
  counterOffer: {
    subject: "Bérleti szerződés – módosítási javaslatok aláírás előtt",
    body:
      "Tisztelt Bérbeadó!\n\nKöszönöm a szerződéstervezetet. A lakást szeretném kibérelni, és a héten alá tudom írni, ha az alábbi pontokban meg tudunk egyezni:\n\n1. Bérleti díj: a határozott idő alatt ne változzon (a 10%-os emelés törlése).\n2. Takarítási díj: a fix 60 000 Ft helyett a lakást tisztán adom vissza, vagy a tényleges számlát térítem meg.\n3. Szerződéskötési díj: kérem, ezt a Bérbeadó viselje.\n4. Idő előtti felmondás: 30 napos felmondási idő és egyhavi bérleti díj.\n5. Óvadék: kéthavi bérleti díj, 15 napon belüli visszafizetéssel.\n\nKérem, írja meg, mely pontokat tudja elfogadni.\n\nKöszönettel",
    targetTotal: null,
  },
  rfq: { subject: "", body: "" },
  competitors: [],
};

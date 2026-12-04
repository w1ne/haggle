import { z } from "zod";

// What the document says. Read by the model, never judged here.
export const Extraction = z.object({
  docType: z.enum(["quote", "bill", "invoice", "contract", "other"]),
  title: z.string().describe("Short name for this document, e.g. 'Brake service quote'"),
  summary: z.string().describe("One sentence: what is being sold, to whom, for how much"),
  language: z.string().describe("Language of the document, e.g. 'Hungarian'"),
  currency: z.string().describe("ISO 4217 code, e.g. HUF, EUR, USD"),
  vendor: z.object({
    name: z.string(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    location: z.string().nullable().describe("City or address if stated"),
  }),
  lines: z.array(
    z.object({
      description: z.string(),
      quantity: z.number().nullable(),
      unitPrice: z.number().nullable(),
      total: z.number().describe("Line total as printed, in the document currency"),
    }),
  ),
  statedTotal: z.number().nullable().describe("Grand total as printed, if any"),
  terms: z.array(
    z.object({
      label: z.string().describe("e.g. 'Auto-renewal', 'Cancellation fee', 'Warranty'"),
      detail: z.string(),
    }),
  ),
});
export type Extraction = z.infer<typeof Extraction>;

// The model's judgement of each line, plus the messages to send.
export const Audit = z.object({
  headline: z
    .string()
    .describe("One punchy line a friend would say about this deal. Witty, never insulting the user."),
  lines: z.array(
    z.object({
      index: z.number().describe("Index into the extracted lines, starting at 0"),
      verdict: z.enum(["fair", "high", "padding", "unclear"]),
      fairLow: z.number().nullable().describe("Low end of a fair price for this line, document currency"),
      fairHigh: z.number().nullable().describe("High end of a fair price for this line, document currency"),
      reason: z.string().describe("One sentence, plain words"),
      source: z.string().nullable().describe("URL backing the fair range, if one was found"),
    }),
  ),
  termFlags: z.array(
    z.object({
      label: z.string(),
      risk: z.string().describe("What it can cost the customer"),
      ask: z.string().describe("What to ask the vendor to change"),
    }),
  ),
  leverage: z.array(z.string()).describe("Facts the customer can use in the negotiation"),
  counterOffer: z.object({
    subject: z.string(),
    body: z.string().describe("Message to the current vendor, in the document's language, from the customer"),
    targetTotal: z.number().nullable(),
  }),
  rfq: z.object({
    subject: z.string(),
    body: z
      .string()
      .describe("Request for a written all-in price for the same work, to send to competitors, in the document's language"),
  }),
  competitors: z.array(
    z.object({
      name: z.string(),
      url: z.string().nullable(),
      email: z.string().nullable(),
      phone: z.string().nullable(),
      why: z.string().describe("Why this vendor is worth asking"),
    }),
  ),
});
export type Audit = z.infer<typeof Audit>;

// A vendor's answer, read and judged.
export const ReplyReview = z.object({
  offerTotal: z.number().nullable().describe("All-in price now on the table from this vendor"),
  summary: z.string().describe("One sentence: what they said"),
  recommendation: z.enum(["accept", "counter", "drop"]),
  reasoning: z.string(),
  nextMessage: z.object({
    subject: z.string(),
    body: z.string().describe("Next message to this vendor, same language as their reply"),
  }),
});
export type ReplyReview = z.infer<typeof ReplyReview>;

// Arithmetic done in code, never by the model.
export type Money = {
  total: number; // what the customer is asked to pay
  linesSum: number;
  arithmeticGap: number; // stated total minus sum of lines
  overpayLow: number; // against the high end of fair
  overpayHigh: number; // against the low end of fair
  fairTotal: number; // total minus conservative overpay
  score: number; // 0 fair .. 100 rip-off
};

export function money(x: Extraction, a: Audit): Money {
  const linesSum = x.lines.reduce((s, l) => s + l.total, 0);
  const total = x.statedTotal ?? linesSum;
  let overpayLow = 0;
  let overpayHigh = 0;
  for (const v of a.lines) {
    const line = x.lines[v.index];
    if (!line || v.verdict === "fair" || v.verdict === "unclear") continue;
    if (v.fairHigh != null) overpayLow += Math.max(0, line.total - v.fairHigh);
    if (v.fairLow != null) overpayHigh += Math.max(0, line.total - v.fairLow);
  }
  overpayHigh = Math.max(overpayHigh, overpayLow);
  const share = total > 0 ? overpayLow / total : 0;
  return {
    total,
    linesSum,
    arithmeticGap: x.statedTotal == null ? 0 : x.statedTotal - linesSum,
    overpayLow,
    overpayHigh,
    fairTotal: total - overpayLow,
    score: Math.min(100, Math.round(share * 250)), // 40% overpay = 100
  };
}

export type StreamEvent =
  | { t: "step"; label: string }
  | { t: "search"; query: string }
  | { t: "note"; text: string }
  | { t: "extraction"; data: Extraction }
  | { t: "audit"; data: Audit }
  | { t: "error"; message: string };

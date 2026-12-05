import { PLAIN } from "@/lib/plain";
import { gemini, structured } from "@/lib/gemini";
import { ReplyReview } from "@/lib/schema";

export const maxDuration = 120;

export async function POST(req: Request) {
  const { extraction, vendor, sent, reply, bestOffer, isCurrentVendor, flags, previous } = await req.json();
  try {
    return Response.json(
      await structured(gemini(), ReplyReview, [
        {
          text:
            `Write everything the customer reads in simple language. ${PLAIN}\nA customer is negotiating this ${extraction.docType}:\n${JSON.stringify(extraction, null, 2)}\n\n` +
            `${isCurrentVendor ? "The original vendor" : "A competing vendor"}, ${vendor}, was sent:\n${sent}\n\n` +
            `They replied:\n${reply}\n\n` +
            (bestOffer != null
              ? `The best written all-in offer from any other vendor so far is ${bestOffer} ${extraction.currency}.\n`
              : `No other vendor has made a written offer yet.\n`) +
            (flags?.length
              ? `These terms were flagged and asked to be changed:\n${JSON.stringify(flags, null, 2)}\n` +
                (previous?.length ? `Where each stood before this reply:\n${JSON.stringify(previous)}\n` : "") +
                `Under terms, say where each flagged term stands now, by index. Keep an earlier 'accepted' or 'partly' unless this reply takes it back. For 'partly', give the cost under their counter-proposal as amount and times; do not multiply. If they keep the amount as written and concede only something else (a deadline, a condition), the cost under their proposal equals the cost as written. In the next message, bank what they agreed, push the valuable terms still open and offer the fallback where they refused.\n`
              : "") +
            `Read the reply. State the all-in price now on the table if they gave one. Recommend accept, counter or drop, and write the customer's next message to this vendor. ` +
            `You may cite the best other offer as a real competing price, without naming that vendor. Never invent offers, facts or deadlines. If they dodged the price, ask again for the all-in price in writing.`,
        },
      ]),
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Something went wrong.";
    return Response.json({ error: message }, { status: 500 });
  }
}

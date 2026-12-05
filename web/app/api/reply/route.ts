import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { ReplyReview } from "@/lib/schema";

export const maxDuration = 120;

export async function POST(req: Request) {
  const { extraction, vendor, sent, reply, bestOffer, isCurrentVendor, flags, previous } = await req.json();
  try {
    const client = new Anthropic();
    const res = await client.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: "medium", format: zodOutputFormat(ReplyReview) },
      messages: [
        {
          role: "user",
          content:
            `Write everything the customer reads in simple language. Use simple words and short sentences that a person with no legal or business training understands at first read. No legal jargon; if a legal term is unavoidable, explain it in a few plain words.\nA customer is negotiating this ${extraction.docType}:\n${JSON.stringify(extraction, null, 2)}\n\n` +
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
      ],
    });
    if (!res.parsed_output) throw new Error("Could not read the reply.");
    return Response.json(res.parsed_output);
  } catch (err) {
    const message =
      err instanceof Anthropic.AuthenticationError || String(err).includes("authentication method")
        ? "Live audits are not switched on here yet (the server has no Claude API key). Try the example below."
        : err instanceof Error
          ? err.message
          : "Something went wrong.";
    return Response.json({ error: message }, { status: 500 });
  }
}

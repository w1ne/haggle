import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { Audit, Extraction, type StreamEvent } from "@/lib/schema";

export const maxDuration = 300;

const MODEL = "claude-opus-5-5";
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;

async function toBlocks(files: File[], text: string): Promise<Anthropic.ContentBlockParam[]> {
  const blocks: Anthropic.ContentBlockParam[] = [];
  for (const f of files) {
    const data = Buffer.from(await f.arrayBuffer()).toString("base64");
    if (f.type === "application/pdf") {
      blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data } });
    } else if ((IMAGE_TYPES as readonly string[]).includes(f.type)) {
      blocks.push({
        type: "image",
        source: { type: "base64", media_type: f.type as (typeof IMAGE_TYPES)[number], data },
      });
    } else {
      blocks.push({ type: "text", text: `File ${f.name}:\n${await f.text()}` });
    }
  }
  if (text.trim()) blocks.push({ type: "text", text: `Pasted by the customer:\n${text}` });
  return blocks;
}

export async function POST(req: Request) {
  const form = await req.formData();
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  const text = String(form.get("text") ?? "");
  const goal = String(form.get("goal") ?? "");
  const place = String(form.get("place") ?? "");

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: StreamEvent) => controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      try {
        if (files.length === 0 && !text.trim()) throw new Error("Nothing to read: drop a file or paste the text.");
        const client = new Anthropic();
        const docs = await toBlocks(files, text);

        // 1. Read the document.
        send({ t: "step", label: "Reading your document" });
        const read = await client.messages.parse({
          model: MODEL,
          max_tokens: 16000,
          output_config: { effort: "low", format: zodOutputFormat(Extraction) },
          messages: [
            {
              role: "user",
              content: [
                ...docs,
                {
                  type: "text",
                  text: "Extract this quote, bill or contract exactly as printed. Copy every priced line; do not merge, drop or recalculate lines. For a contract, list every clause that affects money, duration, renewal, termination, penalties, deposits or liability under terms, quoting its operative words in the detail. Use null where the document does not say.",
                },
              ],
            },
          ],
        });
        const extraction = read.parsed_output;
        if (!extraction) throw new Error("Could not read the document.");
        send({ t: "extraction", data: extraction });

        // 2. Research fair prices and competitors on the web.
        send({ t: "step", label: "Checking prices and finding competitors" });
        const isContract = extraction.docType === "contract";
        const brief = isContract
          ? `A customer was given this contract and has not signed it yet. They want fairer terms.\n` +
            (goal ? `Their goal: ${goal}\n` : "") +
            (place ? `They are in: ${place}\n` : "") +
            `\nExtracted document:\n${JSON.stringify(extraction, null, 2)}\n\n` +
            `Research it on the web. For each clause that costs the customer money or limits them, find what the law in their country says (caps, mandatory rights, notice periods) and what is normal market practice for this kind of contract, and keep the source URLs. ` +
            `Report short plain notes: which clauses are unusual, one-sided or unenforceable, what a fair version looks like, and what the other side commonly accepts. Say plainly when you could not find a reference. This is information for the customer, not legal advice.`
          : `A customer was given this ${extraction.docType} and wants to pay less.\n` +
          (goal ? `Their goal: ${goal}\n` : "") +
          (place ? `They are in: ${place}\n` : "") +
          `\nExtracted document:\n${JSON.stringify(extraction, null, 2)}\n\n` +
          `Research it on the web. For the lines that carry most of the money, find what the same item or work normally costs in this market (catalogue prices, public price lists, standard labour times) and keep the source URLs. ` +
          `Then find three to five competing vendors near the customer who do the same work, with their website and, where published, email and phone. ` +
          `Report what you found as short plain notes: fair price ranges with sources, lines that look padded or unnecessary, contract terms that can cost the customer, and the competitors. Say plainly when you could not find a reference for a line.`;

        const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: brief }];
        let notes = "";
        const seen = new Set<string>();
        for (let turn = 0; turn < 4; turn++) {
          const run = client.beta.messages.stream({
            model: MODEL,
            max_tokens: 32000,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            output_config: { effort: "medium" },
            tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 10 }],
            messages,
          });
          run.on("text", (delta) => {
            notes += delta;
            send({ t: "note", text: delta });
          });
          run.on("contentBlock", (block) => {
            if (block.type === "server_tool_use" && block.name === "web_search") {
              const query = (block.input as { query?: string }).query;
              if (query && !seen.has(query)) {
                seen.add(query);
                send({ t: "search", query });
              }
            }
          });
          const msg = await run.finalMessage();
          if (msg.stop_reason === "refusal") throw new Error("The model declined this document.");
          if (msg.stop_reason !== "pause_turn") break;
          messages.push({ role: "assistant", content: msg.content });
        }

        // 3. Turn the research into verdicts and messages.
        send({ t: "step", label: "Writing the audit and your messages" });
        const judged = await client.messages.parse({
          model: MODEL,
          max_tokens: 20000,
          output_config: { effort: "medium", format: zodOutputFormat(Audit) },
          messages: [
            {
              role: "user",
              content:
                `You are helping a customer negotiate a ${extraction.docType}.\n` +
                (goal ? `Their goal: ${goal}\n` : "") +
                `\nExtracted document:\n${JSON.stringify(extraction, null, 2)}\n\nResearch notes:\n${notes}\n\n` +
                (isContract
                  ? `This is an unsigned contract. Flag every clause worth changing under termFlags, most valuable first: quote it, say what it can cost, what to ask for, the replacement wording and a fallback. Where the cost follows from figures in the document, fill 'now' and 'asked' with the per-payment amount and how many times it is paid; do not multiply or add them up. Count each charge once: if a fee is flagged as a term, mark its priced line 'fair' so it is not counted twice. Leave competitors empty unless switching provider is realistic. The counter-offer is one message to the other side listing the requested changes in order. `
                  : "") +
                `Everything the customer reads (headline, risks, asks, reasons, leverage) must be in simple language. Use simple words and short sentences that a person with no legal or business training understands at first read. No legal jargon; if a legal term is unavoidable, explain it in a few plain words. Messages to the other side stay polite and precise, but also plain.\n` +
                `Give a verdict for every extracted line, by index. Only give a fair range you can back with the notes or with well-known market prices; otherwise use "unclear" with nulls. Do not add up totals: the app does the arithmetic. ` +
                `Write the counter-offer to the current vendor and the request for quotes to competitors as the customer would send them: polite, specific, short, in ${extraction.language}, asking for a written all-in price. Never invent facts, competing offers or deadlines. ` +
                `List only competitors that appear in the research notes.`,
            },
          ],
        });
        if (!judged.parsed_output) throw new Error("Could not write the audit.");
        send({ t: "audit", data: judged.parsed_output });
      } catch (err) {
        const message =
          err instanceof Anthropic.AuthenticationError || String(err).includes("authentication method")
            ? "Live audits are not switched on here yet (the server has no Claude API key). Try the example below."
            : err instanceof Error
              ? err.message
              : "Something went wrong.";
        send({ t: "error", message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}

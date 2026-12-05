// Talk to the chat agent in a terminal, as if on WhatsApp. Started by `./dev chat`.
// Your messages go to the same agent as WhatsApp; its answers are printed instead of sent.
import { createInterface } from "node:readline/promises";
import { whatsapp } from "./whatsapp.ts";

const from = `whatsapp:+${process.env.CHAT_AS ?? "36200000099"}`;
const say = async (_to: string, body: string) => console.log(`\npariti> ${body}\n`);
const rl = createInterface({ input: process.stdin, output: process.stdout });
console.log(`Chatting as ${from}. "settings" gives the settings link, "reset" clears the chat, Ctrl+C quits.\n`);
rl.on("close", () => process.exit(0));
for (;;) {
  const text = (await rl.question("you> ").catch(() => process.exit(0))).trim();
  if (text) await whatsapp({ From: from, Body: text }, say);
}

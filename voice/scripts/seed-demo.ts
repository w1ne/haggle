// A clearly labelled DEMO person with five deals, for testing and showing Pariti without a real customer.
// Every deal has demo: true, which WhatsApp messages, the agent's memory and the web pages show as "DEMO DATA".
//
//   node scripts/seed-demo.ts [--hu] [file]     adds (or resets) the demo person in the chats file
//
// The default file is voice/.data/fake-meta-chats.json, the one scripts/fake-meta.ts uses: not the server's real chats.
// Seeding the real file (CHATS_FILE) only adds this one number and leaves everyone else alone.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Deal } from "../whatsapp.ts";

// Not a real number: +36 00 000 0000.
export const DEMO_NUMBER = "36000000000";
export const DEMO_FILE = fileURLToPath(new URL("../.data/fake-meta-chats.json", import.meta.url));

export const DEMO_DEALS: Deal[] = [
  { id: 1, demo: true, what: "mobile plan 20 GB", other: "Yettel", cost: "9 990 Ft a month", amount: 9990, currency: "HUF", period: "month", status: "loyalty period ended", goal: "negotiate" }, // no number: the call flow asks for it
  { id: 2, demo: true, what: "home internet", other: "Telekom", cost: "12 990 Ft a month", amount: 12990, currency: "HUF", period: "month", renews: "March 2027 (loyalty ends)", status: "in loyalty period", goal: "remind" },
  { id: 3, demo: true, what: "team plan", other: "n8n", cost: "€50 a month", amount: 50, currency: "EUR", period: "month", renews: "2026-12-28", noticeDays: 14, maxPrice: 40, status: "renews soon", goal: "renew_if", otherEmail: "billing@n8n.example" },
  { id: 4, demo: true, what: "subscription", other: "Make.com", cost: "$29 a month", amount: 29, currency: "USD", period: "month", status: "not used any more", goal: "cancel" },
  { id: 5, demo: true, what: "freelance retainer (income)", other: "Client (demo)", cost: "400 000 Ft a month", amount: 400000, currency: "HUF", period: "month", status: "rate unchanged for 2 years", goal: "negotiate" },
];

export function demoChat(language: "English" | "Hungarian" = "English") {
  return {
    history: [],
    memory: ["DEMO DATA: this is a demo person for testing and showing Pariti, not a real customer.", "Their name is Demo Dóra, a freelance designer in Budapest."],
    settings: { voice: "auto", language },
    deals: structuredClone(DEMO_DEALS),
  };
}

export function seed(file = DEMO_FILE, language: "English" | "Hungarian" = "English") {
  let all: Record<string, unknown> = {};
  try {
    all = JSON.parse(readFileSync(file, "utf8"));
  } catch {}
  all[DEMO_NUMBER] = demoChat(language);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(all));
  return file;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--")) ?? DEMO_FILE;
  console.log(`Demo person +${DEMO_NUMBER} (DEMO DATA) written to ${seed(file, args.includes("--hu") ? "Hungarian" : "English")}`);
}

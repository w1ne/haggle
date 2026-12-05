// Rich WhatsApp messages: reply buttons and lists, and what happens when the person taps one.
//
// Limits are Meta's (Cloud API docs, read 2026-12-05) and enforced here, not left to the model:
//   reply buttons: at most 3, title 20 chars, id 256, body 1024, footer 60
//   list: at most 10 rows over all sections, row title 24, row description 72, row id 200,
//         section title 24, menu button 20, header 60 (text only), body 4096, footer 60
// Where interactive messages are not available (Twilio), the same message goes out as numbered text
// and a reply of "2" counts as tapping the second choice.
//
// Button ids:
//   a:<nonce>:<choice>  an approval. Bound to one exact draft or offer, single use, expires after 24 h.
//                       Runs in code, even while the agent is busy. Nothing reaches the other side without it.
//   d:<deal>            show one deal (code)
//   n:<deal> r:<deal>   negotiate / remind me: handed to the agent as "[Tapped ...]"
//   x                   not now (code)

import { randomBytes } from "node:crypto";
import type { Deal, Send } from "./whatsapp.ts";

export type Lang = "Hungarian" | "English";
export type Button = { id: string; title: string };
export type Row = { id: string; title: string; description?: string };
export type Rich =
  | { kind: "buttons"; header?: string; image?: { id?: string; link?: string }; body: string; footer?: string; buttons: Button[] }
  | { kind: "list"; header?: string; body: string; footer?: string; button: string; sections: { title?: string; rows: Row[] }[] };

// What a pending approval is bound to.
type Pending =
  | { kind: "draft"; deal?: number; text: string; version: number; at: number }
  | { kind: "offer"; deal?: number; offers: { label: string; detail?: string; amount?: number }[]; at: number };
export type RichState = {
  pending?: Record<string, Pending>;
  menu?: { ids: string[]; at: number }; // the choices last shown, for a numbered reply
  editing?: { deal?: number; text: string; version: number }; // they tapped Edit: their next message is the change
  versions?: Record<string, number>; // draft version per deal
};

const DAY = 24 * 3600_000;
export const LIMITS = { buttons: 3, buttonTitle: 20, buttonId: 256, buttonBody: 1024, footer: 60, header: 60, rows: 10, rowTitle: 24, rowDescription: 72, rowId: 200, sectionTitle: 24, listButton: 20, listBody: 4096 };

// Cut to n characters (code points, as Meta counts them), with an ellipsis when cut.
export const cut = (s: string, n: number) => {
  const a = Array.from(String(s ?? "").trim());
  return a.length <= n ? a.join("") : a.slice(0, n - 1).join("").trimEnd() + "…";
};

// The person's language: their choice on the settings page, else Hungarian for +36 numbers.
export const langOf = (from: string, chosen?: string): Lang =>
  chosen === "Hungarian" || chosen === "English" ? chosen : from.replace(/\D/g, "").startsWith("36") ? "Hungarian" : "English";

const T = {
  English: {
    dealsBody: "Your deals. Pick one to see it and decide what to do.",
    dealsEmpty: "You have no deals with me yet. Tell me what you pay for regularly: phone, internet, rent, software, insurance.",
    dealsButton: "My deals",
    dealsHeader: "Your deals",
    which: "Which one should I negotiate first?",
    negotiate: "Negotiate",
    remind: "Remind me",
    notNow: "Not now",
    ok: "OK. I'll leave it for now.",
    approve: "Approve",
    edit: "Edit",
    cancel: "Cancel",
    draftHeader: "Draft for your approval",
    draftFooter: "Nothing is sent until you tap Approve.",
    approved: "Approved. Here is the exact message: forward it, or copy and send it yourself.",
    editAsk: "What should I change? Write it in your own words.",
    cancelled: "Cancelled. Nothing was sent.",
    expired: "That button has expired or was already used. Write “my deals” to start again.",
    offerHeader: "Pick one",
    offerFooter: "Your tap is only your choice. Nothing is accepted for you.",
    decline: "Decline both",
    chose: (l: string) => `Noted: you picked *${l}*. Nothing is accepted yet: I'll write it up for you to approve.`,
    declined: "Noted: you declined both. Nothing was sent to them.",
    replyNumber: "Reply with a number.",
    demo: "DEMO DATA",
    perMonth: "a month",
    perYear: "a year",
    renews: "renews",
    notice: (n: number) => `${n} days' notice`,
    status: "Status",
    goal: { negotiate: "Goal: a lower price", renew_if: "Goal: renew only at a good price", renew: "Goal: renew", cancel: "Goal: cancel", remind: "Goal: a reminder in time" } as Record<string, string>,
    maxPrice: "Most you want to pay",
    saves: (s: string) => `saves ${s}`,
    costsMore: (s: string) => `costs ${s} more`,
  },
  Hungarian: {
    dealsBody: "A szerződéseid. Válassz egyet, és megmutatom, mit tehetünk vele.",
    dealsEmpty: "Még nincs nálam szerződésed. Írd meg, mire fizetsz rendszeresen: telefon, internet, albérlet, szoftver, biztosítás.",
    dealsButton: "Szerződéseim",
    dealsHeader: "A szerződéseid",
    which: "Melyikről tárgyaljak először?",
    negotiate: "Tárgyald le",
    remind: "Emlékeztess",
    notNow: "Most nem",
    ok: "Rendben, most hagyom.",
    approve: "Jóváhagyom",
    edit: "Módosítás",
    cancel: "Mégse",
    draftHeader: "Jóváhagyásra vár",
    draftFooter: "Semmi nem megy el, amíg nem nyomsz a Jóváhagyomra.",
    approved: "Jóváhagyva. Ez a pontos üzenet: továbbíthatod, vagy másold ki és küldd el te magad.",
    editAsk: "Mit változtassak? Írd le a saját szavaiddal.",
    cancelled: "Megszakítva. Semmi nem ment el.",
    expired: "Ez a gomb lejárt vagy már használtad. Írd be: „szerződéseim”, és kezdjük újra.",
    offerHeader: "Válassz",
    offerFooter: "A gomb csak a választásod. Semmit nem fogadok el helyetted.",
    decline: "Egyik sem",
    chose: (l: string) => `Rendben: a(z) *${l}* lehetőséget választottad. Még semmi nincs elfogadva: megírom, és jóváhagyásra elküldöm.`,
    declined: "Rendben: egyiket sem kéred. Nekik semmi nem ment el.",
    replyNumber: "Válaszolj egy számmal.",
    demo: "DEMÓ ADAT",
    perMonth: "havonta",
    perYear: "évente",
    renews: "megújul",
    notice: (n: number) => `${n} nap felmondási idő`,
    status: "Állapot",
    goal: { negotiate: "Cél: alacsonyabb ár", renew_if: "Cél: csak jó áron hosszabbítani", renew: "Cél: hosszabbítás", cancel: "Cél: lemondás", remind: "Cél: időben szólni" } as Record<string, string>,
    maxPrice: "Legfeljebb ennyit fizetnél",
    saves: (s: string) => `${s} megtakarítás`,
    costsMore: (s: string) => `${s}-tal drágább`,
  },
};
export const text = (l: Lang) => T[l];

// --- Money: formatting and arithmetic in code. The model never adds up. ---
export function price(n: number, currency = "HUF", l: Lang = "English") {
  // Forint the Hungarian way in both languages: "9 990 Ft".
  if (currency === "HUF") return `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} Ft`;
  try {
    return new Intl.NumberFormat(l === "Hungarian" ? "hu-HU" : "en-US", { style: "currency", currency, maximumFractionDigits: currency === "HUF" ? 0 : 2, minimumFractionDigits: 0 }).format(n);
  } catch {
    return `${Math.round(n).toLocaleString("en")} ${currency}`;
  }
}
// What a deal costs, in words: "9 990 Ft a month".
export function dealCost(d: Deal, l: Lang) {
  if (d.amount == null) return d.cost ?? "";
  const t = T[l];
  return `${price(d.amount, d.currency, l)}${d.period === "year" ? ` ${t.perYear}` : d.period === "month" ? ` ${t.perMonth}` : ""}`;
}
// A year of the difference between what they pay and a new price. Positive: they save.
export function yearlySaving(d: Deal, newAmount = d.newAmount) {
  if (d.amount == null || newAmount == null) return null;
  return (d.amount - newAmount) * (d.period === "year" ? 1 : 12);
}

// --- Building messages ---

// The same rules for every message: Meta's limits, unique button titles, at most 10 rows.
export function clamp(m: Rich): Rich {
  if (m.kind === "buttons") {
    const seen = new Set<string>();
    const buttons = m.buttons.slice(0, LIMITS.buttons).map((b) => {
      let title = cut(b.title, LIMITS.buttonTitle);
      for (let i = 2; seen.has(title); i++) title = cut(b.title, LIMITS.buttonTitle - 2) + ` ${i}`;
      seen.add(title);
      return { id: cut(b.id, LIMITS.buttonId), title };
    });
    return { ...m, header: m.header && cut(m.header, LIMITS.header), body: cut(m.body, LIMITS.buttonBody), footer: m.footer && cut(m.footer, LIMITS.footer), buttons };
  }
  let left = LIMITS.rows;
  const sections = m.sections
    .map((s) => {
      const rows = s.rows.slice(0, Math.max(0, left));
      left -= rows.length;
      return {
        ...(s.title ? { title: cut(s.title, LIMITS.sectionTitle) } : {}),
        rows: rows.map((r) => ({ id: cut(r.id, LIMITS.rowId), title: cut(r.title, LIMITS.rowTitle), ...(r.description ? { description: cut(r.description, LIMITS.rowDescription) } : {}) })),
      };
    })
    .filter((s) => s.rows.length);
  return { ...m, header: m.header && cut(m.header, LIMITS.header), body: cut(m.body, LIMITS.listBody), footer: m.footer && cut(m.footer, LIMITS.footer), button: cut(m.button, LIMITS.listButton), sections };
}

// Meta's "interactive" object for a message.
export function toMeta(m: Rich) {
  const c = clamp(m);
  const footer = c.footer ? { footer: { text: c.footer } } : {};
  if (c.kind === "buttons") {
    const header = c.image ? { header: { type: "image", image: c.image } } : c.header ? { header: { type: "text", text: c.header } } : {};
    return { type: "button", ...header, body: { text: c.body }, ...footer, action: { buttons: c.buttons.map((b) => ({ type: "reply", reply: b })) } };
  }
  return { type: "list", ...(c.header ? { header: { type: "text", text: c.header } } : {}), body: { text: c.body }, ...footer, action: { button: c.button, sections: c.sections } };
}

// The ids of a message's choices, in the order shown.
export const choices = (m: Rich) => (m.kind === "buttons" ? m.buttons.map((b) => b.id) : m.sections.flatMap((s) => s.rows.map((r) => r.id)));

// Numbered text, for channels without buttons.
export function toText(m: Rich, l: Lang) {
  const c = clamp(m);
  const items = c.kind === "buttons" ? c.buttons.map((b) => b.title) : c.sections.flatMap((s) => s.rows.map((r) => (r.description ? `${r.title} · ${r.description}` : r.title)));
  return [c.header && `*${c.header}*`, c.body, items.map((t, i) => `${i + 1}. ${t}`).join("\n"), c.footer, T[l].replyNumber].filter(Boolean).join("\n\n");
}

// Sends a rich message: interactive where the channel can, numbered text where not, or if Meta refuses it.
// Remembers the choices so a typed number works either way.
export async function sendRich(to: string, m: Rich, send: Send, state: RichState, l: Lang) {
  state.menu = { ids: choices(clamp(m)), at: Date.now() };
  if (send.rich) {
    try {
      return await send.rich(to, toMeta(m));
    } catch (e) {
      console.error("rich send, falling back to text:", e instanceof Error ? e.message : e);
    }
  }
  return send(to, toText(m, l));
}

// A typed "2" right after a menu: the second choice.
export function numbered(state: RichState | undefined, body: string) {
  const n = /^\s*(\d{1,2})\s*\.?\s*$/.exec(body)?.[1];
  if (!n || !state?.menu || Date.now() - state.menu.at > DAY) return undefined;
  return state.menu.ids[Number(n) - 1];
}

// --- Messages ---

const demoMark = (d: Deal, l: Lang) => (d.demo ? `${T[l].demo} · ` : "");

export function dealsList(deals: Deal[], l: Lang, question?: string): Rich | string {
  const t = T[l];
  if (!deals.length) return t.dealsEmpty;
  const shown = deals.slice(-LIMITS.rows);
  return {
    kind: "list",
    header: deals.some((d) => d.demo) ? `${t.dealsHeader} (${t.demo})` : t.dealsHeader,
    body: question || t.dealsBody,
    button: t.dealsButton,
    sections: [
      {
        rows: shown.map((d) => ({
          id: `d:${d.id}`,
          title: d.other ? `${d.other} ${d.what}` : d.what,
          description: demoMark(d, l) + [dealCost(d, l), d.status].filter(Boolean).join(" · "),
        })),
      },
    ],
  };
}

export function dealCard(d: Deal, l: Lang): Rich {
  const t = T[l];
  const lines = [
    d.other ? `*${d.other}* · ${d.what}` : `*${d.what}*`,
    dealCost(d, l),
    [d.renews && `${t.renews}: ${d.renews}`, d.noticeDays != null && t.notice(d.noticeDays)].filter(Boolean).join(" · "),
    d.goal && t.goal[d.goal],
    d.maxPrice != null && `${t.maxPrice}: ${price(d.maxPrice, d.currency, l)}`,
    `${t.status}: ${d.status}`,
    d.next && `→ ${d.next}`,
  ];
  return {
    kind: "buttons",
    header: d.demo ? t.demo : undefined,
    body: lines.filter(Boolean).join("\n"),
    buttons: [
      { id: `n:${d.id}`, title: t.negotiate },
      { id: `r:${d.id}`, title: t.remind },
      { id: "x", title: t.notNow },
    ],
  };
}

const nonce = () => randomBytes(6).toString("base64url");
function prune(s: RichState) {
  for (const [k, p] of Object.entries(s.pending ?? {})) if (Date.now() - p.at > DAY) delete s.pending![k];
}

// A message for the other side, shown for approval. The buttons are bound to this exact text.
export function draftForApproval(s: RichState, l: Lang, a: { deal?: number; text: string }): Rich {
  prune(s);
  const t = T[l];
  const key = String(a.deal ?? "-");
  s.versions ??= {};
  const version = (s.versions[key] = (s.versions[key] ?? 0) + 1);
  // An older draft for the same deal can no longer be approved.
  for (const [k, p] of Object.entries(s.pending ?? {})) if (p.kind === "draft" && p.deal === a.deal) delete s.pending![k];
  const n = nonce();
  (s.pending ??= {})[n] = { kind: "draft", deal: a.deal, text: a.text, version, at: Date.now() };
  return {
    kind: "buttons",
    header: `${t.draftHeader}${version > 1 ? ` (v${version})` : ""}`,
    body: a.text,
    footer: t.draftFooter,
    buttons: [
      { id: `a:${n}:ok`, title: t.approve },
      { id: `a:${n}:edit`, title: t.edit },
      { id: `a:${n}:no`, title: t.cancel },
    ],
  };
}

// Two offers side by side, A, B or neither. Differences against what they pay now come from code.
export function offerChoice(s: RichState, l: Lang, a: { deal?: Deal; question: string; offers: { label: string; detail?: string; amount?: number }[] }): Rich {
  prune(s);
  const t = T[l];
  const offers = a.offers.slice(0, 2);
  const n = nonce();
  (s.pending ??= {})[n] = { kind: "offer", deal: a.deal?.id, offers, at: Date.now() };
  const lines = offers.map((o, i) => {
    const letter = "AB"[i];
    const cost = o.amount != null ? price(o.amount, a.deal?.currency, l) : "";
    const y = a.deal ? yearlySaving(a.deal, o.amount) : null;
    const diff = y == null || y === 0 ? "" : y > 0 ? t.saves(`${price(y, a.deal!.currency, l)}/${l === "Hungarian" ? "év" : "year"}`) : t.costsMore(`${price(-y, a.deal!.currency, l)}/${l === "Hungarian" ? "év" : "year"}`);
    return `*${letter}. ${o.label}*${cost ? ` · ${cost}` : ""}${diff ? ` (${diff})` : ""}${o.detail ? `\n${o.detail}` : ""}`;
  });
  return {
    kind: "buttons",
    header: a.deal?.demo ? `${t.offerHeader} · ${t.demo}` : t.offerHeader,
    body: [a.question, ...lines].join("\n\n"),
    footer: t.offerFooter,
    buttons: [...offers.map((o, i) => ({ id: `a:${n}:${"AB"[i]}`, title: `${"AB"[i]}: ${o.label}` })), { id: `a:${n}:no`, title: t.decline }],
  };
}

// --- Taps ---

export type TapCtx = {
  from: string;
  lang: Lang;
  state: RichState;
  deals: Deal[];
  send: Send;
  setDeal(id: number, patch: Partial<Deal>): void;
  agent(note: string): Promise<unknown>; // wake the agent with a note, if it is free
};

// A tap that code answers by itself. Returns the note for the agent when the agent should take over,
// true when it is fully handled, false when it is not ours.
export async function tap(id: string, c: TapCtx): Promise<boolean | string> {
  const t = T[c.lang];
  const deal = (n: string) => c.deals.find((d) => d.id === Number(n));
  const [kind, a, b] = id.split(":");
  if (kind === "x") return void (await c.send(c.from, t.ok)), true;
  if (kind === "d") {
    const d = deal(a);
    if (!d) return void (await c.send(c.from, t.expired)), true;
    await sendRich(c.from, dealCard(d, c.lang), c.send, c.state, c.lang);
    return true;
  }
  if (kind === "n" || kind === "r") {
    const d = deal(a);
    if (!d) return void (await c.send(c.from, t.expired)), true;
    return kind === "n"
      ? `[Tapped “${t.negotiate}” on deal #${d.id} (${d.what}${d.other ? `, ${d.other}` : ""}). Say in two lines how you would negotiate it, then write the first message to ${d.other ?? "the other side"} and show it with approve_draft. Do not send anything else.]`
      : `[Tapped “${t.remind}” on deal #${d.id} (${d.what}). Plan a reminder with follow_up before it renews or before the notice period starts, add it to their calendar if Google is connected, and tell them when.]`;
  }
  if (kind !== "a") return false;
  const p = c.state.pending?.[a];
  if (!p || Date.now() - p.at > DAY) return void (await c.send(c.from, t.expired)), true;
  delete c.state.pending![a]; // single use
  if (p.kind === "draft") {
    if (b === "ok") {
      await c.send(c.from, t.approved);
      await c.send(c.from, p.text); // exactly the approved text, on its own, ready to forward
      if (p.deal) c.setDeal(p.deal, { status: c.lang === "Hungarian" ? "üzenet jóváhagyva, te küldöd el" : "message approved, you send it" });
      await c.agent(`[They approved draft v${p.version}${p.deal ? ` for deal #${p.deal}` : ""} and it is in their chat to forward. Plan a follow_up to check for an answer. Do not repeat the message.]`);
      return true;
    }
    if (b === "edit") {
      c.state.editing = { deal: p.deal, text: p.text, version: p.version };
      await c.send(c.from, t.editAsk);
      return true;
    }
    await c.send(c.from, t.cancelled);
    return true;
  }
  // An offer choice
  if (b === "no") {
    await c.send(c.from, t.declined);
    if (p.deal) c.setDeal(p.deal, { status: c.lang === "Hungarian" ? "ajánlatok elutasítva" : "declined both offers" });
    await c.agent(`[They declined both offers${p.deal ? ` for deal #${p.deal}` : ""}. Ask briefly what they want instead.]`);
    return true;
  }
  const o = p.offers["AB".indexOf(b)];
  if (!o) return void (await c.send(c.from, t.expired)), true;
  await c.send(c.from, t.chose(o.label));
  if (p.deal) c.setDeal(p.deal, { status: c.lang === "Hungarian" ? `választott: ${o.label}` : `chose: ${o.label}`, ...(o.amount != null ? { newAmount: o.amount } : {}) });
  await c.agent(`[They picked offer ${b} (${o.label}${o.amount != null ? `, ${o.amount}` : ""})${p.deal ? ` for deal #${p.deal}` : ""}. Write the message accepting it and show it with approve_draft. Nothing is accepted until they approve.]`);
  return true;
}

// --- Agent tools ---

export const RICH_TOOLS = [
  {
    name: "show_deals",
    description: "Show the person their deals as a list they can tap. Use it when they ask about their deals, or to ask which one to work on next (pass the question).",
    input_schema: { type: "object", properties: { question: { type: "string", description: "Optional question above the list, e.g. 'Which one should I negotiate first?'" } } },
  },
  {
    name: "approve_draft",
    description:
      "Show a message for the other side with Approve / Edit / Cancel buttons. Use it for every message meant for the other side: it only reaches them after the person taps Approve. Write the full text, in the language the other side uses.",
    input_schema: {
      type: "object",
      properties: { deal_id: { type: "number" }, text: { type: "string", description: "The whole message, ready to send." } },
      required: ["text"],
    },
  },
  {
    name: "offer_choice",
    description:
      "Put two offers side by side with buttons A, B and Decline, when the other side offered options or you found two alternatives. Give amounts only from the other side's message or a tool result; the differences are worked out in code.",
    input_schema: {
      type: "object",
      properties: {
        deal_id: { type: "number" },
        question: { type: "string" },
        offers: {
          type: "array",
          maxItems: 2,
          items: {
            type: "object",
            properties: { label: { type: "string", description: "Up to 15 characters" }, detail: { type: "string" }, amount: { type: "number", description: "Price per period, same currency and period as the deal" } },
            required: ["label"],
          },
        },
      },
      required: ["question", "offers"],
    },
  },
];

// Runs one of the tools above. undefined: not one of ours.
export async function richAct(name: string, a: any, c: { from: string; lang: Lang; state: RichState; deals: Deal[]; send: Send }) {
  if (name === "show_deals") {
    const m = dealsList(c.deals, c.lang, a.question ? String(a.question) : undefined);
    if (typeof m === "string") await c.send(c.from, m);
    else await sendRich(c.from, m, c.send, c.state, c.lang);
    return "The list is in their chat. Wait for their tap; do not repeat it.";
  }
  if (name === "approve_draft") {
    if (!String(a.text ?? "").trim()) return "FAILED: the text is empty.";
    const deal = a.deal_id != null ? Number(a.deal_id) : undefined;
    await sendRich(c.from, draftForApproval(c.state, c.lang, { deal, text: String(a.text).trim() }), c.send, c.state, c.lang);
    return "Shown with Approve / Edit / Cancel. Nothing is sent until they tap Approve. Do not repeat the text.";
  }
  if (name === "offer_choice") {
    const offers = (Array.isArray(a.offers) ? a.offers : []).map((o: any) => ({ label: String(o.label ?? ""), detail: o.detail ? String(o.detail) : undefined, amount: Number.isFinite(Number(o.amount)) && o.amount != null ? Number(o.amount) : undefined })).filter((o: any) => o.label);
    if (!offers.length) return "FAILED: give at least one offer.";
    const deal = c.deals.find((d) => d.id === Number(a.deal_id));
    await sendRich(c.from, offerChoice(c.state, c.lang, { deal, question: String(a.question ?? ""), offers }), c.send, c.state, c.lang);
    return "Shown with buttons. Wait for their tap. Their tap is a choice, not an acceptance.";
  }
  return undefined;
}

export const RICH_PROMPT = `Buttons and lists: show_deals shows their deals as a tappable list (also to ask which one to work on). Every message meant for the other side goes through approve_draft: they approve it with a tap, never by typing yes, and nothing reaches the other side before that. When there are two options, use offer_choice. A note like [Tapped …] means they tapped a button; act on it.`;

// Typed commands that show the deals list.
export const DEALS_COMMAND = /^(my deals|deals|my contracts|szerződéseim|szerződések|előfizetéseim)[.!]?$/i;

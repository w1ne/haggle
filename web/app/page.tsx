"use client";

import { useState, type ReactNode } from "react";
import Talk from "./talk";
import { AccountLinks } from "./account-bar";
import {
  CONTRACTS,
  DEMO,
  OPTIONS,
  bestWon,
  ft,
  owedTotal,
  waHref,
  yearlySaving,
  yearlyToSave,
  type ContractState,
} from "@/lib/landing";

// The pitch page. The product itself lives in WhatsApp; every call to action opens it.

function Logo({ size = 34, inverted = false }: { size?: number; inverted?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true">
      <circle cx="17" cy="17" r="17" fill={inverted ? "#FAF5EC" : "#1F3D36"} />
      <rect x="9" y="12" width="16" height="3.5" rx="1.75" fill={inverted ? "#1F3D36" : "#FAF5EC"} />
      <rect x="9" y="18.5" width="16" height="3.5" rx="1.75" fill="#E9B44C" />
    </svg>
  );
}

const pill =
  "inline-flex min-h-11 items-center justify-center rounded-full bg-clay px-6 py-3 font-semibold text-cream no-underline transition hover:bg-rust";
const h2 = "m-0 font-serif text-[34px] font-medium leading-[1.1] sm:text-[44px]";

/* ---------- Hero ---------- */

const QUICK = ["My phone bill", "My home internet", "A subscription I forgot", "A freelance contract"];

function Hero() {
  const [q, setQ] = useState("");
  return (
    <section className="mx-auto max-w-[1120px] px-6 pb-14 pt-16 text-center sm:pt-[88px]">
      <h1 className="m-0 font-serif text-[52px] font-medium leading-[1.02] tracking-[-1.5px] sm:text-[84px]">
        Every contract you signed, <span className="italic text-clay">handled</span>.
      </h1>
      <p className="mx-auto mt-6 max-w-[720px] text-lg text-muted sm:text-[21px]">
        Phone, internet, subscriptions, the gym, your freelance clients. Forward them to Pariti on WhatsApp. It
        watches every renewal, calls for a better price, flags the bad clauses and chases what you are owed. You
        just text yes.
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          window.open(waHref(q), "_blank", "noopener");
        }}
        className="mx-auto mt-10 flex max-w-[760px] flex-wrap items-center gap-2.5 rounded-[28px] border-[1.5px] border-line bg-paper py-2.5 pl-7 pr-2.5 shadow-[0_10px_30px_rgba(31,61,54,0.08)] sm:rounded-full"
      >
        <label htmlFor="q" className="font-semibold">
          I want to fix
        </label>
        <input
          id="q"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="my phone bill, a client contract..."
          className="min-h-11 min-w-0 flex-[1_1_200px] border-0 bg-transparent text-lg text-ink outline-none placeholder:text-faint"
        />
        <button type="submit" className={`${pill} text-[19px]`}>
          Handle it
        </button>
      </form>

      <div className="mt-5 flex flex-wrap justify-center gap-2.5">
        {QUICK.map((label) => (
          <button
            key={label}
            type="button"
            onClick={() => setQ(label.toLowerCase())}
            className="min-h-11 cursor-pointer rounded-full border-[1.5px] border-line bg-paper px-[18px] py-2.5 text-base text-ink transition hover:border-ink"
          >
            {label}
          </button>
        ))}
      </div>
      <p className="mt-7 text-[15px] text-muted">
        No app, no forms. Your chat continues on WhatsApp.
      </p>
      <Contracts />
    </section>
  );
}

/* ---------- "Your 6 contracts": what Pariti keeps an eye on for one person ---------- */

const STATE_STYLE: Record<ContractState, { dot: string; chip: string }> = {
  act: { dot: "bg-clay", chip: "bg-clay text-cream" },
  soon: { dot: "bg-gold", chip: "bg-sand text-ink" },
  ok: { dot: "bg-[#5E9E7E]", chip: "bg-bubble text-ink" },
};

function Contracts() {
  const needs = CONTRACTS.filter((c) => c.state === "act").length;
  return (
    <div className="mx-auto mt-14 max-w-[960px] overflow-hidden rounded-[28px] border-[1.5px] border-line bg-paper text-left shadow-[0_20px_50px_rgba(31,61,54,0.10)]">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b-[1.5px] border-line px-6 py-5 sm:px-8">
        <div>
          <div className="text-sm text-muted">Your contracts (illustrative)</div>
          <div className="font-serif text-[40px] font-medium leading-none sm:text-[48px]">
            {CONTRACTS.length} contracts. <span className="italic text-clay">{needs} need you.</span>
          </div>
        </div>
        <div className="flex items-center gap-2 text-sm text-muted">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#5E9E7E] opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#5E9E7E]" />
          </span>
          Pariti is watching all of them
        </div>
      </div>
      <ul className="m-0 grid list-none gap-px bg-line p-0 sm:grid-cols-2">
        {CONTRACTS.map((c) => (
          <li key={c.name} className="flex items-start gap-3.5 bg-paper px-6 py-4 sm:px-8">
            <span className={`mt-2 h-2.5 w-2.5 flex-none rounded-full ${STATE_STYLE[c.state].dot}`} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 font-semibold">{c.name}</span>
                <span className="flex-none text-[15px] tabular-nums">{c.cost}</span>
              </div>
              <div className="text-sm text-muted">
                {c.kind} · {c.note}
              </div>
              <span className={`mt-2 inline-block rounded-full px-2.5 py-[3px] text-[13px] font-semibold ${STATE_STYLE[c.state].chip}`}>
                {c.doing}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-baseline justify-between gap-3 bg-ink px-6 py-5 text-cream sm:px-8">
        <span className="text-mist">Found so far</span>
        <span className="font-serif text-[26px] font-medium sm:text-[30px]">
          <span className="text-gold">{ft(yearlyToSave)}</span> a year to save,{" "}
          <span className="text-gold">{ft(owedTotal)}</span> you are owed
        </span>
      </div>
    </div>
  );
}

/* ---------- One chat, three tabs ---------- */

const [optStay] = OPTIONS;
const CONVO: [("me" | "bot"), string][][] = [
  [
    ["me", "Photo of my mobile bill"],
    ["bot", `Got it. You pay ${ft(DEMO.before)} a month to ${DEMO.provider}. Your loyalty period has ended, so you can leave any time.`],
    ["bot", `${DEMO.pooled} people on ${DEMO.provider} are in the same spot this month. Pooled together, we have more leverage. Want me to ask for a better price?`],
  ],
  [
    ["me", "Yes, go ahead."],
    ["bot", "I will call your provider and its rivals. I tell each one that I am an AI acting for you and that a written record is made. I promise nothing."],
    ["bot", `${DEMO.provider} moved to ${ft(optStay.price)} a month for the same 20 GB. ${DEMO.rivals.join(" and ")} made offers too. Here are your options.`],
  ],
  [
    ["me", "I take the first one."],
    ["bot", `Done. ${DEMO.provider} confirmed in writing. You have the call records and your receipt below.`],
  ],
];

function OneChat() {
  const [tab, setTab] = useState(0);
  return (
    <section className="mx-auto flex max-w-[1120px] flex-wrap items-center gap-14 px-6 pb-[72px] pt-10">
      <div className="min-w-0 flex-[1_1_380px]">
        <h2 className={h2}>One chat. Everything handled.</h2>
        <p className="mb-6 mt-4 text-muted">
          Send a bill, a contract or a forwarded email, say yes once, and pick from what Pariti brings back. No
          forms, no hold music, no haggling.
        </p>
        <div className="flex flex-wrap gap-2.5">
          {["Read my bill", "Negotiate for me", "Pick my offer"].map((label, i) => (
            <button
              key={label}
              type="button"
              onClick={() => setTab(i)}
              className={`min-h-11 cursor-pointer rounded-full border-[1.5px] border-ink px-[18px] py-2.5 text-base transition ${
                i === tab ? "bg-ink text-cream" : "bg-transparent text-ink hover:bg-ink/5"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="w-[380px] max-w-full flex-[0_1_380px] overflow-hidden rounded-[28px] border-[1.5px] border-line bg-wheat">
        <div className="flex items-center gap-2.5 bg-ink px-5 py-3.5 text-cream">
          <Logo size={26} inverted />
          <span className="font-semibold">Pariti</span>
          <span className="text-sm text-gold">on WhatsApp</span>
        </div>
        <div className="flex min-h-[360px] flex-col gap-2.5 p-5">
          {CONVO[tab].map(([who, text], i) => (
            <div
              key={`${tab}-${i}`}
              className={`max-w-[82%] rounded-[18px] px-4 py-3 text-base leading-[1.45] text-ink ${
                who === "me" ? "self-end bg-sand" : "self-start bg-paper"
              }`}
            >
              {text}
            </div>
          ))}
          {tab === 2 && <Receipt after={optStay.price} label="Your receipt (illustrative)" />}
        </div>
      </div>
    </section>
  );
}

function Receipt({ after, label }: { after: number; label: string }) {
  return (
    <div className="rounded-[18px] border-[1.5px] border-line bg-paper px-[18px] py-4">
      <div className="text-sm text-muted">{label}</div>
      <div className="mt-2 flex justify-between">
        <span>Before</span>
        <span>{ft(DEMO.before)} / month</span>
      </div>
      <div className="flex justify-between">
        <span>After</span>
        <span>{ft(after)} / month</span>
      </div>
      <div className="mt-2.5 font-serif text-[28px] font-medium leading-tight text-clay">
        You save {ft(yearlySaving(DEMO.before, after))} a year
      </div>
    </div>
  );
}

/* ---------- How it works: a WhatsApp chat you can step through ---------- */

type Msg =
  | { kind: "divider"; text: string }
  | { kind: "me"; text: string; file?: boolean }
  | { kind: "bot"; title?: string; body: string; cta?: string; act?: () => void };

const STAGES = [
  ["Send your contract", "A file, a photo or a forwarded email"],
  ["Say yes", "Answer a few questions and give the go-ahead"],
  ["We negotiate", "Calls to your provider and its rivals"],
  ["Compare offers", "A page with price, data and contract length"],
  ["You pick", "You choose, and nothing binds before that"],
];
const STAGE_OF_BEAT = [0, 1, 1, 2, 3, 4];
const FIRST_BEAT_OF_STAGE = [0, 1, 3, 4, 5];

function HowItWorks() {
  const [beat, setBeat] = useState(0);
  const [screen, setScreen] = useState<"chat" | "options">("chat");
  const [pick, setPick] = useState(0);
  const [picked, setPicked] = useState(false);

  const chosen = OPTIONS[pick];
  const bot: Msg[][] = [
    [{ kind: "bot", body: "Hi, I am Pariti. I lower your bills by negotiating with your provider and its rivals.\n\nSend me a photo or PDF of a bill or contract, or forward it by email, to start." }],
    [
      { kind: "bot", body: "Got it. I read your bill." },
      { kind: "bot", title: "Your contract summary", body: `- Plan: ${DEMO.plan}, ${DEMO.provider}\n- Price: ${ft(DEMO.before)} a month\n- Loyalty period: ended\n- You can leave: any time` },
      { kind: "bot", body: `To find you, ${DEMO.provider} asks for your customer number. What must stay the same: your number, your data, anything else?` },
    ],
    [
      { kind: "bot", body: `Thank you. ${DEMO.pooled} people on ${DEMO.provider} are out of loyalty in ${DEMO.month} too, so I will ask for all of you at once.` },
      { kind: "bot", title: "What I can try", body: `1. Ask ${DEMO.provider} for a better price, same service.\n2. Ask ${DEMO.rivals.join(" and ")} for a better plan.\n\nI do nothing before your yes. Shall I go ahead?` },
    ],
    [{ kind: "bot", body: "Thank you. I am calling now. On every call I say that I am an AI acting for you and that a written record is made. I promise nothing.\n\nI will message you when I have results." }],
    [
      { kind: "divider", text: "Two days later" },
      {
        kind: "bot",
        title: "Your options are ready",
        body: `The calls are done:\n${OPTIONS.map((o) => `- ${o.short}: ${ft(o.price)} a month`).join("\n")}\n\nEvery call is on record. Open the page to compare pros and cons.`,
        cta: "Open my options",
        act: () => setScreen("options"),
      },
    ],
    [
      { kind: "bot", body: `Good choice. I will go back to ${chosen.short} to close it. Nothing binds until you confirm.` },
      { kind: "bot", title: "Your receipt", body: `Before: ${ft(DEMO.before)} a month\nAfter: ${ft(chosen.price)} a month\nYou save ${ft(yearlySaving(DEMO.before, chosen.price))} a year` },
    ],
  ];
  const mine: (Msg | null)[] = [
    { kind: "me", file: true, text: `Mobile bill, ${DEMO.provider}.pdf` },
    { kind: "me", text: `${DEMO.customerNo}. Keep my number and data.` },
    { kind: "me", text: "Yes, go ahead." },
    null,
    { kind: "me", text: `I pick: ${chosen.name}` },
  ];
  const msgs: Msg[] = [];
  for (let i = 0; i <= beat; i++) {
    msgs.push(...bot[i]);
    if (i < beat && mine[i]) msgs.push(mine[i]!);
  }
  const drafts = [
    `Mobile bill, ${DEMO.provider}.pdf`,
    `${DEMO.customerNo}. Keep my number and data.`,
    "Yes, go ahead.",
    "",
    picked ? `I pick: ${chosen.name}` : "",
    "",
  ];
  const draft = drafts[beat];
  const cur = STAGE_OF_BEAT[beat];

  return (
    <section id="how" className="mx-auto flex max-w-[1120px] scroll-mt-6 flex-wrap items-start gap-14 px-6 pb-20 pt-6">
      <div className="min-w-0 flex-[1_1_400px]">
        <h2 className={h2}>How Pariti works</h2>
        <p className="mb-6 mt-3.5 text-muted">
          Here is one contract, a mobile bill, start to finish. Tap the arrow to send each message and follow a real
          WhatsApp chat, from the first photo to the new price.
        </p>
        <div className="flex flex-col gap-2.5">
          {STAGES.map(([title, sub], i) => {
            const on = i === cur;
            return (
              <button
                key={title}
                type="button"
                onClick={() => {
                  setBeat(FIRST_BEAT_OF_STAGE[i]);
                  setScreen("chat");
                  setPicked(i > 3);
                }}
                className={`flex min-h-11 cursor-pointer items-center gap-3.5 rounded-2xl border-[1.5px] px-4 py-3 text-left transition ${
                  on ? "border-ink bg-ink text-cream" : "border-line bg-paper text-ink hover:border-ink/40"
                }`}
              >
                <span
                  className={`flex h-[34px] w-[34px] flex-none items-center justify-center rounded-full font-semibold ${
                    i < cur ? "bg-gold text-ink" : on ? "bg-clay text-cream" : "bg-sand text-ink"
                  }`}
                >
                  {i + 1}
                </span>
                <span className="flex flex-col">
                  <span className="text-[17px] font-semibold">{title}</span>
                  <span className={`text-sm ${on ? "text-mist" : "text-muted"}`}>{sub}</span>
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => {
            setBeat(0);
            setScreen("chat");
            setPick(0);
            setPicked(false);
          }}
          className="mt-5 min-h-11 cursor-pointer rounded-full border-[1.5px] border-ink bg-transparent px-5 py-2.5 text-base font-semibold text-ink hover:bg-ink/5"
        >
          Start over
        </button>
      </div>

      <div className="mx-auto flex h-[720px] w-[390px] max-w-full flex-none flex-col overflow-hidden rounded-[48px] border-[10px] border-ink-deep bg-[#EFE7D6] sm:mx-0 sm:h-[800px]">
        <div className="flex flex-none items-center gap-3 bg-ink px-4 py-3.5 text-cream">
          <Logo size={38} inverted />
          <div className="flex flex-col">
            <span className="text-[17px] font-semibold">Pariti</span>
            <span className="text-[13px] text-gold">Business account</span>
          </div>
        </div>

        {screen === "chat" ? (
          <>
            <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
              <div className="flex flex-col gap-2 px-3 py-4">
                {msgs.map((m, i) => (
                  <Bubble key={i} m={m} />
                ))}
              </div>
            </div>
            <div className="flex flex-none flex-col gap-2 px-3 pb-3.5 pt-2">
              {beat === 3 && (
                <button
                  type="button"
                  onClick={() => setBeat(4)}
                  className="min-h-11 cursor-pointer rounded-xl border-[1.5px] border-dashed border-ink bg-transparent text-sm text-ink"
                >
                  Demo: skip ahead 2 days
                </button>
              )}
              <div className="flex items-center gap-2">
                <div
                  className={`min-w-0 flex-1 truncate rounded-full bg-paper px-[18px] py-3 text-[15px] ${
                    draft ? "text-ink" : "text-faint"
                  }`}
                >
                  {draft || "Type a message"}
                </div>
                <button
                  type="button"
                  aria-label="Send message"
                  onClick={() => draft && setBeat(beat + 1)}
                  className={`flex h-[46px] w-[46px] flex-none items-center justify-center rounded-full border-0 ${
                    draft ? "cursor-pointer bg-ink" : "bg-[#CFC6B3]"
                  } ${draft ? "animate-pulse" : ""}`}
                >
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#FAF5EC" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M10 16V4" />
                    <path d="M4.5 9.5L10 4l5.5 5.5" />
                  </svg>
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-none items-center gap-2.5 border-b border-line bg-paper px-3.5 py-2.5">
              <button
                type="button"
                aria-label="Back to WhatsApp"
                onClick={() => setScreen("chat")}
                className="h-11 w-11 cursor-pointer rounded-full border-0 bg-sand text-xl text-ink"
              >
                ←
              </button>
              <span className="text-[15px] text-muted">pariti.co/options (opens in the browser)</span>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto bg-cream px-3.5 pb-6 pt-[18px]">
              <div className="font-serif text-[30px] leading-[1.1]">Your options</div>
              <div className="text-[15px] text-muted">
                Same service, three ways to pay less. Picking one opens WhatsApp with your choice ready to send.
              </div>
              {OPTIONS.map((o, i) => (
                <div key={o.name} className="rounded-[18px] border-[1.5px] border-line bg-paper p-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[17px] font-semibold">{o.name}</span>
                    <span className="rounded-full bg-sand px-2.5 py-[3px] text-[13px] font-semibold">{o.tag}</span>
                  </div>
                  <div className="mt-1.5 font-serif text-[34px] leading-none text-clay">
                    {ft(o.price)}
                    <span className="font-sans text-[15px] text-muted"> a month</span>
                  </div>
                  <div className="mt-2.5 text-sm text-muted">Pros</div>
                  <div className="whitespace-pre-line text-[15px]">{o.pros}</div>
                  <div className="mt-2 text-sm text-muted">Cons</div>
                  <div className="whitespace-pre-line text-[15px]">{o.cons}</div>
                  <button
                    type="button"
                    onClick={() => {
                      setPick(i);
                      setPicked(true);
                      setScreen("chat");
                    }}
                    className="mt-3.5 min-h-[46px] w-full cursor-pointer rounded-full border-0 bg-ink text-[17px] font-semibold text-cream"
                  >
                    Pick this one
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function Bubble({ m }: { m: Msg }) {
  if (m.kind === "divider")
    return <div className="self-center rounded-full bg-line px-3 py-1 text-[13px] text-muted">{m.text}</div>;
  if (m.kind === "me")
    return (
      <div className="flex max-w-[82%] items-center gap-2.5 self-end rounded-[14px] bg-bubble px-3.5 py-2.5 text-base">
        {m.file && (
          <div className="flex h-[42px] w-9 flex-none items-center justify-center rounded-md bg-clay text-xs font-semibold text-cream">
            PDF
          </div>
        )}
        <span>{m.text}</span>
      </div>
    );
  return (
    <div className="max-w-[88%] self-start overflow-hidden rounded-[14px] border border-line bg-paper text-base">
      <div className="px-3.5 py-2.5">
        {m.title && <div className="mb-0.5 font-semibold">{m.title}</div>}
        <div className="whitespace-pre-line">{m.body}</div>
      </div>
      {m.cta && (
        <button
          type="button"
          onClick={m.act}
          className="flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 border-0 border-t border-line bg-paper text-base font-semibold text-link"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#0B5E78" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 2h5v5" />
            <path d="M14 2L7 9" />
            <path d="M12 9.5V13a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3.5" />
          </svg>
          {m.cta}
        </button>
      )}
    </div>
  );
}

/* ---------- The pool, trust, closing call to action ---------- */

function Pool() {
  return (
    <section className="mx-auto max-w-[1120px] px-6 pb-20">
      <div className="flex flex-wrap items-center gap-10 rounded-[28px] bg-sand p-8 sm:p-12">
        <div className="min-w-0 flex-[1_1_360px]">
          <h2 className={h2}>More of us, lower prices.</h2>
          <p className="mt-4 text-lg">
            Providers worry about customers who might leave together. Pariti pools everyone on the same provider who
            renews in the same month into one ask. Every outcome is recorded, so the next ask, and the next person,
            starts from a better price.
          </p>
        </div>
        <div className="min-w-0 flex-[1_1_320px] rounded-[22px] border-[1.5px] border-line bg-paper p-7">
          <div className="text-sm text-muted">This month (illustrative)</div>
          <div className="mt-2 font-serif text-[56px] leading-none text-clay">{DEMO.pooled} people</div>
          <div className="mt-2.5">
            on {DEMO.provider} are out of loyalty in {DEMO.month}. One pooled ask.
          </div>
          <div className="mt-4 text-sm text-muted">Best offer won so far: {ft(bestWon)} a month</div>
        </div>
      </div>
    </section>
  );
}

const TRUST: [string, ReactNode][] = [
  ["Nothing before your yes", "Pariti does nothing before your yes, and you choose the final option yourself."],
  [
    "Every call on record",
    "On each call Pariti says it is an AI, who it acts for, and that a written record is made. You get the transcript.",
  ],
  ["Honest pricing", "A flat monthly fee. If you switch, any commission is disclosed up front."],
];

function Trust() {
  return (
    <section id="trust" className="scroll-mt-6 bg-ink text-cream">
      <div className="mx-auto max-w-[1120px] px-6 py-20">
        <h2 className={`${h2} mb-9`}>You stay in charge.</h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-9">
          {TRUST.map(([title, body]) => (
            <div key={title}>
              <div className="text-xl font-semibold text-gold">{title}</div>
              <p className="mt-2 text-base text-mist">{body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="mx-auto max-w-[1120px] px-6 py-[88px] text-center">
      <h2 className="m-0 font-serif text-[40px] font-medium leading-[1.05] sm:text-[56px]">Ask Pariti before you sign or renew.</h2>
      <p className="mb-8 mt-4 text-muted">Send any bill or contract. Pariti tells you what it really costs and gets you a better deal.</p>
      <a href={waHref()} target="_blank" rel="noopener" className={`${pill} px-9 py-4 text-xl`}>
        Start on WhatsApp
      </a>
      <p className="mt-16 text-sm text-muted">
        Pariti · Bills, subscriptions and contracts ·{" "}
        <a href="/privacy" className="text-ink underline-offset-4 hover:text-rust hover:underline">
          Privacy
        </a>
      </p>
    </section>
  );
}

export default function Home() {
  return (
    <div className="flex-1 bg-cream text-[17px] leading-normal text-ink">
      <header className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-4 px-6 pt-6">
        <a href="/" className="flex items-center gap-2.5 text-ink no-underline">
          <Logo />
          <span className="font-serif text-[28px] font-medium">Pariti</span>
        </a>
        <nav className="flex flex-wrap items-center gap-7">
          <a href="#how" className="hidden font-medium text-ink no-underline hover:text-rust sm:inline">
            How it works
          </a>
          <a href="#trust" className="hidden font-medium text-ink no-underline hover:text-rust sm:inline">
            Why trust us
          </a>
          <a href={waHref()} target="_blank" rel="noopener" className={`${pill} text-[19px]`}>
            Message on WhatsApp
          </a>
          <AccountLinks light />
        </nav>
      </header>
      <main>
        <Hero />
        <OneChat />
        <HowItWorks />
        <Pool />
        <Trust />
        <Closing />
      </main>
      <Talk />
    </div>
  );
}

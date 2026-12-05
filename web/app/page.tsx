"use client";

import { useState } from "react";
import Talk from "./talk";
import { DEMO, OPTIONS, ft, waHref, yearlySaving } from "@/lib/landing";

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


/* ---------- Hero: one line, one button ---------- */

function Hero() {
  return (
    <section className="mx-auto max-w-[1120px] px-6 pb-20 pt-20 text-center sm:pb-28 sm:pt-[120px]">
      <h1 className="m-0 font-serif text-[52px] font-medium leading-[1.02] tracking-[-1.5px] sm:text-[84px]">
        We negotiate your bills <span className="italic text-clay">down</span>.
      </h1>
      <p className="mx-auto mt-6 max-w-[600px] text-lg text-muted sm:text-[21px]">
        Send your bill on WhatsApp. Pariti calls your provider and its rivals, and brings back a better price.
      </p>
      <a href={waHref()} target="_blank" rel="noopener" className={`${pill} mt-10 px-9 py-4 text-xl`}>
        Start on WhatsApp
      </a>
      <p className="mt-5 text-[15px] text-muted">Nothing happens before your yes.</p>
    </section>
  );
}

/* ---------- How it works: a WhatsApp chat you can step through ---------- */

type Msg =
  | { kind: "divider"; text: string }
  | { kind: "me"; text: string; file?: boolean }
  | { kind: "bot"; title?: string; body: string; cta?: string; act?: () => void };

const STAGES = [
  ["Send your bill", "A file, a photo or a forwarded email"],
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
          Tap the arrow to send each message and follow a real WhatsApp chat, from your bill to your new price.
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

export default function Home() {
  return (
    <div className="flex-1 bg-cream text-[17px] leading-normal text-ink">
      <header className="mx-auto flex max-w-[1120px] items-center justify-between gap-4 px-6 pt-6">
        <a href="/" className="flex items-center gap-2.5 text-ink no-underline">
          <Logo />
          <span className="font-serif text-[28px] font-medium">Pariti</span>
        </a>
        <a href={waHref()} target="_blank" rel="noopener" className={`${pill} text-[17px] max-sm:hidden`}>
          Message on WhatsApp
        </a>
      </header>
      <main>
        <Hero />
        <HowItWorks />
      </main>
      <footer className="mx-auto max-w-[1120px] px-6 pb-16 pt-4 text-center text-sm text-muted">
        Pariti ·{" "}
        <a href="/privacy" className="text-ink underline-offset-4 hover:text-rust hover:underline">
          Privacy
        </a>
      </footer>
      <Talk />
    </div>
  );
}

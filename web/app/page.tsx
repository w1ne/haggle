"use client";

import { useEffect, useRef, useState } from "react";
import Talk from "./talk";
import {
  money,
  termValue,
  won,
  type Audit,
  type Extraction,
  type Money,
  type ReplyReview,
  type StreamEvent,
} from "@/lib/schema";
import {
  exampleAudit,
  exampleExtraction,
  quoteAudit,
  quoteExtraction,
} from "@/lib/example";

type Lane = {
  id: string;
  name: string;
  isCurrent: boolean;
  email: string | null;
  phone: string | null;
  url: string | null;
  why: string;
  subject: string;
  body: string;
  status: "draft" | "sent" | "replied";
  reply: string;
  review: ReplyReview | null;
  busy: boolean;
  open: boolean;
};

type Feed = { kind: "step" | "search" | "note"; text: string };
type Saved = { extraction: Extraction; audit: Audit; lanes: Lane[] };

const KEY = "haggle:v2";
const EX = money(exampleExtraction, exampleAudit);
const exFmt = (n: number) =>
  new Intl.NumberFormat("en", {
    style: "currency",
    currency: "HUF",
    maximumFractionDigits: 0,
  }).format(n);

function buildLanes(x: Extraction, a: Audit): Lane[] {
  const base = {
    status: "draft" as const,
    reply: "",
    review: null,
    busy: false,
  };
  return [
    {
      id: "current",
      name: x.vendor.name,
      isCurrent: true,
      email: x.vendor.email,
      phone: x.vendor.phone,
      url: null,
      why:
        x.docType === "contract"
          ? "The other side of this contract"
          : "Your current quote",
      subject: a.counterOffer.subject,
      body: a.counterOffer.body,
      open: true,
      ...base,
    },
    ...a.competitors.map((c, i) => ({
      id: `c${i}`,
      name: c.name,
      isCurrent: false,
      email: c.email,
      phone: c.phone,
      url: c.url,
      why: c.why,
      subject: a.rfq.subject,
      body: a.rfq.body,
      open: false,
      ...base,
    })),
  ];
}

const VERDICT: Record<string, { label: string; cls: string }> = {
  fair: { label: "Fair", cls: "bg-emerald-400/10 text-emerald-300" },
  high: { label: "High", cls: "bg-amber-400/10 text-amber-300" },
  padding: { label: "Padding", cls: "bg-rose-400/10 text-rose-300" },
  unclear: { label: "No reference", cls: "bg-white/5 text-zinc-400" },
};

const STATUS = {
  draft: "Draft",
  sent: "Waiting for reply",
  replied: "Replied",
};

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number) {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > max && line) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

// The picture people post: one number, one line, one score.
async function cardImage(
  title: string,
  label: string,
  amount: string,
  headline: string,
  stat: [string, string],
): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = 1080;
  c.height = 1350;
  const g = c.getContext("2d")!;
  const font = getComputedStyle(document.body).fontFamily;
  g.fillStyle = "#09090b";
  g.fillRect(0, 0, c.width, c.height);
  const glow = g.createRadialGradient(900, 150, 0, 900, 150, 800);
  glow.addColorStop(0, "rgba(190,242,100,0.22)");
  glow.addColorStop(1, "rgba(190,242,100,0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#a1a1aa";
  g.font = `40px ${font}`;
  g.fillText(title, 90, 170);
  g.font = `600 34px ${font}`;
  g.fillText(label, 90, 330);
  g.fillStyle = "#bef264";
  g.font = `600 150px ${font}`;
  while (g.measureText(amount).width > 900)
    g.font = `600 ${parseInt(g.font.split(" ")[1]) - 8}px ${font}`;
  g.fillText(amount, 84, 490);
  g.fillStyle = "#fafafa";
  g.font = `56px ${font}`;
  wrap(g, headline, 900)
    .slice(0, 5)
    .forEach((l, i) => g.fillText(l, 90, 640 + i * 76));
  g.fillStyle = "#a1a1aa";
  g.font = `40px ${font}`;
  g.fillText(stat[0], 90, 1130);
  g.fillStyle = "#fafafa";
  g.font = `600 96px ${font}`;
  g.fillText(stat[1], 90, 1235);
  g.textAlign = "right";
  g.font = `600 56px ${font}`;
  g.fillText("haggle", 990, 1235);
  return new Promise((ok) => c.toBlob((b) => ok(b!), "image/png"));
}

export default function Home() {
  const [files, setFiles] = useState<File[]>([]);
  const [text, setText] = useState("");
  const [place, setPlace] = useState("");
  const [phase, setPhase] = useState<"idle" | "working" | "done">("idle");
  const [feed, setFeed] = useState<Feed[]>([]);
  const [error, setError] = useState("");
  const [extraction, setExtraction] = useState<Extraction | null>(null);
  const [audit, setAudit] = useState<Audit | null>(null);
  const [lanes, setLanes] = useState<Lane[]>([]);
  const [isExample, setIsExample] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [note, setNote] = useState("");
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const ex = new URLSearchParams(window.location.search).get("example");
    if (ex != null) return showExample(ex === "quote");
    try {
      const saved = JSON.parse(
        localStorage.getItem(KEY) ?? "null",
      ) as Saved | null;
      if (saved) {
        setExtraction(saved.extraction);
        setAudit(saved.audit);
        setLanes(saved.lanes.map((l) => ({ ...l, busy: false })));
        setPhase("done");
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (extraction && audit && !isExample)
      localStorage.setItem(KEY, JSON.stringify({ extraction, audit, lanes }));
  }, [extraction, audit, lanes, isExample]);

  const fmt = (n: number) => {
    try {
      return new Intl.NumberFormat("en", {
        style: "currency",
        currency: extraction?.currency ?? "EUR",
        maximumFractionDigits: 0,
      }).format(n);
    } catch {
      return `${Math.round(n).toLocaleString("en")} ${extraction?.currency ?? ""}`;
    }
  };

  function showExample(quote = false) {
    const [x, a] = quote
      ? [quoteExtraction, quoteAudit]
      : [exampleExtraction, exampleAudit];
    setIsExample(true);
    setExtraction(x);
    setAudit(a);
    setLanes(buildLanes(x, a));
    setError("");
    setPhase("done");
    window.scrollTo(0, 0);
  }

  async function run() {
    setPhase("working");
    setIsExample(false);
    setFeed([]);
    setError("");
    setExtraction(null);
    setAudit(null);
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    form.append("text", text);
    form.append("place", place);
    let x: Extraction | null = null;
    try {
      const res = await fetch("/api/audit", { method: "POST", body: form });
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split("\n");
        buf = parts.pop() ?? "";
        for (const p of parts) {
          if (!p) continue;
          const e = JSON.parse(p) as StreamEvent;
          if (e.t === "step")
            setFeed((f) => [...f, { kind: "step", text: e.label }]);
          if (e.t === "search")
            setFeed((f) => [...f, { kind: "search", text: e.query }]);
          if (e.t === "note")
            setFeed((f) => {
              const last = f[f.length - 1];
              return last?.kind === "note"
                ? [
                    ...f.slice(0, -1),
                    { kind: "note", text: last.text + e.text },
                  ]
                : [...f, { kind: "note", text: e.text }];
            });
          if (e.t === "extraction") {
            x = e.data;
            setExtraction(e.data);
          }
          if (e.t === "audit" && x) {
            setAudit(e.data);
            setLanes(buildLanes(x, e.data));
            setPhase("done");
            window.scrollTo(0, 0);
          }
          if (e.t === "error") {
            setError(e.message);
            setPhase("idle");
          }
        }
      }
    } catch {
      setError("Connection lost. Try again.");
      setPhase("idle");
    }
  }

  function reset() {
    localStorage.removeItem(KEY);
    setFiles([]);
    setText("");
    setExtraction(null);
    setAudit(null);
    setLanes([]);
    setFeed([]);
    setIsExample(false);
    setPhase("idle");
  }

  const patch = (id: string, p: Partial<Lane>) =>
    setLanes((ls) => ls.map((l) => (l.id === id ? { ...l, ...p } : l)));

  async function approve(l: Lane) {
    await navigator.clipboard
      .writeText(`${l.subject}\n\n${l.body}`)
      .catch(() => {});
    if (l.email && !isExample)
      window.location.href = `mailto:${l.email}?subject=${encodeURIComponent(l.subject)}&body=${encodeURIComponent(l.body)}`;
    patch(l.id, { status: "sent" });
  }

  const offers = lanes.filter((l) => l.review?.offerTotal != null);
  const best = offers.length
    ? offers.reduce((a, b) =>
        a.review!.offerTotal! <= b.review!.offerTotal! ? a : b,
      )
    : null;

  async function review(l: Lane) {
    patch(l.id, { busy: true });
    setError("");
    const others = offers
      .filter((o) => o.id !== l.id)
      .map((o) => o.review!.offerTotal!);
    try {
      const res = await fetch("/api/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          extraction,
          vendor: l.name,
          sent: l.body,
          reply: l.reply,
          bestOffer: others.length ? Math.min(...others) : null,
          isCurrentVendor: l.isCurrent,
          flags: l.isCurrent ? audit?.termFlags : [],
          previous: l.review?.terms ?? [],
        }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      const r = data as ReplyReview;
      patch(l.id, {
        busy: false,
        status: "replied",
        review: r,
        subject: r.nextMessage.subject,
        body: r.nextMessage.body,
        reply: "",
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the reply.");
      patch(l.id, { busy: false });
    }
  }

  const m = extraction && audit ? money(extraction, audit) : null;
  const isContract = extraction?.docType === "contract";
  // What the voice agent is told about the checked document. Amounts come from code.
  const talkContext =
    extraction && audit
      ? [
          `${extraction.title} from ${extraction.vendor.name}. ${extraction.summary}`,
          audit.headline,
          ...audit.termFlags.map((f, i) => {
            const v = termValue(f);
            return `${i + 1}. ${f.label}. Risk: ${f.risk} Ask: ${f.ask}${f.fallback ? ` Settle for: ${f.fallback}` : ""}${v ? ` Worth ${Math.round(v)} ${extraction.currency}${f.certain ? "" : " at risk"}.` : ""}`;
          }),
        ].join("\n")
      : "";
  const w = audit
    ? won(audit, lanes.find((l) => l.isCurrent)?.review ?? null)
    : { saved: 0, protected: 0, agreed: 0 };
  const heroAmount = m ? (m.stake > 0 || !isContract ? m.stake : m.atRisk) : 0;
  const heroLabel = !m
    ? ""
    : isContract
      ? m.stake > 0
        ? "This contract costs you about"
        : m.atRisk > 0
          ? "This contract puts at risk"
          : "We found nothing to change"
      : m.stake > 0
        ? "You are overpaying about"
        : "We found no overcharge";

  async function share() {
    if (!m || !extraction || !audit) return;
    const stat: [string, string] = isContract
      ? ["Clauses to change", String(audit.termFlags.length)]
      : ["Rip-off score", `${m.score}/100`];
    const label = isContract
      ? "SMALL PRINT IN MY CONTRACT"
      : m.stake > 0
        ? "I WAS ABOUT TO OVERPAY"
        : "NO OVERCHARGE FOUND";
    const blob = await cardImage(
      extraction.title,
      label,
      fmt(heroAmount),
      audit.headline,
      stat,
    );
    const file = new File([blob], "haggle.png", { type: "image/png" });
    const textLine = isContract
      ? `Haggle found ${audit.termFlags.length} clauses to change in my ${extraction.title.toLowerCase()} before I signed. Check yours: ${window.location.origin}`
      : `My ${extraction.title.toLowerCase()} scored ${m.score}/100 on the rip-off meter. Check yours: ${window.location.origin}`;
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text: textLine }).catch(() => {});
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "haggle.png";
    a.click();
    await navigator.clipboard.writeText(textLine).catch(() => {});
    setNote("Image saved, caption copied");
    setTimeout(() => setNote(""), 2500);
  }

  const addFiles = (list: FileList | null) =>
    list && setFiles((f) => [...f, ...Array.from(list)]);
  const ready = files.length > 0 || text.trim().length > 0;
  const field =
    "w-full rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm outline-none transition placeholder:text-zinc-600 focus:border-white/30";

  return (
    <div className="relative overflow-hidden">
      <div className="pointer-events-none absolute -top-64 left-1/2 h-[560px] w-[900px] -translate-x-1/2 rounded-full bg-lime-300/10 blur-3xl" />
      <main className="relative mx-auto w-full max-w-3xl px-5 pb-24 pt-8 sm:pt-10">
        <header className="mb-12 flex items-center justify-between sm:mb-16">
          <button
            onClick={reset}
            className="text-lg font-semibold tracking-tight"
          >
            haggle
          </button>
          {phase === "done" ? (
            <button
              onClick={reset}
              className="rounded-full border border-white/15 px-4 py-1.5 text-sm hover:border-white/40"
            >
              New document
            </button>
          ) : (
            <span className="text-sm text-zinc-500">Free audit</span>
          )}
        </header>

        {phase === "idle" && (
          <>
            <section>
              <h1 className="text-[3.4rem] font-semibold leading-[0.95] tracking-tighter sm:text-8xl">
                I want to
                <br />
                <span className="text-lime-300">negotiate.</span>
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-zinc-400">
                Drop a contract before you sign it, or a quote before you pay
                it. See what it really costs you in about a minute, then let the
                agent negotiate it down. Nothing is sent without your OK.
              </p>

              <div
                onClick={() => picker.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  addFiles(e.dataTransfer.files);
                }}
                className={`mt-10 cursor-pointer rounded-3xl border border-dashed p-10 text-center transition sm:p-14 ${
                  dragging
                    ? "border-lime-300 bg-lime-300/10"
                    : "border-white/20 bg-white/[0.02] hover:border-white/40"
                }`}
              >
                <input
                  ref={picker}
                  type="file"
                  multiple
                  accept="application/pdf,image/*,.txt"
                  className="hidden"
                  onChange={(e) => addFiles(e.target.files)}
                />
                {files.length === 0 ? (
                  <>
                    <p className="text-xl font-medium">
                      Drop your document here
                    </p>
                    <p className="mt-2 text-sm text-zinc-500">
                      PDF or a photo from your phone. Or click to choose.
                    </p>
                  </>
                ) : (
                  <ul className="space-y-2 text-left text-sm">
                    {files.map((f, i) => (
                      <li
                        key={i}
                        className="flex justify-between rounded-lg bg-white/5 px-3 py-2"
                      >
                        <span className="truncate">{f.name}</span>
                        <button
                          className="ml-4 text-zinc-500 hover:text-white"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFiles((fs) => fs.filter((_, j) => j !== i));
                          }}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_14rem]">
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Or paste the text"
                  className={field}
                />
                <input
                  value={place}
                  onChange={(e) => setPlace(e.target.value)}
                  placeholder="Your city"
                  className={field}
                />
              </div>

              <button
                disabled={!ready}
                onClick={run}
                className="mt-4 w-full rounded-2xl bg-lime-300 px-6 py-4 text-lg font-semibold text-black transition hover:bg-lime-200 disabled:cursor-not-allowed disabled:opacity-30"
              >
                Check my document
              </button>
              {error && <p className="mt-4 text-sm text-rose-400">{error}</p>}
            </section>

            <section className="mt-20">
              <ol className="grid gap-8 sm:grid-cols-3">
                {[
                  [
                    "1",
                    "You drop it",
                    "A lease, a job offer, a quote, a bill. A phone photo is fine.",
                  ],
                  [
                    "2",
                    "We price every clause",
                    "What each one costs you, added up in code, with a fairer wording.",
                  ],
                  [
                    "3",
                    "The agent negotiates",
                    "It writes each round and reads the replies. You approve every message.",
                  ],
                ].map(([n, t, d]) => (
                  <li key={n}>
                    <span className="text-sm text-lime-300">{n}</span>
                    <p className="mt-1 font-medium">{t}</p>
                    <p className="mt-1 text-sm leading-relaxed text-zinc-500">
                      {d}
                    </p>
                  </li>
                ))}
              </ol>
            </section>

            <section className="mt-16 rounded-3xl border border-white/10 bg-white/[0.02] p-6 sm:p-8">
              <div className="flex items-center justify-between">
                <p className="text-sm text-zinc-500">
                  Example · flat rental contract
                </p>
                <span className="rounded-full bg-white/5 px-2.5 py-0.5 text-xs text-zinc-400">
                  Made-up numbers
                </span>
              </div>
              <div className="mt-5 grid grid-cols-3 gap-4">
                {[
                  [
                    "Clauses to change",
                    String(exampleAudit.termFlags.length),
                    "text-zinc-300",
                  ],
                  ["At risk", exFmt(EX.atRisk), "text-white"],
                  ["Extra cost", exFmt(EX.stake), "text-lime-300"],
                ].map(([k, v, c]) => (
                  <div key={k}>
                    <p className="text-xs uppercase tracking-widest text-zinc-500">
                      {k}
                    </p>
                    <p
                      className={`mt-1 text-lg font-semibold tabular-nums sm:text-2xl ${c}`}
                    >
                      {v}
                    </p>
                  </div>
                ))}
              </div>
              <div className="mt-6 flex gap-5 text-sm">
                <button
                  onClick={() => showExample()}
                  className="text-lime-300 underline-offset-4 hover:underline"
                >
                  See the full example
                </button>
                <button
                  onClick={() => showExample(true)}
                  className="text-zinc-500 underline-offset-4 hover:underline"
                >
                  Or a quote example
                </button>
              </div>
            </section>
          </>
        )}

        {phase === "working" && (
          <section>
            <p className="text-sm text-lime-300">Working</p>
            <h1 className="mt-2 text-4xl font-semibold tracking-tight">
              {extraction ? extraction.title : "Reading your document"}
            </h1>
            {extraction && (
              <p className="mt-3 text-zinc-400">{extraction.summary}</p>
            )}
            <ol className="mt-10 space-y-4">
              {feed.map((f, i) => {
                const current =
                  i === feed.findLastIndex((x) => x.kind === "step");
                return f.kind === "step" ? (
                  <li
                    key={i}
                    className="flex items-center gap-3 text-lg font-medium"
                  >
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${current ? "animate-pulse bg-lime-300" : "bg-lime-300/30"}`}
                    />
                    <span className={current ? "" : "text-zinc-500"}>
                      {f.text}
                    </span>
                  </li>
                ) : f.kind === "search" ? (
                  <li key={i} className="ml-6">
                    <span className="inline-block rounded-full bg-white/5 px-3 py-1 text-sm text-zinc-300">
                      {f.text}
                    </span>
                  </li>
                ) : (
                  <li
                    key={i}
                    className="ml-6 line-clamp-3 whitespace-pre-wrap text-sm leading-relaxed text-zinc-500"
                  >
                    {f.text}
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {phase === "done" && extraction && audit && m && (
          <div className="space-y-16">
            <section className="relative overflow-hidden rounded-[2rem] border border-white/10 bg-zinc-900/70 p-7 sm:p-10">
              <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-lime-300/15 blur-3xl" />
              <div className="relative">
                <div className="flex items-center justify-between gap-4">
                  <p className="truncate text-sm text-zinc-400">
                    {extraction.title} · {extraction.vendor.name}
                  </p>
                  {isExample && (
                    <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs">
                      Example
                    </span>
                  )}
                </div>
                <p className="mt-8 text-xs font-semibold uppercase tracking-[0.2em] text-zinc-500">
                  {heroLabel}
                </p>
                <p className="mt-2 text-6xl font-semibold tracking-tighter text-lime-300 sm:text-8xl">
                  {fmt(heroAmount)}
                </p>
                <p className="mt-6 max-w-xl text-2xl leading-snug">
                  {audit.headline}
                </p>

                {isContract ? (
                  <dl className="mt-8 grid grid-cols-3 gap-4 text-sm">
                    <div>
                      <dt className="text-zinc-500">Clauses to change</dt>
                      <dd className="mt-0.5 text-xl font-semibold tabular-nums">
                        {audit.termFlags.length}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-zinc-500">
                        At risk if things go wrong
                      </dt>
                      <dd className="mt-0.5 text-xl font-semibold tabular-nums">
                        {fmt(m.atRisk)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-zinc-500">Term</dt>
                      <dd className="mt-0.5 text-xl font-semibold tabular-nums">
                        {extraction.termMonths
                          ? `${extraction.termMonths} months`
                          : "Open-ended"}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <div className="mt-8 flex items-center gap-6">
                    <svg
                      viewBox="0 0 36 36"
                      className="h-20 w-20 shrink-0 -rotate-90"
                    >
                      <circle
                        cx="18"
                        cy="18"
                        r="15.9"
                        fill="none"
                        stroke="rgba(255,255,255,0.08)"
                        strokeWidth="3"
                      />
                      <circle
                        cx="18"
                        cy="18"
                        r="15.9"
                        fill="none"
                        stroke="#bef264"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeDasharray={`${m.score} 100`}
                      />
                    </svg>
                    <dl className="grid flex-1 grid-cols-3 gap-4 text-sm">
                      <div>
                        <dt className="text-zinc-500">Rip-off score</dt>
                        <dd className="mt-0.5 text-xl font-semibold tabular-nums">
                          {m.score}/100
                        </dd>
                      </div>
                      <div>
                        <dt className="text-zinc-500">Quoted</dt>
                        <dd className="mt-0.5 text-xl font-semibold tabular-nums">
                          {fmt(m.total)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-zinc-500">Fair price</dt>
                        <dd className="mt-0.5 text-xl font-semibold tabular-nums">
                          {fmt(m.fairTotal)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}

                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <a
                    href="#deal"
                    className="rounded-full bg-lime-300 px-6 py-3 font-semibold text-black hover:bg-lime-200"
                  >
                    {isContract ? "Negotiate it" : "Get a better deal"}
                  </a>
                  <button
                    onClick={share}
                    className="rounded-full border border-white/15 px-6 py-3 hover:border-white/40"
                  >
                    Share my score
                  </button>
                  {note && (
                    <span className="text-sm text-zinc-400">{note}</span>
                  )}
                </div>
                {isContract ? null : Math.abs(m.arithmeticGap) >= 1 ? (
                  <p className="mt-6 text-sm text-amber-300">
                    Sum check failed: the {extraction.lines.length} lines add up
                    to {fmt(m.linesSum)}, but the total says {fmt(m.total)}, a
                    gap of {fmt(Math.abs(m.arithmeticGap))}. Ask what it is.
                  </p>
                ) : (
                  <p className="mt-6 text-sm text-zinc-500">
                    <span className="text-emerald-400">✓</span> Sum check: the{" "}
                    {extraction.lines.length} lines add up to {fmt(m.linesSum)}
                    {extraction.statedTotal == null
                      ? " (no total was printed)."
                      : ", matching the printed total."}
                  </p>
                )}
              </div>
            </section>

            {audit.termFlags.length > 0 && (
              <section>
                <h2 className="text-2xl font-semibold tracking-tight">
                  {isContract ? "Clause by clause" : "Terms to change"}
                </h2>
                <ul className="mt-5 space-y-3">
                  {audit.termFlags.map((t, i) => {
                    const v = termValue(t);
                    const o = lanes
                      .find((l) => l.isCurrent)
                      ?.review?.terms.find((x) => x.index === i)?.outcome;
                    return (
                      <li
                        key={i}
                        className="rounded-2xl border border-white/10 bg-white/[0.02] p-5 text-sm"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <p className="text-base font-medium">{t.label}</p>
                          <div className="shrink-0 text-right">
                            {v > 0 && (
                              <p className="font-semibold tabular-nums text-rose-300">
                                {fmt(v)}
                              </p>
                            )}
                            {v > 0 && (
                              <p className="text-xs text-zinc-500">
                                {t.certain ? "extra cost" : "at risk"}
                              </p>
                            )}
                          </div>
                        </div>
                        {t.quote && (
                          <p className="mt-2 border-l-2 border-white/15 pl-3 italic text-zinc-400">
                            {t.quote}
                          </p>
                        )}
                        <p className="mt-3 text-zinc-400">{t.risk}</p>
                        <p className="mt-3">
                          <span className="text-lime-300">Ask:</span> {t.ask}
                        </p>
                        {t.wording && (
                          <p className="mt-2 rounded-lg bg-lime-300/[0.06] px-3 py-2 text-zinc-200">
                            {t.wording}
                          </p>
                        )}
                        {t.fallback && (
                          <p className="mt-2 text-zinc-500">
                            Settle for: {t.fallback}
                          </p>
                        )}
                        {t.now && (
                          <p className="mt-3 text-xs tabular-nums text-zinc-600">
                            {fmt(t.now.amount)} × {t.now.times} now,{" "}
                            {fmt(t.asked?.amount ?? 0)} ×{" "}
                            {t.asked?.times ?? t.now.times} asked
                          </p>
                        )}
                        {o && o !== "unanswered" && (
                          <span
                            className={`mt-3 inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              o === "refused"
                                ? "bg-rose-400/10 text-rose-300"
                                : "bg-lime-300/10 text-lime-300"
                            }`}
                          >
                            {o === "accepted"
                              ? "Agreed"
                              : o === "partly"
                                ? "Partly agreed"
                                : "Refused"}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {extraction.lines.length > 0 && (
              <section>
                <h2 className="text-2xl font-semibold tracking-tight">
                  {isContract ? "What you pay" : "Line by line"}
                </h2>
                <ul className="mt-5 divide-y divide-white/10">
                  {extraction.lines.map((l, i) => {
                    const v = audit.lines.find((a) => a.index === i);
                    const tag = VERDICT[v?.verdict ?? "unclear"];
                    const over =
                      v && v.verdict !== "fair" && v.fairHigh != null
                        ? Math.max(0, l.total - v.fairHigh)
                        : 0;
                    return (
                      <li key={i} className="py-4">
                        <div className="flex items-start justify-between gap-4">
                          <p className="font-medium">{l.description}</p>
                          <div className="shrink-0 text-right tabular-nums">
                            <p>{fmt(l.total)}</p>
                            {over > 0 && (
                              <p className="text-sm text-rose-300">
                                +{fmt(over)}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-400">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${tag.cls}`}
                          >
                            {tag.label}
                          </span>
                          {v?.reason && <span>{v.reason}</span>}
                          {v?.source && (
                            <a
                              href={v.source}
                              target="_blank"
                              rel="noreferrer"
                              className="underline underline-offset-2"
                            >
                              source
                            </a>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <section id="deal" className="scroll-mt-8">
              <h2 className="text-2xl font-semibold tracking-tight">
                {isContract ? "Negotiate it" : "Get a better deal"}
              </h2>
              <p className="mt-2 text-zinc-400">
                Read each message, change what you like, then approve. It opens
                in your own email, so they answer you directly. Paste the reply
                and the agent writes the next round.
              </p>

              <div className="mt-6 grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10">
                {(isContract
                  ? [
                      ["On the table", fmt(m.stake + m.atRisk), ""],
                      [
                        "Won so far",
                        w.agreed ? fmt(w.saved + w.protected) : "Nothing yet",
                        w.agreed ? "text-lime-300" : "text-zinc-500",
                      ],
                      [
                        "Clauses agreed",
                        `${w.agreed} of ${audit.termFlags.length}`,
                        w.agreed ? "text-lime-300" : "text-zinc-500",
                      ],
                    ]
                  : [
                      ["Quoted", fmt(m.total), ""],
                      [
                        "Best offer",
                        best ? fmt(best.review!.offerTotal!) : "None yet",
                        best ? "text-lime-300" : "text-zinc-500",
                      ],
                      [
                        "You save",
                        best
                          ? fmt(Math.max(0, m.total - best.review!.offerTotal!))
                          : "–",
                        best ? "text-lime-300" : "text-zinc-500",
                      ],
                    ]
                ).map(([k, v, c]) => (
                  <div key={k} className="bg-zinc-950 p-4 sm:p-5">
                    <p className="text-xs uppercase tracking-widest text-zinc-500">
                      {k}
                    </p>
                    <p
                      className={`mt-1 text-lg font-semibold tabular-nums sm:text-2xl ${c}`}
                    >
                      {v}
                    </p>
                  </div>
                ))}
              </div>

              <ul className="mt-5 space-y-3">
                {lanes.map((l) => (
                  <li
                    key={l.id}
                    className="rounded-2xl border border-white/10 bg-white/[0.02]"
                  >
                    <button
                      onClick={() => patch(l.id, { open: !l.open })}
                      className="flex w-full items-center justify-between gap-4 p-5 text-left"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {l.name}
                          {best?.id === l.id && (
                            <span className="ml-2 rounded-full bg-lime-300 px-2 py-0.5 text-xs font-semibold text-black">
                              Best
                            </span>
                          )}
                        </p>
                        <p className="truncate text-sm text-zinc-500">
                          {l.why}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        {l.review?.offerTotal != null && (
                          <p className="font-semibold tabular-nums">
                            {fmt(l.review.offerTotal)}
                          </p>
                        )}
                        <p
                          className={`text-xs ${l.status === "sent" ? "text-amber-300" : l.status === "replied" ? "text-lime-300" : "text-zinc-500"}`}
                        >
                          {STATUS[l.status]}
                        </p>
                      </div>
                    </button>

                    {l.open && (
                      <div className="border-t border-white/10 p-5">
                        {(l.url || l.phone) && (
                          <p className="mb-4 text-sm text-zinc-500">
                            {l.url && (
                              <a
                                href={l.url}
                                target="_blank"
                                rel="noreferrer"
                                className="underline underline-offset-2"
                              >
                                Website
                              </a>
                            )}
                            {l.url && l.phone && " · "}
                            {l.phone}
                          </p>
                        )}
                        {l.review && (
                          <div className="mb-4 rounded-xl bg-white/5 p-4 text-sm">
                            <p>{l.review.summary}</p>
                            <p className="mt-2 text-zinc-400">
                              <span className="font-medium capitalize text-white">
                                {l.review.recommendation}.
                              </span>{" "}
                              {l.review.reasoning}
                            </p>
                          </div>
                        )}
                        <textarea
                          value={l.body}
                          onChange={(e) =>
                            patch(l.id, { body: e.target.value })
                          }
                          rows={8}
                          className={field}
                        />
                        <button
                          onClick={() => approve(l)}
                          className="mt-3 rounded-full bg-lime-300 px-5 py-2.5 text-sm font-semibold text-black hover:bg-lime-200"
                        >
                          {l.email && !isExample
                            ? "Approve and open email"
                            : "Approve and copy"}
                        </button>
                        <button
                          onClick={() => {
                            window.open(
                              `https://wa.me/${(l.phone ?? "").replace(/\D/g, "")}?text=${encodeURIComponent(l.body)}`,
                              "_blank",
                            );
                            patch(l.id, { status: "sent" });
                          }}
                          className="ml-2 mt-3 rounded-full border border-white/15 px-5 py-2.5 text-sm hover:border-white/40"
                        >
                          Send on WhatsApp
                        </button>

                        {l.status !== "draft" && (
                          <div className="mt-5">
                            <textarea
                              value={l.reply}
                              onChange={(e) =>
                                patch(l.id, { reply: e.target.value })
                              }
                              placeholder="Paste their reply here"
                              rows={3}
                              className={field}
                            />
                            <button
                              disabled={!l.reply.trim() || l.busy}
                              onClick={() => review(l)}
                              className="mt-3 rounded-full border border-white/15 px-5 py-2.5 text-sm hover:border-white/40 disabled:opacity-30"
                            >
                              {l.busy
                                ? "Reading"
                                : "Read reply and draft the next move"}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {error && <p className="mt-4 text-sm text-rose-400">{error}</p>}
            </section>

            <p className="text-xs leading-relaxed text-zinc-500">
              {isExample
                ? "Example: the document, figures and names here are made up. "
                : "Real: your document was read, the web was searched (sources shown where found) and the model judged each point. "}
              Every total is added up in code, not by the model. This is
              information, not legal advice. Nothing is sent for you: you
              approve and send each message yourself.
            </p>
          </div>
        )}
      <Talk context={talkContext} />
      </main>
    </div>
  );
}

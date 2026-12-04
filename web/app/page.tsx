"use client";

import { useEffect, useRef, useState } from "react";
import { money, type Audit, type Extraction, type ReplyReview, type StreamEvent } from "@/lib/schema";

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
};

type Feed = { kind: "step" | "search" | "note"; text: string };
type Saved = { extraction: Extraction; audit: Audit; lanes: Lane[] };

const KEY = "haggle:v1";

function buildLanes(x: Extraction, a: Audit): Lane[] {
  const base = { status: "draft" as const, reply: "", review: null, busy: false };
  return [
    {
      id: "current",
      name: x.vendor.name,
      isCurrent: true,
      email: x.vendor.email,
      phone: x.vendor.phone,
      url: null,
      why: "Your current quote",
      subject: a.counterOffer.subject,
      body: a.counterOffer.body,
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
      ...base,
    })),
  ];
}

const VERDICT: Record<string, { label: string; cls: string }> = {
  fair: { label: "Fair", cls: "bg-emerald-500/15 text-emerald-300" },
  high: { label: "High", cls: "bg-amber-500/15 text-amber-300" },
  padding: { label: "Padding", cls: "bg-rose-500/15 text-rose-300" },
  unclear: { label: "No reference", cls: "bg-zinc-500/15 text-zinc-400" },
};

export default function Home() {
  const [files, setFiles] = useState<File[]>([]);
  const [text, setText] = useState("");
  const [goal, setGoal] = useState("");
  const [place, setPlace] = useState("");
  const [phase, setPhase] = useState<"idle" | "working" | "done">("idle");
  const [feed, setFeed] = useState<Feed[]>([]);
  const [error, setError] = useState("");
  const [extraction, setExtraction] = useState<Extraction | null>(null);
  const [audit, setAudit] = useState<Audit | null>(null);
  const [lanes, setLanes] = useState<Lane[]>([]);
  const [dragging, setDragging] = useState(false);
  const [shared, setShared] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
      if (saved) {
        setExtraction(saved.extraction);
        setAudit(saved.audit);
        setLanes(saved.lanes.map((l) => ({ ...l, busy: false })));
        setPhase("done");
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (extraction && audit) localStorage.setItem(KEY, JSON.stringify({ extraction, audit, lanes }));
  }, [extraction, audit, lanes]);

  const fmt = (n: number) => {
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: extraction?.currency ?? "EUR",
        maximumFractionDigits: 0,
      }).format(n);
    } catch {
      return `${Math.round(n).toLocaleString()} ${extraction?.currency ?? ""}`;
    }
  };

  async function run() {
    setPhase("working");
    setFeed([]);
    setError("");
    setExtraction(null);
    setAudit(null);
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    form.append("text", text);
    form.append("goal", goal);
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
          if (e.t === "step") setFeed((f) => [...f, { kind: "step", text: e.label }]);
          if (e.t === "search") setFeed((f) => [...f, { kind: "search", text: e.query }]);
          if (e.t === "note")
            setFeed((f) => {
              const last = f[f.length - 1];
              return last?.kind === "note"
                ? [...f.slice(0, -1), { kind: "note", text: last.text + e.text }]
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
    setPhase("idle");
  }

  const patch = (id: string, p: Partial<Lane>) => setLanes((ls) => ls.map((l) => (l.id === id ? { ...l, ...p } : l)));

  async function approve(l: Lane) {
    await navigator.clipboard.writeText(`${l.subject}\n\n${l.body}`).catch(() => {});
    if (l.email)
      window.location.href = `mailto:${l.email}?subject=${encodeURIComponent(l.subject)}&body=${encodeURIComponent(l.body)}`;
    patch(l.id, { status: "sent" });
  }

  const offers = lanes.filter((l) => l.review?.offerTotal != null);
  const best = offers.length ? offers.reduce((a, b) => (a.review!.offerTotal! <= b.review!.offerTotal! ? a : b)) : null;

  async function review(l: Lane) {
    patch(l.id, { busy: true });
    const others = offers.filter((o) => o.id !== l.id).map((o) => o.review!.offerTotal!);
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
        }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      const r = data as ReplyReview;
      patch(l.id, { busy: false, status: "replied", review: r, subject: r.nextMessage.subject, body: r.nextMessage.body, reply: "" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the reply.");
      patch(l.id, { busy: false });
    }
  }

  const m = extraction && audit ? money(extraction, audit) : null;

  async function share() {
    if (!m || !extraction) return;
    const msg = `My ${extraction.title.toLowerCase()} scored ${m.score}/100 on the rip-off meter: about ${fmt(m.overpayLow)} over a fair price. Check yours:`;
    const url = window.location.origin;
    if (navigator.share) await navigator.share({ text: msg, url }).catch(() => {});
    else {
      await navigator.clipboard.writeText(`${msg} ${url}`);
      setShared(true);
      setTimeout(() => setShared(false), 2000);
    }
  }

  const addFiles = (list: FileList | null) => list && setFiles((f) => [...f, ...Array.from(list)]);
  const ready = files.length > 0 || text.trim().length > 0;

  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 sm:py-16">
      <header className="mb-10 flex items-center justify-between">
        <span className="text-lg font-semibold tracking-tight">haggle</span>
        {phase === "done" && (
          <button onClick={reset} className="text-sm text-zinc-400 hover:text-white">
            New document
          </button>
        )}
      </header>

      {phase === "idle" && (
        <section>
          <h1 className="text-5xl font-semibold tracking-tight sm:text-6xl">I want to negotiate.</h1>
          <p className="mt-4 max-w-xl text-lg text-zinc-400">
            Drop a quote, bill or contract. See what&apos;s overpriced in about a minute, then get better offers from
            competitors. Nothing is sent without your OK.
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
            className={`mt-8 cursor-pointer rounded-2xl border-2 border-dashed p-10 text-center transition ${
              dragging ? "border-lime-300 bg-lime-300/5" : "border-zinc-700 hover:border-zinc-500"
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
                <p className="text-lg">Drop your document here</p>
                <p className="mt-1 text-sm text-zinc-500">PDF or photo. Or click to choose.</p>
              </>
            ) : (
              <ul className="space-y-1 text-left text-sm">
                {files.map((f, i) => (
                  <li key={i} className="flex justify-between">
                    <span>{f.name}</span>
                    <button
                      className="text-zinc-500 hover:text-white"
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

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Or paste the text of the quote or email"
            rows={2}
            className="mt-3 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm outline-none focus:border-zinc-600"
          />
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <input
              value={place}
              onChange={(e) => setPlace(e.target.value)}
              placeholder="Your city (to find competitors)"
              className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm outline-none focus:border-zinc-600"
            />
            <input
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Anything we should know? (optional)"
              className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm outline-none focus:border-zinc-600"
            />
          </div>

          <button
            disabled={!ready}
            onClick={run}
            className="mt-5 w-full rounded-xl bg-lime-300 px-6 py-4 text-lg font-semibold text-black transition hover:bg-lime-200 disabled:opacity-30"
          >
            Audit my deal
          </button>
          {error && <p className="mt-4 text-sm text-rose-400">{error}</p>}
        </section>
      )}

      {phase === "working" && (
        <section>
          <h1 className="text-3xl font-semibold tracking-tight">
            {extraction ? extraction.title : "Working on it"}
          </h1>
          {extraction && <p className="mt-2 text-zinc-400">{extraction.summary}</p>}
          <ol className="mt-8 space-y-3">
            {feed.map((f, i) =>
              f.kind === "step" ? (
                <li key={i} className="flex items-center gap-3 font-medium">
                  <span
                    className={`h-2 w-2 rounded-full bg-lime-300 ${
                      i === feed.findLastIndex((x) => x.kind === "step") ? "animate-pulse" : "opacity-40"
                    }`}
                  />
                  {f.text}
                </li>
              ) : f.kind === "search" ? (
                <li key={i} className="ml-5 text-sm text-zinc-400">
                  Searching: {f.text}
                </li>
              ) : (
                <li key={i} className="ml-5 line-clamp-4 whitespace-pre-wrap text-sm text-zinc-500">
                  {f.text}
                </li>
              ),
            )}
          </ol>
        </section>
      )}

      {phase === "done" && extraction && audit && m && (
        <div className="space-y-12">
          <section className="rounded-3xl bg-zinc-900 p-7 sm:p-9">
            <p className="text-sm text-zinc-400">
              {extraction.title} · {extraction.vendor.name}
            </p>
            <p className="mt-4 text-sm uppercase tracking-widest text-zinc-500">
              {m.overpayLow > 0 ? "You are overpaying about" : "We found no overcharge"}
            </p>
            <p className="mt-1 text-6xl font-semibold tracking-tight text-lime-300 sm:text-7xl">
              {fmt(m.overpayLow)}
            </p>
            <p className="mt-4 text-xl">{audit.headline}</p>
            <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
              <dl className="flex gap-8 text-sm">
                <div>
                  <dt className="text-zinc-500">Quoted</dt>
                  <dd className="text-lg">{fmt(m.total)}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Fair price</dt>
                  <dd className="text-lg">{fmt(m.fairTotal)}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Rip-off score</dt>
                  <dd className="text-lg">{m.score}/100</dd>
                </div>
              </dl>
              <button
                onClick={share}
                className="rounded-full border border-zinc-700 px-5 py-2 text-sm hover:border-zinc-400"
              >
                {shared ? "Copied" : "Share"}
              </button>
            </div>
            {Math.abs(m.arithmeticGap) >= 1 && (
              <p className="mt-5 text-sm text-amber-300">
                The lines add up to {fmt(m.linesSum)}, but the total says {fmt(m.total)}: a gap of{" "}
                {fmt(Math.abs(m.arithmeticGap))}. Ask what it is.
              </p>
            )}
          </section>

          <section>
            <h2 className="text-xl font-semibold">Line by line</h2>
            <ul className="mt-4 divide-y divide-zinc-800">
              {extraction.lines.map((l, i) => {
                const v = audit.lines.find((a) => a.index === i);
                const tag = VERDICT[v?.verdict ?? "unclear"];
                return (
                  <li key={i} className="py-4">
                    <div className="flex items-start justify-between gap-4">
                      <p>{l.description}</p>
                      <p className="shrink-0 tabular-nums">{fmt(l.total)}</p>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-zinc-400">
                      <span className={`rounded-full px-2 py-0.5 text-xs ${tag.cls}`}>{tag.label}</span>
                      {v?.fairLow != null && v.fairHigh != null && (
                        <span>
                          Fair: {fmt(v.fairLow)} to {fmt(v.fairHigh)}
                        </span>
                      )}
                      {v?.reason && <span>{v.reason}</span>}
                      {v?.source && (
                        <a href={v.source} target="_blank" rel="noreferrer" className="underline">
                          source
                        </a>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {audit.termFlags.length > 0 && (
              <ul className="mt-6 space-y-3">
                {audit.termFlags.map((t, i) => (
                  <li key={i} className="rounded-xl border border-zinc-800 p-4 text-sm">
                    <p className="font-medium">{t.label}</p>
                    <p className="mt-1 text-zinc-400">{t.risk}</p>
                    <p className="mt-1 text-zinc-300">Ask: {t.ask}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <div className="flex items-end justify-between">
              <h2 className="text-xl font-semibold">Get a better deal</h2>
              {best && (
                <p className="text-sm text-zinc-400">
                  Best offer: <span className="text-lime-300">{fmt(best.review!.offerTotal!)}</span> from {best.name}
                  {m.total - best.review!.offerTotal! > 0 && ` (${fmt(m.total - best.review!.offerTotal!)} saved)`}
                </p>
              )}
            </div>
            <p className="mt-1 text-sm text-zinc-500">
              Read each message, change what you like, then approve. It opens in your own email and is copied to your
              clipboard.
            </p>
            <ul className="mt-5 space-y-5">
              {lanes.map((l) => (
                <li key={l.id} className="rounded-2xl border border-zinc-800 p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="font-medium">{l.name}</p>
                      <p className="text-sm text-zinc-500">
                        {l.why}
                        {l.url && (
                          <>
                            {" · "}
                            <a href={l.url} target="_blank" rel="noreferrer" className="underline">
                              website
                            </a>
                          </>
                        )}
                        {l.phone && ` · ${l.phone}`}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs uppercase tracking-widest text-zinc-500">
                      {l.status === "draft" ? "Draft" : l.status === "sent" ? "Sent" : "Replied"}
                    </span>
                  </div>

                  {l.review && (
                    <div className="mt-4 rounded-xl bg-zinc-900 p-4 text-sm">
                      <p>
                        {l.review.offerTotal != null && (
                          <span className="mr-2 text-lg text-lime-300">{fmt(l.review.offerTotal)}</span>
                        )}
                        {l.review.summary}
                      </p>
                      <p className="mt-2 text-zinc-400">
                        <span className="font-medium capitalize text-zinc-200">{l.review.recommendation}.</span>{" "}
                        {l.review.reasoning}
                      </p>
                    </div>
                  )}

                  <textarea
                    value={l.body}
                    onChange={(e) => patch(l.id, { body: e.target.value })}
                    rows={7}
                    className="mt-4 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm outline-none focus:border-zinc-600"
                  />
                  <button
                    onClick={() => approve(l)}
                    className="mt-3 rounded-xl bg-lime-300 px-5 py-2.5 text-sm font-semibold text-black hover:bg-lime-200"
                  >
                    {l.email ? "Approve and open email" : "Approve and copy"}
                  </button>

                  {l.status !== "draft" && (
                    <div className="mt-4">
                      <textarea
                        value={l.reply}
                        onChange={(e) => patch(l.id, { reply: e.target.value })}
                        placeholder="Paste their reply here"
                        rows={3}
                        className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm outline-none focus:border-zinc-600"
                      />
                      <button
                        disabled={!l.reply.trim() || l.busy}
                        onClick={() => review(l)}
                        className="mt-3 rounded-xl border border-zinc-700 px-5 py-2.5 text-sm hover:border-zinc-400 disabled:opacity-30"
                      >
                        {l.busy ? "Reading" : "Read reply and draft the next move"}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {error && <p className="mt-4 text-sm text-rose-400">{error}</p>}
          </section>

          <p className="text-xs text-zinc-600">
            Fair prices come from web search and the model&apos;s judgement, with sources where found. Totals are
            calculated in code. You send every message yourself.
          </p>
        </div>
      )}
    </main>
  );
}

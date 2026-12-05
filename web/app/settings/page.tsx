"use client";

import { useEffect, useState } from "react";

type Account = {
  number: string;
  voices: string[];
  settings: { voice?: string; language?: string };
  memory: string[];
  deals: { id: number; what: string; other?: string; cost?: string; renews?: string; status: string; evidence?: string; next?: string; at?: number }[];
  chat: { who: "you" | "pariti"; text: string }[];
  document: string | null;
  google: string | null;
  googleConnect: string | null;
  integrations: { name: string; state: "connected" | "waiting"; detail: string }[];
  error?: string;
};

const card = "rounded-2xl border border-white/10 bg-white/[0.03] p-5";
const h2 = "text-sm font-medium uppercase tracking-wider text-zinc-400";

export default function Settings() {
  const [t, setT] = useState("");
  const [a, setA] = useState<Account | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [justConnected, setJustConnected] = useState(false);

  async function load(res: Promise<Response>) {
    const r = await res;
    const body = await r.json().catch(() => ({ error: "Failed." }));
    if (!r.ok) return setError(body.error ?? "Failed.");
    setA(body);
  }
  useEffect(() => {
    const token = new URLSearchParams(location.search).get("t") ?? "";
    setT(token);
    setJustConnected(new URLSearchParams(location.search).get("google") === "connected");
    if (!token) return setError("Open this page from the link Pariti sends you. Write “settings” to Pariti on WhatsApp.");
    load(fetch(`/api/settings?t=${encodeURIComponent(token)}`));
  }, []);
  const change = (body: object) =>
    load(fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ t, ...body }) }));

  async function setSetting(k: "voice" | "language", v: string) {
    if (!a) return;
    await change({ settings: { ...a.settings, [k]: v } });
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  if (error) return <main className="mx-auto max-w-2xl px-6 py-16 text-zinc-300">{error}</main>;
  if (!a) return <main className="mx-auto max-w-2xl px-6 py-16 text-zinc-500">Loading…</main>;

  const select = "mt-2 w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-white";
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-zinc-300">
      <header className="flex items-baseline justify-between">
        <h1 className="text-3xl font-semibold text-white">Your Pariti</h1>
        <span className="text-sm text-zinc-500">{a.number}</span>
      </header>

      <section className={card}>
        <div className="flex items-center justify-between">
          <h2 className={h2}>Voice</h2>
          {saved && <span className="text-sm text-lime-300">Saved</span>}
        </div>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <label className="text-sm">
            Voice on calls
            <select className={select} value={a.settings.voice ?? "auto"} onChange={(e) => setSetting("voice", e.target.value)}>
              {a.voices.map((v) => (
                <option key={v} value={v}>
                  {v === "auto" ? "Let Pariti choose" : v}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Language
            <select className={select} value={a.settings.language ?? "auto"} onChange={(e) => setSetting("language", e.target.value)}>
              <option value="auto">From my phone number</option>
              <option value="Hungarian">Hungarian</option>
              <option value="English">English</option>
            </select>
          </label>
        </div>
        <p className="mt-3 text-sm text-zinc-500">Used from your next call.</p>
      </section>

      <section className={card}>
        <h2 className={h2}>Connected</h2>
        {justConnected && a.google && <p className="mt-3 text-sm text-lime-300">Google connected as {a.google}.</p>}
        <ul className="mt-3 divide-y divide-white/5">
          {a.integrations.map((i) => (
            <li key={i.name} className="flex items-center justify-between gap-4 py-3">
              <div>
                <div className="text-white">{i.name}</div>
                <div className="text-sm text-zinc-500">{i.detail}</div>
              </div>
              {i.name === "Google" && a.google ? (
                <button className="text-sm text-zinc-400 underline hover:text-red-300" onClick={() => change({ disconnectGoogle: true })}>
                  Disconnect {a.google}
                </button>
              ) : i.name === "Google" && a.googleConnect ? (
                <a className="rounded-xl bg-lime-300 px-3 py-1.5 text-sm font-medium text-black" href={a.googleConnect}>
                  Connect Google
                </a>
              ) : (
                <span className={i.state === "connected" ? "text-sm text-lime-300" : "text-sm text-amber-300"}>
                  {i.state === "connected" ? "Connected" : "Waiting"}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className={card}>
        <h2 className={h2}>Your deals</h2>
        {a.deals.length === 0 && <p className="mt-3 text-sm text-zinc-500">None yet. Tell Pariti what you pay for, or send a contract.</p>}
        <ul className="mt-3 divide-y divide-white/5">
          {a.deals.map((d) => (
            <li key={d.id} className="py-3">
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-white">
                  {d.what}
                  {d.other ? <span className="text-zinc-400"> · {d.other}</span> : null}
                </span>
                <span className="shrink-0 text-sm text-lime-300">{d.status.replace(/_/g, " ")}</span>
              </div>
              <div className="text-sm text-zinc-500">
                {[d.cost, d.renews && `renews ${d.renews}`].filter(Boolean).join(" · ")}
              </div>
              {d.at && (
                <div className="mt-1 text-sm text-zinc-400">
                  Next: {d.next} ({new Date(d.at).toLocaleString()})
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className={card}>
        <h2 className={h2}>What Pariti remembers</h2>
        {a.memory.length === 0 && <p className="mt-3 text-sm text-zinc-500">Nothing yet.</p>}
        <ul className="mt-3 space-y-2">
          {a.memory.map((m, i) => (
            <li key={i} className="flex items-start justify-between gap-4">
              <span>{m}</span>
              <button className="shrink-0 text-sm text-zinc-500 hover:text-red-300" onClick={() => change({ forget: i })}>
                Forget
              </button>
            </li>
          ))}
        </ul>
        {a.document && <p className="mt-4 text-sm text-zinc-500">Current document: {a.document}</p>}
      </section>

      <section className={card}>
        <h2 className={h2}>Conversation</h2>
        {a.chat.length === 0 && <p className="mt-3 text-sm text-zinc-500">No messages yet.</p>}
        <div className="mt-3 max-h-96 space-y-2 overflow-y-auto">
          {a.chat.map((m, i) => (
            <div key={i} className={m.who === "you" ? "ml-10 rounded-xl bg-lime-300/10 p-3" : "mr-10 rounded-xl bg-white/5 p-3"}>
              <p className="whitespace-pre-wrap text-sm">{m.text}</p>
            </div>
          ))}
        </div>
      </section>

      <button
        className="text-sm text-zinc-500 underline hover:text-red-300"
        onClick={() => {
          if (confirm("Delete your conversation, memory and settings? This cannot be undone.")) change({ erase: true });
        }}
      >
        Delete everything Pariti keeps about me
      </button>
    </main>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { AccountView, type Account } from "../settings/account";

// Linked: everything from the settings page. Not linked yet: a code to send to Pariti on WhatsApp,
// and the page checks every few seconds until the message has arrived.
export function Dashboard({ whatsapp }: { whatsapp: string }) {
  const [a, setA] = useState<(Account & { linked: true }) | { linked: false } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [justConnected, setJustConnected] = useState(false);

  const load = useCallback(async (res: Promise<Response>) => {
    const r = await res;
    const body = await r.json().catch(() => ({ error: "Failed." }));
    if (!r.ok) return setError(body.error ?? "Failed.");
    setError("");
    setA(body);
  }, []);
  const newCode = useCallback(async () => {
    const r = await fetch("/api/account/code", { method: "POST" });
    const body = await r.json().catch(() => ({}));
    if (r.ok && body.code) setCode(body.code);
    else setError(body.error ?? "Could not make a code.");
  }, []);

  useEffect(() => {
    setJustConnected(new URLSearchParams(location.search).get("google") === "connected");
    load(fetch("/api/account"));
  }, [load]);

  // Not linked: get a code, then ask again every 3 seconds.
  const linked = a?.linked;
  useEffect(() => {
    if (linked !== false) return setCode(""); // a used code is not shown again
    if (!code) newCode();
    const timer = setInterval(() => load(fetch("/api/account")), 3000);
    return () => clearInterval(timer);
  }, [linked, code, newCode, load]);

  const change = (body: object) =>
    load(fetch("/api/account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

  if (error && !a) return <main className="mx-auto max-w-2xl px-6 py-16 text-zinc-300">{error}</main>;
  if (!a) return <main className="mx-auto max-w-2xl px-6 py-16 text-zinc-500">Loading…</main>;
  const callMe = async () => {
    const r = await fetch("/api/account/call", { method: "POST" });
    const body = await r.json().catch(() => ({}));
    return body.message ?? body.error ?? "Failed.";
  };
  if (a.linked) return <AccountView a={a} change={change} justConnected={justConnected} callMe={callMe} />;

  const text = `link ${code}`;
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 text-zinc-300">
      <h1 className="text-3xl font-semibold text-white">Link your WhatsApp</h1>
      <p>Pariti works with you on WhatsApp and on the phone. Send it one message from your phone to link it to this account.</p>
      {code ? (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          <a
            className="inline-block rounded-xl bg-lime-300 px-4 py-2 font-medium text-black"
            href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noreferrer"
          >
            Link WhatsApp
          </a>
          <p className="mt-4 text-sm text-zinc-500">
            Or send <span className="font-mono text-white">{text}</span> to +{whatsapp}. The code works for 15 minutes.{" "}
            <button className="underline hover:text-white" onClick={newCode}>
              New code
            </button>
          </p>
          <p className="mt-2 text-sm text-zinc-500">Waiting for your message…</p>
        </div>
      ) : (
        <p className="text-zinc-500">{error || "Making a code…"}</p>
      )}
    </main>
  );
}

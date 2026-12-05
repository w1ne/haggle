"use client";

import { useEffect, useState } from "react";
import { AccountView, type Account } from "./account";

// The settings page, opened from the private link Pariti sends on WhatsApp (?t=...).
export default function Settings() {
  const [t, setT] = useState("");
  const [a, setA] = useState<Account | null>(null);
  const [error, setError] = useState("");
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

  if (error) return <main className="mx-auto max-w-2xl px-6 py-16 text-zinc-300">{error}</main>;
  if (!a) return <main className="mx-auto max-w-2xl px-6 py-16 text-zinc-500">Loading…</main>;
  return <AccountView a={a} change={change} justConnected={justConnected} />;
}

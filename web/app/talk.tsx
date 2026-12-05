"use client";

import { useRef, useState } from "react";
import { GoogleGenAI, type LiveServerMessage, type Session } from "@google/genai";

// A voice conversation with the agent: microphone in, speech out, straight from the browser.

type Line = { who: "you" | "haggle"; text: string };

const b64 = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

export default function Talk({ context }: { context: string }) {
  const [state, setState] = useState<"idle" | "starting" | "live">("idle");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState("");
  const stop = useRef<() => void>(() => {});
  const [phone, setPhone] = useState("");
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");

  async function callMe() {
    setNote("Calling…");
    const res = await fetch("/api/callme", { method: "POST", body: JSON.stringify({ to: phone }) });
    const r = await res.json().catch(() => ({ error: "Failed." }));
    setNote(r.error ?? "Your phone will ring in a few seconds.");
  }

  async function start() {
    setState("starting");
    setError("");
    setLines([]);
    let mic: MediaStream | undefined;
    let input: AudioContext | undefined;
    let output: AudioContext | undefined;
    let session: Session | undefined;
    const end = () => {
      mic?.getTracks().forEach((t) => t.stop());
      input?.close().catch(() => {});
      output?.close().catch(() => {});
      session?.close();
      session = undefined;
      setState("idle");
    };
    stop.current = end;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const res = await fetch("/api/voice", { method: "POST", body: JSON.stringify({ context }) });
      const pass = await res.json();
      if (pass.error) throw new Error(pass.error);

      output = new AudioContext({ sampleRate: 24000 });
      let next = 0;
      let playing: AudioBufferSourceNode[] = [];
      const play = (pcm: Int16Array) => {
        const buf = output!.createBuffer(1, pcm.length, 24000);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
        const src = output!.createBufferSource();
        src.buffer = buf;
        src.connect(output!.destination);
        next = Math.max(next, output!.currentTime);
        src.start(next);
        next += buf.duration;
        playing.push(src);
        src.onended = () => (playing = playing.filter((p) => p !== src));
      };
      const say = (who: Line["who"], text: string) =>
        setLines((l) => {
          const last = l[l.length - 1];
          return last?.who === who ? [...l.slice(0, -1), { who, text: last.text + text }] : [...l, { who, text }];
        });

      const ai = new GoogleGenAI({ apiKey: pass.token, httpOptions: { apiVersion: "v1alpha" } });
      session = await ai.live.connect({
        model: pass.model,
        config: pass.config,
        callbacks: {
          onmessage(m: LiveServerMessage) {
            const c = m.serverContent;
            if (c?.interrupted) {
              playing.forEach((p) => p.stop());
              playing = [];
              next = 0;
            }
            for (const p of c?.modelTurn?.parts ?? []) {
              if (!p.inlineData?.data) continue;
              const raw = Uint8Array.from(atob(p.inlineData.data), (ch) => ch.charCodeAt(0));
              play(new Int16Array(raw.buffer, 0, raw.length >> 1));
            }
            if (c?.inputTranscription?.text) say("you", c.inputTranscription.text);
            if (c?.outputTranscription?.text) say("haggle", c.outputTranscription.text);
          },
          onerror: () => setError("The voice connection dropped."),
          onclose: () => end(),
        },
      });

      input = new AudioContext({ sampleRate: 16000 });
      const node = input.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = (e) => {
        const f = e.inputBuffer.getChannelData(0);
        const pcm = new Int16Array(f.length);
        for (let i = 0; i < f.length; i++) pcm[i] = Math.max(-1, Math.min(1, f[i])) * 32767;
        session?.sendRealtimeInput({ audio: { data: b64(new Uint8Array(pcm.buffer)), mimeType: "audio/pcm;rate=16000" } });
      };
      input.createMediaStreamSource(mic).connect(node);
      node.connect(input.destination);

      session.sendRealtimeInput({ text: "The customer has just opened the line. Start speaking now." });
      setState("live");
    } catch (e) {
      end();
      setError(e instanceof Error ? e.message : "Could not start voice.");
    }
  }

  return (
    <div className="fixed bottom-5 right-5 z-50 flex max-w-sm flex-col items-end gap-3">
      {state === "live" && lines.length > 0 && (
        <div className="max-h-72 w-80 overflow-y-auto rounded-2xl border border-white/10 bg-zinc-950/95 p-4 text-sm leading-relaxed shadow-2xl">
          {lines.slice(-6).map((l, i) => (
            <p key={i} className={l.who === "you" ? "mt-2 text-zinc-500" : "mt-2 text-zinc-100"}>
              {l.text}
            </p>
          ))}
        </div>
      )}
      {error && <p className="rounded-xl bg-zinc-950/95 px-3 py-2 text-sm text-rose-400">{error}</p>}
      {asking && state === "idle" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            callMe();
          }}
          className="flex w-80 flex-col gap-2 rounded-2xl border border-white/10 bg-zinc-950/95 p-4 shadow-2xl"
        >
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+36 20 123 4567"
            inputMode="tel"
            className="rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm outline-none focus:border-lime-300"
          />
          <button className="rounded-xl bg-white/10 px-3 py-2 text-sm hover:bg-white/20">Call me</button>
          {note && <p className="text-sm text-zinc-400">{note}</p>}
        </form>
      )}
      {state === "idle" && (
        <button onClick={() => setAsking(!asking)} className="text-sm text-zinc-400 underline-offset-4 hover:underline">
          or get a phone call
        </button>
      )}
      <button
        onClick={() => (state === "idle" ? start() : stop.current())}
        disabled={state === "starting"}
        className={`rounded-full px-5 py-3 text-sm font-medium shadow-2xl transition ${
          state === "live" ? "bg-rose-500 text-white hover:bg-rose-400" : "bg-lime-300 text-zinc-950 hover:bg-lime-200"
        }`}
      >
        {state === "idle" ? "Talk to Pariti" : state === "starting" ? "Connecting…" : "End call"}
      </button>
    </div>
  );
}

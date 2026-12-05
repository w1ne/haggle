// Answers a voice call placed to our WhatsApp number and connects it to the voice model.
// Meta sends the caller's WebRTC offer in a webhook; we answer over the Graph API, then audio
// flows directly between WhatsApp and this server (Opus over SRTP).

import OpusScript from "opusscript";
import { MediaStreamTrack, RTCPeerConnection, RTCRtpCodecParameters, RtpHeader, RtpPacket } from "werift";

const env = (k: string, d = "") => process.env[k] ?? d;
const GRAPH = `https://graph.facebook.com${env("META_GRAPH_VERSION") && "/" + env("META_GRAPH_VERSION")}`;

// What the server supplies: a voice model session speaking 16 kHz PCM in, 24 kHz PCM out.
export type Voice = { audioIn(pcm16k: Buffer): void; close(): void };
export type VoiceHooks = { play(pcm24k: Buffer): void; clear(): void; done(outcome: unknown): void };
export type StartVoice = (from: string, hooks: VoiceHooks) => Promise<Voice>;

type Live = { pc: RTCPeerConnection; voice?: Voice; timer?: NodeJS.Timeout };
const live = new Map<string, Live>();

async function signal(body: Record<string, unknown>) {
  const res = await fetch(`${GRAPH}/${env("META_PHONE_ID")}/calls`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env("META_TOKEN")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", ...body }),
  });
  if (!res.ok) throw new Error(`Meta call ${body.action}: ${(await res.text()).slice(0, 300)}`);
}

function hangUp(id: string, tell = true) {
  const c = live.get(id);
  if (!c) return;
  live.delete(id);
  clearInterval(c.timer);
  c.voice?.close();
  c.pc.close().catch(() => {});
  if (tell) signal({ call_id: id, action: "terminate" }).catch(() => {});
}

// One entry of a `calls` webhook.
export async function whatsappCall(call: any, start: StartVoice) {
  const id: string = call.id;
  if (call.event === "terminate") return hangUp(id, false);
  if (call.event !== "connect" || call.session?.sdp_type !== "offer" || live.has(id)) return;

  const pc = new RTCPeerConnection({
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    codecs: { audio: [new RTCRtpCodecParameters({ mimeType: "audio/opus", clockRate: 48000, channels: 2, payloadType: 111 })] },
  });
  const c: Live = { pc };
  live.set(id, c);
  try {
    const out = new MediaStreamTrack({ kind: "audio" });
    const tr = pc.addTransceiver(out, { direction: "sendrecv" });
    const decoder = new OpusScript(48000, 1, OpusScript.Application.VOIP);
    const encoder = new OpusScript(48000, 1, OpusScript.Application.VOIP);

    // Caller -> model: Opus 48 kHz -> PCM 16 kHz (every third sample).
    tr.onTrack.subscribe((track) =>
      track.onReceiveRtp.subscribe((rtp) => {
        if (!c.voice || !rtp.payload.length) return;
        try {
          const pcm = decoder.decode(rtp.payload);
          const n = Math.floor(pcm.length / 6);
          const down = Buffer.alloc(n * 2);
          for (let i = 0; i < n; i++) down.writeInt16LE(pcm.readInt16LE(i * 6), i * 2);
          c.voice.audioIn(down);
        } catch {}
      }),
    );

    await pc.setRemoteDescription({ type: "offer", sdp: call.session.sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    if (pc.iceGatheringState !== "complete")
      await new Promise<void>((ok) => {
        const t = setTimeout(ok, 3000);
        pc.iceGatheringStateChange.subscribe((s) => s === "complete" && (clearTimeout(t), ok()));
      });
    const session = { sdp_type: "answer", sdp: pc.localDescription!.sdp };
    await signal({ call_id: id, action: "pre_accept", session });
    await signal({ call_id: id, action: "accept", session });

    // Model -> caller: PCM 24 kHz -> 48 kHz -> Opus, one 20 ms packet every 20 ms.
    let queue = Buffer.alloc(0);
    let seq = Math.floor(Math.random() * 65535);
    let ts = Math.floor(Math.random() * 1e9);
    const FRAME = 960 * 2; // 20 ms of 48 kHz mono, in bytes
    c.timer = setInterval(() => {
      if (queue.length < FRAME) return;
      const frame = queue.subarray(0, FRAME);
      queue = queue.subarray(FRAME);
      const payload = Buffer.from(encoder.encode(frame, 960));
      seq = (seq + 1) & 0xffff;
      ts = (ts + 960) >>> 0;
      out.writeRtp(new RtpPacket(new RtpHeader({ payloadType: 111, sequenceNumber: seq, timestamp: ts, ssrc: 1 }), payload));
    }, 20);

    c.voice = await start(call.from ?? "", {
      play(pcm24k) {
        const n = pcm24k.length >> 1;
        const up = Buffer.alloc(n * 4);
        for (let i = 0; i < n; i++) {
          const a = pcm24k.readInt16LE(i * 2);
          const b = i + 1 < n ? pcm24k.readInt16LE(i * 2 + 2) : a;
          up.writeInt16LE(a, i * 4);
          up.writeInt16LE((a + b) >> 1, i * 4 + 2);
        }
        queue = Buffer.concat([queue, up]);
      },
      clear: () => (queue = Buffer.alloc(0)),
      done: () => setTimeout(() => hangUp(id), 4000 + (queue.length / FRAME) * 20), // let the goodbye play out
    });
    console.log("whatsapp call connected", id.slice(0, 16));
  } catch (e) {
    console.error("whatsapp call:", e);
    signal({ call_id: id, action: "reject" }).catch(() => {});
    hangUp(id, false);
  }
}

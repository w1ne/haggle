// A card image for WhatsApp, drawn from a signed description (lib/cards.ts): /api/card?d=…&s=…
// Unsigned, expired or inconsistent cards are refused, so the picture can always be trusted.

import { ImageResponse } from "next/og";
import type { ReactNode } from "react";
import { WORDS, best, perYear, price, readCard, yearlySaving, type Card, type DealCard, type DoneCard, type OffersCard, type PlanCard } from "@/lib/cards";
import bold from "./geist-bold";
import regular from "./geist-regular";

const SIZE = 1080;
const C = { bg: "#09090b", panel: "#18181b", line: "#27272a", text: "#fafafa", muted: "#a1a1aa", dim: "#71717a", lime: "#bef264", amber: "#fcd34d", red: "#fca5a5" };
const font = (b64: string) => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)).buffer;
const FONTS = [
  { name: "Geist", data: font(regular), weight: 400 as const, style: "normal" as const },
  { name: "Geist", data: font(bold), weight: 700 as const, style: "normal" as const },
];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export async function GET(req: Request) {
  const secret = process.env.VOICE_SECRET;
  if (!secret) return new Response("Cards are not switched on.", { status: 503 });
  const q = new URL(req.url).searchParams;
  const card = await readCard(q.get("d") ?? "", q.get("s") ?? "", secret);
  if (typeof card === "string") return new Response(`Not a valid card (${card}).`, { status: card === "signature" || card === "expired" ? 403 : 400 });
  return new ImageResponse(<Frame card={card}>{body(card)}</Frame>, {
    width: SIZE,
    height: SIZE,
    fonts: FONTS,
    headers: { "Cache-Control": "public, max-age=604800, immutable" },
  });
}

function body(c: Card) {
  if (c.kind === "deal") return <Deal c={c} />;
  if (c.kind === "plan") return <Plan c={c} />;
  if (c.kind === "offers") return <Offers c={c} />;
  return <Done c={c} />;
}

function Frame({ card, children }: { card: Card; children: ReactNode }) {
  const w = WORDS[card.lang];
  return (
    <div style={{ width: SIZE, height: SIZE, display: "flex", flexDirection: "column", background: C.bg, color: C.text, fontFamily: "Geist", padding: 72 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ width: 22, height: 22, borderRadius: 11, background: C.lime }} />
          <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: -0.5 }}>Pariti</div>
        </div>
        {card.demo ? (
          <div style={{ display: "flex", border: `2px solid ${C.amber}`, color: C.amber, borderRadius: 999, padding: "8px 22px", fontSize: 24, fontWeight: 700, letterSpacing: 2 }}>{w.demo}</div>
        ) : null}
      </div>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, marginTop: 56 }}>{children}</div>
      <div style={{ display: "flex", fontSize: 22, color: C.dim }}>{card.kind === "done" ? w.doneFooter : w.footer}</div>
    </div>
  );
}

function Title({ small, big, size = 84 }: { small: string; big: string; size?: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ fontSize: 34, color: C.muted }}>{small}</div>
      <div style={{ fontSize: size, fontWeight: 700, letterSpacing: -2, lineHeight: 1.05, marginTop: 6 }}>{big}</div>
    </div>
  );
}

function Row({ k, v, color, tight }: { k: string; v: string; color?: string; tight?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", borderTop: `2px solid ${C.line}`, padding: tight ? "15px 0" : "20px 0", fontSize: tight ? 30 : 32 }}>
      <div style={{ color: C.muted }}>{k}</div>
      <div style={{ display: "flex", fontWeight: 700, color: color ?? C.text, maxWidth: 620, textAlign: "right" }}>{v}</div>
    </div>
  );
}

function Deal({ c }: { c: DealCard }) {
  const w = WORDS[c.lang];
  const per = c.period === "year" ? w.year : w.month;
  const rows: [string, string, string?][] = [];
  if (c.renews) rows.push([w.renews, c.renews]);
  if (c.noticeDays != null) rows.push([w.notice, w.days(c.noticeDays)]);
  if (c.goal) rows.push([w.goal, w.goals[c.goal] ?? c.goal]);
  if (c.maxPrice != null) rows.push([w.walkAway, price(c.maxPrice, c.currency, c.lang)]);
  if (c.status) rows.push([w.status, c.status, C.lime]);
  const tight = rows.length >= 4; // many facts: a smaller headline so everything fits
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <Title small={cap(c.what)} big={c.other} size={tight ? 72 : 84} />
      {c.amount != null ? (
        <div style={{ display: "flex", flexDirection: "column", marginTop: tight ? 24 : 44 }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 18 }}>
            <div style={{ fontSize: tight ? 96 : 120, fontWeight: 700, letterSpacing: -4, lineHeight: 1, color: C.lime }}>{price(c.amount, c.currency, c.lang)}</div>
            <div style={{ fontSize: 40, color: C.muted, marginBottom: tight ? 6 : 10 }}>{per}</div>
          </div>
          {c.period !== "year" ? <div style={{ fontSize: 34, color: C.muted, marginTop: 14 }}>{`= ${w.perYear(price(perYear(c.amount, c.period), c.currency, c.lang))}`}</div> : null}
        </div>
      ) : null}
      <div style={{ display: "flex", flexDirection: "column", marginTop: "auto", marginBottom: 36 }}>
        {rows.map(([k, v, color]) => (
          <Row key={k} k={k} v={v} color={color} tight={tight} />
        ))}
      </div>
    </div>
  );
}

function Box({ k, v, color }: { k: string; v: string; color?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, background: C.panel, borderRadius: 24, padding: "24px 28px" }}>
      <div style={{ fontSize: 26, color: C.muted }}>{k}</div>
      <div style={{ fontSize: 46, fontWeight: 700, letterSpacing: -1, color: color ?? C.text, marginTop: 6 }}>{v}</div>
    </div>
  );
}

function Plan({ c }: { c: PlanCard }) {
  const w = WORDS[c.lang];
  const save = c.target != null ? yearlySaving(c.amount, c.target, c.period) : null;
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <Title small={`${w.plan} · ${cap(c.what)}`} big={c.other} />
      <div style={{ display: "flex", gap: 20, marginTop: 40 }}>
        <Box k={w.now} v={price(c.amount, c.currency, c.lang)} />
        {c.target != null ? <Box k={w.aim} v={price(c.target, c.currency, c.lang)} color={C.lime} /> : null}
        {c.walkAway != null ? <Box k={w.walkAway} v={price(c.walkAway, c.currency, c.lang)} color={C.amber} /> : null}
      </div>
      {save != null && save > 0 ? <div style={{ fontSize: 34, color: C.lime, marginTop: 22 }}>{w.ifAgreed(price(save, c.currency, c.lang))}</div> : null}
      <div style={{ display: "flex", flexDirection: "column", gap: 22, marginTop: 40 }}>
        {c.steps.map((s, i) => (
          <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 22 }}>
            <div style={{ display: "flex", width: 52, height: 52, borderRadius: 26, background: C.panel, color: C.lime, fontSize: 28, fontWeight: 700, alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{String(i + 1)}</div>
            <div style={{ display: "flex", fontSize: 32, lineHeight: 1.3, marginTop: 6, flex: 1 }}>{s}</div>
          </div>
        ))}
      </div>
      {c.channel ? <div style={{ fontSize: 28, color: C.muted, marginTop: "auto", marginBottom: 36 }}>{c.channel === "call" ? w.byCall : w.byWrite}</div> : null}
    </div>
  );
}

function Offers({ c }: { c: OffersCard }) {
  const w = WORDS[c.lang];
  const top = best(c.offers);
  const per = c.period === "year" ? w.year : w.month;
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <Title small={`${w.offers} · ${cap(c.what)}`} big={c.other} />
      {c.amount != null ? (
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 32, color: C.muted, marginTop: 36 }}>
          <div>{w.yours}</div>
          <div style={{ color: C.text, fontWeight: 700 }}>{`${price(c.amount, c.currency, c.lang)} ${per}`}</div>
        </div>
      ) : null}
      <div style={{ display: "flex", flexDirection: "column", gap: 20, marginTop: 28 }}>
        {c.offers.map((o, i) => {
          const y = c.amount != null ? yearlySaving(c.amount, o.amount, c.period) : null;
          const delta = y == null ? "" : y > 0 ? w.saves(price(y, c.currency, c.lang)) : y < 0 ? w.more(price(-y, c.currency, c.lang)) : w.same;
          return (
            <div key={i} style={{ display: "flex", flexDirection: "column", background: C.panel, borderRadius: 24, padding: "24px 30px", border: `3px solid ${i === top && c.offers.length > 1 ? C.lime : C.panel}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                  <div style={{ fontSize: 36, fontWeight: 700 }}>{`${"ABC"[i]}. ${o.label}`}</div>
                  {i === top && c.offers.length > 1 ? <div style={{ display: "flex", background: C.lime, color: C.bg, borderRadius: 999, padding: "4px 16px", fontSize: 22, fontWeight: 700 }}>{w.best}</div> : null}
                </div>
                <div style={{ fontSize: 40, fontWeight: 700 }}>{price(o.amount, c.currency, c.lang)}</div>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 26, marginTop: 8, color: C.muted }}>
                <div style={{ display: "flex", maxWidth: 560 }}>{o.detail ?? ""}</div>
                <div style={{ color: y == null || y === 0 ? C.muted : y > 0 ? C.lime : C.red }}>{delta}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Done({ c }: { c: DoneCard }) {
  const w = WORDS[c.lang];
  const saved = yearlySaving(c.before, c.after, c.period);
  const per = c.period === "year" ? w.year : w.month;
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, alignItems: "center", justifyContent: "center", textAlign: "center" }}>
      <div style={{ display: "flex", width: 150, height: 150, borderRadius: 75, background: C.lime, alignItems: "center", justifyContent: "center" }}>
        <svg width="84" height="84" viewBox="0 0 24 24">
          <path d="M4.5 12.5l5 5L19.5 7" fill="none" stroke={C.bg} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <div style={{ fontSize: 44, fontWeight: 700, color: C.lime, marginTop: 36 }}>{w.done}</div>
      <div style={{ fontSize: 40, color: C.muted, marginTop: 28 }}>{w.saved}</div>
      <div style={{ fontSize: 150, fontWeight: 700, letterSpacing: -5, lineHeight: 1.05 }}>{price(saved, c.currency, c.lang)}</div>
      <div style={{ fontSize: 44, color: C.muted }}>{w.year}</div>
      <div style={{ display: "flex", fontSize: 32, marginTop: 44 }}>{`${c.other} · ${c.what}: ${w.from(price(c.before, c.currency, c.lang), price(c.after, c.currency, c.lang))} ${per}`}</div>
      <div style={{ fontSize: 28, color: C.dim, marginTop: 12 }}>{w.agreed(c.date)}</div>
    </div>
  );
}

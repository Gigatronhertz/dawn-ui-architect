/**
 * The small pieces every organiser screen shares: money formatting, Karije's
 * fee, the places strip, panels and pills.
 *
 * The places strip is the organiser side's own picture: one cell for every
 * place on the trip, so "how full is it, and who has actually paid" reads at
 * a glance on a phone. Yellow is money in (paid in full), a yellow hatch is
 * someone paying monthly, a dashed outline is a place being held for someone
 * who has not paid yet, and the plain cells are still open.
 */
import type { ReactNode } from "react";
import { fmtNGN, moneySplit, type MoneyFigures, type Places } from "@/lib/organiser";

// ── Places strip ──────────────────────────────────────────────────────────────

/** One cell per place. Past 40 places the cells become one continuous bar. */
export function PlacesStrip({ places, className = "", size = "md" }: { places: Places; className?: string; size?: "sm" | "md" }) {
  const total = Math.max(places.size, places.paid + places.paying + places.holding);
  const label =
    `${places.paid} paid, ${places.paying} paying monthly, ${places.holding} holding a place, ` +
    `${Math.max(0, total - places.paid - places.paying - places.holding)} open, of ${total} places`;
  if (total === 0) return <div className={`kp-strip-empty ${className}`} role="img" aria-label="No places set" />;

  if (total > 40) {
    const pc = (n: number) => `${(n / total) * 100}%`;
    return (
      <div className={`kp-bar ${size === "sm" ? "kp-bar-sm" : ""} ${className}`} role="img" aria-label={label}>
        <span className="kp-c-paid" style={{ width: pc(places.paid) }} />
        <span className="kp-c-paying" style={{ width: pc(places.paying) }} />
        <span className="kp-c-holding" style={{ width: pc(places.holding) }} />
      </div>
    );
  }
  const cells: string[] = [];
  for (let i = 0; i < total; i++) {
    cells.push(
      i < places.paid ? "kp-c-paid"
      : i < places.paid + places.paying ? "kp-c-paying"
      : i < places.paid + places.paying + places.holding ? "kp-c-holding"
      : "kp-c-open"
    );
  }
  return (
    <div
      className={`kp-strip ${size === "sm" ? "kp-strip-sm" : ""} ${className}`}
      style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }}
      role="img"
      aria-label={label}
    >
      {cells.map((c, i) => <span key={i} className={c} />)}
    </div>
  );
}

/** The strip's key: each swatch is the cell it explains, scaled down. */
export function PlacesKey({ places }: { places: Places }) {
  const open = Math.max(0, places.size - places.paid - places.paying - places.holding);
  const items: [string, string, number][] = [
    ["kp-c-paid", "Paid", places.paid],
    ["kp-c-paying", "Paying monthly", places.paying],
    ["kp-c-holding", "Holding a place", places.holding],
    ["kp-c-open", "Open", open],
  ];
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-muted-foreground">
      {items.map(([cls, label, n]) => (
        <li key={label} className="inline-flex items-center gap-2 whitespace-nowrap">
          <span className={`kp-swatch ${cls}`} aria-hidden="true" />
          {label} <span className="tabular-nums font-semibold text-foreground">{n}</span>
        </li>
      ))}
    </ul>
  );
}

// ── Money ─────────────────────────────────────────────────────────────────────

/** The five money figures in one divided strip; "Yours" leads. */
export function MoneyStrip({ m, feePercent, compact = false }: { m: MoneyFigures; feePercent: number; compact?: boolean }) {
  const s = moneySplit(m);
  const cells: { label: string; value: number; lead?: boolean; note?: string }[] = [
    { label: "Collected", value: s.collected, note: "from travellers" },
    { label: `Karije's fee (${feePercent}%)`, value: s.fee, note: "kept at payout" },
    { label: "Yours", value: s.yours, lead: true, note: "collected less the fee" },
    { label: "Paid out", value: s.paidOut, note: "already in your bank" },
    { label: "Still to come", value: s.toCome, note: "Karije holds it for you" },
  ];
  return (
    <div className={`kp-money ${compact ? "kp-money-compact" : ""}`}>
      {cells.map((c) => (
        <div key={c.label} className={`kp-money-cell ${c.lead ? "is-lead" : ""}`}>
          <div className="text-[13px] text-muted-foreground">{c.label}</div>
          <div className={`kp-fig ${c.lead ? "kp-fig-lead" : ""} ${c.value === 0 ? "text-muted-foreground" : ""}`}>
            {c.label.startsWith("Karije") && c.value > 0 ? "−" : ""}{fmtNGN(c.value)}
          </div>
          {!compact && c.note && <div className="text-xs text-muted-foreground mt-0.5">{c.note}</div>}
        </div>
      ))}
    </div>
  );
}

/** One bar as long as what was collected: fee, paid out, still to come. */
export function MoneyBar({ m }: { m: MoneyFigures }) {
  const s = moneySplit(m);
  if (s.collected <= 0) return <div className="kp-mbar kp-mbar-empty" aria-hidden="true" />;
  const pc = (n: number) => `${(n / s.collected) * 100}%`;
  return (
    <div className="kp-mbar" role="img" aria-label={`Of ${fmtNGN(s.collected)}: Karije's fee ${fmtNGN(s.fee)}, paid out ${fmtNGN(s.paidOut)}, still to come ${fmtNGN(s.toCome)}`}>
      <span className="kp-m-fee" style={{ width: pc(s.fee) }} />
      <span className="kp-m-out" style={{ width: pc(Math.min(s.paidOut, s.yours)) }} />
      <span className="kp-m-come" style={{ width: pc(s.toCome) }} />
    </div>
  );
}

// ── Surfaces ──────────────────────────────────────────────────────────────────

export function Panel({ title, action, children, className = "", bodyClassName = "", id }: {
  title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string; id?: string;
}) {
  return (
    <section className={`kp-panel ${className}`} aria-labelledby={id}>
      {(title || action) && (
        <header className="kp-panel-head">
          {title && <h2 id={id} className="kp-h2">{title}</h2>}
          {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export type PillTone = "neutral" | "good" | "warn" | "bad" | "signal";
export function Pill({ tone = "neutral", children }: { tone?: PillTone; children: ReactNode }) {
  return <span className={`kp-pill kp-pill-${tone}`}>{children}</span>;
}

/** A stable pale tint per person, from their name, so the same traveller always looks the same. */
const TINTS = ["#f3e3c3", "#dcebdc", "#dfe6f2", "#f2dfe0", "#e9e1f0", "#dcece9", "#efe6d6"];
export function Initials({ name, size = 36 }: { name: string; size?: number }) {
  const n = (name || "?").trim();
  let h = 0;
  for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
  const letters = n.split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";
  return (
    <span
      className="inline-grid place-items-center rounded-full font-bold text-[#2a2622] shrink-0"
      style={{ width: size, height: size, background: TINTS[h % TINTS.length], fontSize: size * 0.36 }}
      aria-hidden="true"
    >
      {letters}
    </span>
  );
}

/** A trip's cover, or the city set large on a warm tile when no photo exists yet. */
export function Cover({ src, city, className = "" }: { src: string | null | undefined; city: string; className?: string }) {
  return src ? (
    <img src={src} alt="" loading="lazy" className={`object-cover bg-secondary ${className}`} />
  ) : (
    <div className={`kp-cover-empty ${className}`} aria-hidden="true"><span>{city || "Trip"}</span></div>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return <span className={`inline-block w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin ${className}`} aria-hidden="true" />;
}

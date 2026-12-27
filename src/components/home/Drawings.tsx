/**
 * Karije's drawn things, in one flat language: danfo yellow, ink, paper,
 * and two support colours from the bags on the roof rack (coral, palm).
 * Strokes are round-capped and slightly loose, like a marker on a ticket.
 */
import type { SVGProps } from "react";

export const INK = "#15120f";
export const YELLOW = "#f4c21b";
export const PAPER = "#f6f3ec";
export const CORAL = "#e0522b";
export const PALM = "#2f6f5e";

/** The danfo from the side: yellow body, two black stripes, open door, luggage on the rack. */
export function DanfoDrawing({ className = "", ...rest }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 520 260" className={className} aria-hidden="true" {...rest}>
      <ellipse cx="262" cy="236" rx="210" ry="12" fill={INK} opacity=".14" />
      {/* luggage */}
      <rect x="140" y="38" width="70" height="38" rx="8" fill={CORAL} />
      <rect x="220" y="30" width="58" height="46" rx="8" fill={PALM} />
      <rect x="288" y="44" width="52" height="32" rx="7" fill={PAPER} stroke={INK} strokeWidth="3" />
      <rect x="350" y="50" width="40" height="26" rx="6" fill="#7a3b2e" />
      <path d="M120 78h300" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      {/* body */}
      <path d="M70 92c0-10 8-16 18-16h330c26 0 44 12 56 40l14 34v40c0 10-8 16-18 16H88c-10 0-18-6-18-16z" fill={YELLOW} stroke={INK} strokeWidth="5" strokeLinejoin="round" />
      {/* stripes */}
      <path d="M72 164h418" stroke={INK} strokeWidth="9" />
      <path d="M72 182h418" stroke={INK} strokeWidth="6" />
      {/* windows */}
      {[92, 160, 228, 296].map((x) => <rect key={x} x={x} y="98" width="56" height="44" rx="7" fill="#22303a" stroke={INK} strokeWidth="4" />)}
      <path d="M368 98h44c14 0 24 8 32 26l8 18h-84z" fill="#22303a" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      {/* open door */}
      <rect x="330" y="146" width="40" height="64" rx="4" fill={INK} />
      {/* lights */}
      <circle cx="484" cy="172" r="7" fill="#fff4c8" stroke={INK} strokeWidth="3" />
      <rect x="66" y="166" width="10" height="16" rx="3" fill={CORAL} />
      {/* wheels */}
      {[140, 400].map((x) => (
        <g key={x}>
          <circle cx={x} cy="212" r="28" fill={INK} />
          <circle cx={x} cy="212" r="12" fill="#cfc8bb" />
        </g>
      ))}
    </svg>
  );
}

/** A rubber stamp, the kind a conductor or a booking office would press: a ring, the word, a rotation. */
export function Stamp({ text, sub, color = CORAL, rotate = -8, className = "" }: { text: string; sub?: string; color?: string; rotate?: number; className?: string }) {
  return (
    <svg viewBox="0 0 160 160" className={`kh-stamp ${className}`} style={{ transform: `rotate(${rotate}deg)` }} role="img" aria-label={sub ? `${text}, ${sub}` : text}>
      <circle cx="80" cy="80" r="72" fill="none" stroke={color} strokeWidth="5" />
      <circle cx="80" cy="80" r="60" fill="none" stroke={color} strokeWidth="2" strokeDasharray="3 5" />
      <text x="80" y={sub ? 84 : 92} textAnchor="middle" fill={color} fontFamily="'Bebas Neue', Impact, sans-serif" fontSize={text.length > 6 ? 30 : 40} letterSpacing="1">{text}</text>
      {sub && <text x="80" y="110" textAnchor="middle" fill={color} fontFamily="Nunito, sans-serif" fontWeight="800" fontSize="13">{sub}</text>}
    </svg>
  );
}

type IconName = "palm" | "boat" | "ticket" | "chat" | "vote" | "split" | "pen" | "bag" | "pin" | "sun" | "coins" | "offline" | "flag";

/** Hand-drawn icons: one stroke weight, round ends, a little loose. */
export function Doodle({ name, className = "", color = INK }: { name: IconName; className?: string; color?: string }) {
  const p = { fill: "none", stroke: color, strokeWidth: 2.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const paths: Record<IconName, JSX.Element> = {
    palm: <><path {...p} d="M24 44c-1-9 0-19 3-27" /><path {...p} d="M27 17c-6-5-13-6-19-3 6 0 11 3 14 7" /><path {...p} d="M27 17c3-7 9-10 16-9-5 2-9 6-11 11" /><path {...p} d="M27 17c6-2 12 0 15 5-5-2-10-1-14 1" /><path {...p} d="M27 17c-4-1-10 2-12 8 3-3 7-5 11-5" /><path {...p} d="M10 45c9-3 19-3 30 0" /></>,
    boat: <><path {...p} d="M6 30h36l-5 9H12z" /><path {...p} d="M22 30V9l13 15H22" /><path {...p} d="M4 43c4 2 7 2 11 0s7-2 11 0 7 2 11 0 7-2 9 0" /></>,
    ticket: <><path {...p} d="M6 14h36v7a4 4 0 0 0 0 8v7H6v-7a4 4 0 0 0 0-8z" /><path {...p} d="M30 15v5M30 24v2M30 30v5" /><path {...p} d="M12 22h11M12 28h7" /></>,
    chat: <><path {...p} d="M8 10h28a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H20l-8 7v-7H8a4 4 0 0 1-4-4V14a4 4 0 0 1 4-4z" /><path {...p} d="M13 19h18M13 25h11" /></>,
    vote: <><path {...p} d="M8 40h32" /><path {...p} d="M12 40V26h6v14M21 40V14h6v26M30 40V21h6v19" /><path {...p} d="M20 8l4 4 7-8" /></>,
    split: <><circle {...p} cx="24" cy="24" r="17" /><path {...p} d="M24 7v34M24 24l13 9" /></>,
    pen: <><path {...p} d="M30 8l10 10-20 20H10V28z" /><path {...p} d="M26 12l10 10" /></>,
    bag: <><path {...p} d="M12 16h24v24H12z" /><path {...p} d="M18 16v-5a6 6 0 0 1 12 0v5" /><path {...p} d="M12 26h24" /></>,
    pin: <><path {...p} d="M24 43S10 29 10 19a14 14 0 0 1 28 0c0 10-14 24-14 24z" /><circle {...p} cx="24" cy="19" r="5" /></>,
    sun: <><circle {...p} cx="24" cy="24" r="8" /><path {...p} d="M24 5v6M24 37v6M5 24h6M37 24h6M10 10l4 4M34 34l4 4M38 10l-4 4M14 34l-4 4" /></>,
    coins: <><ellipse {...p} cx="20" cy="14" rx="11" ry="5" /><path {...p} d="M9 14v8c0 3 5 5 11 5s11-2 11-5v-8" /><path {...p} d="M17 30v5c0 3 5 5 11 5s11-2 11-5v-9c0-3-4-5-9-5" /></>,
    offline: <><path {...p} d="M6 18a26 26 0 0 1 36 0M12 25a17 17 0 0 1 24 0M18 32a8 8 0 0 1 12 0" /><circle cx="24" cy="39" r="2.4" fill={color} /><path {...p} d="M8 8l32 34" /></>,
    flag: <><path {...p} d="M12 44V6" /><path {...p} d="M12 8c8-4 14 4 24 0v16c-10 4-16-4-24 0" /></>,
  };
  return <svg viewBox="0 0 48 48" className={`kh-doodle ${className}`} aria-hidden="true">{paths[name]}</svg>;
}

/** The road: a dashed line with stop markers, drawn as the page scrolls (stroke-dashoffset set by the page). */
export function RoadLine({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 1000" preserveAspectRatio="none" className={className} aria-hidden="true">
      <path className="kh-road-path" d="M20 0 C 34 120, 6 220, 20 330 S 34 560, 20 680 S 6 900, 20 1000" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" pathLength={1000} />
    </svg>
  );
}

/**
 * Figures and words the organiser screens share: money formatting, dates,
 * and Karije's fee (free to list; a percentage kept at payout).
 */
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export const fmtNGN = (n: number) =>
  `₦${Math.round(Number(n) || 0).toLocaleString("en-NG")}`;

export const fmtDate = (unix: number | null | undefined) =>
  unix ? new Date(unix * 1000).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : "—";

export const fmtDateTime = (unix: number | null | undefined) =>
  unix
    ? new Date(unix * 1000).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "—";

/** "Sat 9 Jan" from a yyyy-mm-dd trip date, read at noon so no timezone moves it. */
export const fmtTripDate = (iso: string | null | undefined) =>
  iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" }) : null;

/** Whole days from today to a yyyy-mm-dd date; negative once it has passed. */
export const daysUntil = (iso: string | null | undefined) => {
  if (!iso) return null;
  const d = new Date(`${iso}T12:00:00`).getTime();
  const today = new Date(); today.setHours(12, 0, 0, 0);
  return Math.round((d - today.getTime()) / 86400000);
};

/** "in 4 h" / "in 2 days" until a unix time; "now" once it has passed. */
export const timeLeft = (unix: number) => {
  const s = unix - Date.now() / 1000;
  if (s <= 0) return "now";
  const h = Math.round(s / 3600);
  if (h < 1) return `in ${Math.max(1, Math.round(s / 60))}\u00a0min`;
  if (h < 48) return `in ${h}\u00a0h`;
  return `in ${Math.round(h / 24)}\u00a0days`;
};

export const DEFAULT_FEE_PERCENT = 2;

/**
 * Karije's fee, as the server has it: free to list, a percentage kept when
 * Karije pays the organiser out. Read from /api/payments/config (no sign-in
 * needed), falling back to the default while it loads or if it fails.
 */
export function useFeePercent(): number {
  const [pct, setPct] = useState(DEFAULT_FEE_PERCENT);
  useEffect(() => {
    let live = true;
    api.getPaymentsConfig()
      .then((c) => {
        const v = Number((c as unknown as { organiserFeePercent?: number }).organiserFeePercent);
        if (live && Number.isFinite(v) && v >= 0) setPct(v);
      })
      .catch(() => { /* keep the default */ });
    return () => { live = false; };
  }, []);
  return pct;
}

/** The one sentence that says how Karije is paid. Used everywhere it comes up. */
export const feeSentence = (pct: number) =>
  `Free to list, no monthly fee. Karije keeps ${pct}% of what a trip collects when it pays you out, and never more than ₦30,000 in a month.`;

export type Places = { paid: number; paying: number; holding: number; size: number };

export type MoneyFigures = { collected: number; karijeFee: number; paidOut: number };

/** Collected, less Karije's fee, is the organiser's; of that, some is paid out and the rest is still to come. */
export const moneySplit = (m: MoneyFigures) => {
  const collected = Math.round(m.collected || 0);
  const fee = Math.round(m.karijeFee || 0);
  const yours = collected - fee;
  const paidOut = Math.round(m.paidOut || 0);
  return { collected, fee, yours, paidOut, toCome: Math.max(0, yours - paidOut) };
};


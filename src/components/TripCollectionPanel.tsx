import { useCallback, useEffect, useState } from "react";
import { Bell, Plane, Share2 } from "lucide-react";
import { api, session, type CollectionTier, type PaymentsConfig, type TripCollection } from "@/lib/api";

const fmtNGN = (n: number) =>
  new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(n);

const OPTIONS: { tier: CollectionTier; title: string; desc: string; icon: typeof Bell }[] = [
  { tier: "none",    title: "Free",            desc: "Share the plan and see who's in. You chase friends for their share yourself.", icon: Share2 },
  { tier: "notify",  title: "Reminders",       desc: "We remind your friends to pay, by email, so you don't have to.", icon: Bell },
  { tier: "managed", title: "Karije books it", desc: "We book the stay and transport and run the trip. Each friend pays Karije their share, and we handle refunds. We'll send you a price first.", icon: Plane },
];

/**
 * The organiser's controls on their own friend trip: which option is on,
 * paying for Reminders, and answering Karije's price when Karije books it.
 * Renders nothing for anyone who isn't the trip's organiser (the API answers 403).
 */
/**
 * `onlyBooking`: show the card only on a trip that has already asked Karije to
 * book it, so its organiser can still see and accept Karije's price. (The rest
 * of the card is hidden for now: every trip is free and reminders are on.)
 */
export function TripCollectionPanel({ tripId, onlyBooking = false }: { tripId: string; onlyBooking?: boolean }) {
  const [state, setState]   = useState<TripCollection | null>(null);
  const [config, setConfig] = useState<PaymentsConfig | null>(null);
  const [busy, setBusy]     = useState<CollectionTier | "">("");
  const [error, setError]   = useState("");

  // Loading also picks up a fee just paid at Paystack (the server checks).
  const load = useCallback(async () => {
    const token = session.get();
    if (!token) return null;
    const s = await api.getTripCollection(tripId, token);
    setState(s);
    return s;
  }, [tripId]);

  useEffect(() => {
    load().catch(() => setState(null));
    api.getPaymentsConfig().then(setConfig).catch(() => {});
  }, [load]);

  if (!state) return null;
  if (onlyBooking && state.tier !== "managed") return null;

  async function answer(accept: boolean) {
    const token = session.get();
    if (!token) return;
    setBusy("managed");
    setError("");
    try {
      setState(await api.answerManagedQuote(tripId, accept, token));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save your answer.");
    } finally {
      setBusy("");
    }
  }

  async function choose(tier: CollectionTier) {
    const token = session.get();
    if (!token || tier === state!.tier) return;
    setBusy(tier);
    setError("");
    try {
      setState(await api.setTripCollection(tripId, tier, token));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't change that.");
    } finally {
      setBusy("");
    }
  }

  const fee = state.pendingFee;
  const price = (tier: CollectionTier) => config?.tiers[tier]?.listAmount ?? { none: 0, notify: 1000, managed: 0 }[tier];
  const managed = state.managed;
  const payBy = managed?.payBy ? new Date(managed.payBy).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" }) : null;

  return (
    <div className="tv-panel p-5 lg:p-6 space-y-4 print:hidden">
      <div>
        <h2 className="font-display text-[22px] leading-tight">How should this trip work?</h2>
        <p className="text-sm text-muted-foreground mt-1">Only you see this, because you organised the trip.{state.feesWaived ? " Every option is free while Karije is in beta." : ""}</p>
      </div>

      <div className="space-y-2" role="radiogroup" aria-label="Collection option">
        {OPTIONS.map(({ tier, title, desc, icon: Icon }) => {
          const on = state.tier === tier;
          const cost = price(tier);
          return (
            <button
              key={tier}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => choose(tier)}
              disabled={!!busy}
              className={`w-full text-left flex items-start gap-3 rounded-[18px] border px-4 py-3.5 transition-colors active:scale-[0.99] ${on ? "border-ink bg-secondary" : "border-line-strong hover:border-foreground/50"}`}
            >
              <span aria-hidden="true" className={`mt-0.5 w-5 h-5 rounded-full grid place-items-center shrink-0 border-2 ${on ? "border-ink" : "border-line-strong"}`}>
                {on && <span className="w-2.5 h-2.5 rounded-full bg-ink" />}
              </span>
              <span className="flex-1 min-w-0">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-bold inline-flex items-center gap-1.5"><Icon className="w-4 h-4 text-muted-foreground" aria-hidden="true" />{title}</span>
                  <span className="text-sm font-bold tabular-nums shrink-0">
                    {tier === "managed" ? "Free to ask" : cost === 0 ? "Free" : state.feesWaived ? <><s className="text-muted-foreground font-normal">{fmtNGN(cost)}</s> Free</> : `${fmtNGN(cost)}/trip`}
                  </span>
                </span>
                <span className="block text-sm text-muted-foreground mt-0.5">{busy === tier ? "Switching…" : desc}</span>
              </span>
            </button>
          );
        })}
      </div>

      {state.tier === "managed" && managed?.status === "requested" && (
        <div className="rounded-[18px] bg-secondary p-4 text-sm">
          <div className="font-semibold">Request sent</div>
          <p className="text-muted-foreground mt-0.5">We'll look at your plan and email you a price per person, usually within 2 business days.</p>
        </div>
      )}

      {state.tier === "managed" && managed?.status === "quoted" && managed.price && (
        <div className="rounded-[18px] bg-secondary p-4 space-y-3 text-sm">
          <p>
            Karije can book and run this trip for <strong>{fmtNGN(managed.price)} per person</strong>
            {payBy ? <> — everyone pays Karije by <strong>{payBy}</strong></> : null}.
          </p>
          {managed.note && <p className="text-muted-foreground">{managed.note}</p>}
          <p className="text-xs text-muted-foreground">
            Your friends buy their places from Karije, under Karije's terms, and Karije handles refunds. You don't collect or hold anyone's money.
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => answer(true)} disabled={!!busy} className="kj-btn flex-1 py-2.5">
              {busy === "managed" ? "Saving…" : "Accept — let friends pay"}
            </button>
            <button type="button" onClick={() => answer(false)} disabled={!!busy}
              className="rounded-full border border-line-strong px-5 py-2.5 text-sm font-bold hover:border-foreground/50">
              No thanks
            </button>
          </div>
        </div>
      )}

      {state.tier === "managed" && managed?.status === "accepted" && managed.price && (
        <div className="rounded-[18px] bg-secondary p-4 text-sm">
          <div className="font-semibold">Karije is booking this trip</div>
          <p className="text-muted-foreground mt-0.5">
            Each friend pays Karije {fmtNGN(managed.price)} on this page{payBy ? ` by ${payBy}` : ""}. We'll remind anyone who hasn't paid.
          </p>
        </div>
      )}

      {state.tier !== "managed" && managed?.status === "declined" && managed.note && (
        <p className="text-sm text-muted-foreground">We couldn't book this one: {managed.note}</p>
      )}

      {fee && fee.checkoutUrl && (
        <div className="rounded-[18px] bg-secondary p-4 space-y-3">
          <p className="text-sm">
            To switch on <strong>{OPTIONS.find((o) => o.tier === fee.tier)?.title.toLowerCase()}</strong>, pay{" "}
            <strong>{fmtNGN(fee.amount)}</strong> — by card, bank transfer or USSD.
          </p>
          <a href={fee.checkoutUrl} className="kj-btn w-full py-3 text-center block">Pay {fmtNGN(fee.amount)}</a>
          <button type="button" onClick={() => load().catch(() => {})} className="w-full text-xs text-muted-foreground underline underline-offset-4">
            Already paid? Check again
          </button>
        </div>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

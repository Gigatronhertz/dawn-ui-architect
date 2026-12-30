/**
 * PlanView — public, auth-free trip page.
 * Opened from the link an organiser shares: /plan/:tripId
 * A traveller lands here from WhatsApp or Instagram, sees the trip, joins,
 * pays their own share via Paystack (in full or monthly), and afterwards
 * plans it with the group. Also prints as an itinerary.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, Check, Lock, Share2, Printer, MessageCircle, ArrowRight, ChevronDown } from "lucide-react";
import { api, imageUrl, session, type PublicPlanResponse, type PlanDay } from "@/lib/api";
import { loadTraveller, rememberTraveller } from "@/lib/traveller";
import { tripImageUrl } from "@/lib/tripImage";
import { normalisePhone } from "@/lib/phone";
import { HERO_PHOTO, LAGOS_SKYLINE_PHOTO, OBUDU_PHOTO, CARNIVAL_PHOTO, BADAGRY_POSTER } from "@/lib/photos";
import { TripCollectionPanel } from "@/components/TripCollectionPanel";
import { KarijeLogo } from "@/components/Nav";
import { useAuth } from "@/contexts/AuthContext";
import PlanTogether from "@/components/trip/PlanTogether";
import ReviewsBlock from "@/components/trip/ReviewsBlock";
import SignupExtras from "@/components/trip/SignupExtras";
import { fromNaira, money } from "@/lib/together";
import { inviteMessage } from "@/lib/shareMessage";

// ── helpers ───────────────────────────────────────────────────────────────────

const fmtNGN = (n: number) =>
  new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(n);

/** Parse "YYYY-MM-DD" as local noon to avoid UTC-offset date shifts. */
function parseLocalDate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

/** "10 December 2026" from unix seconds. */
function fmtUnixDate(t: number): string {
  return new Date(t * 1000).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" });
}

function fmtDate(s: string): string {
  return parseLocalDate(s).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" });
}

/** "24–26 April 2027", "30 April – 2 May 2027", or one day. */
function fmtRange(start: string, days: number | null): string {
  const a = parseLocalDate(start);
  if (!days || days <= 1) return fmtDate(start);
  const b = new Date(a.getTime() + (days - 1) * 86_400_000);
  const month = (d: Date) => d.toLocaleDateString("en-NG", { month: "long" });
  if (a.getFullYear() !== b.getFullYear()) return `${fmtDate(start)} – ${b.toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })}`;
  if (a.getMonth() !== b.getMonth()) return `${a.getDate()} ${month(a)} – ${b.getDate()} ${month(b)} ${b.getFullYear()}`;
  return `${a.getDate()}–${b.getDate()} ${month(a)} ${a.getFullYear()}`;
}

/** Whole days from today (local midnight) to the trip date. */
function daysUntil(selectedDate: string): number {
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((parseLocalDate(selectedDate).getTime() - todayMidnight.getTime()) / 86_400_000);
}

/** How far out the trip is, in words, for the facts row. */
function countdownText(selectedDate: string): string {
  const d = daysUntil(selectedDate);
  if (d > 1) return `${d} days to go`;
  if (d === 1) return "Tomorrow. Get packed";
  if (d === 0) return "Today. Have a great trip";
  return `Happened ${Math.abs(d)} day${Math.abs(d) === 1 ? "" : "s"} ago`;
}

/**
 * Monthly payments on offer for this trip: the agency's own min/max, further
 * capped by how far out the trip is (mirrors the server's clamp in
 * POST .../subscribe), and the longest plan that still meets the minimum
 * monthly amount — what "from ₦X a month" quotes.
 */
function installmentQuote(opts: {
  perPerson: number; selectedDate: string | null; enabled: boolean;
  minMonths: number; maxMonths: number; minAmount: number | null;
}) {
  const monthsUntilTrip = opts.selectedDate
    ? Math.max(1, Math.ceil((parseLocalDate(opts.selectedDate).getTime() - Date.now()) / (30 * 24 * 60 * 60 * 1000)))
    : null;
  const chooserMax = monthsUntilTrip !== null ? Math.min(opts.maxMonths, monthsUntilTrip) : opts.maxMonths;
  const eligible = opts.enabled && chooserMax >= opts.minMonths;
  let longestPlan = chooserMax;
  while (longestPlan > opts.minMonths && opts.minAmount != null && Math.ceil(opts.perPerson / longestPlan) < opts.minAmount) longestPlan--;
  return { chooserMax, eligible, longestPlan, monthlyFrom: eligible ? Math.ceil(opts.perPerson / longestPlan) : null };
}

/** A photo for trips that don't carry their own, matched to where they go. */
function placePhoto(data: PublicPlanResponse): string {
  if (data.curated?.imageId) return tripImageUrl(data.curated.imageId, 1800, 1200);
  if (data.coverUrl) return imageUrl(data.coverUrl) || HERO_PHOTO;
  const where = `${data.destination || ""} ${data.origin || ""}`.toLowerCase();
  if (/obudu/.test(where)) return OBUDU_PHOTO;
  if (/calabar|cross river/.test(where)) return CARNIVAL_PHOTO;
  if (/badagry/.test(where)) return BADAGRY_POSTER;
  if (/lagos|lekki|ikoyi|victoria island/.test(where)) return LAGOS_SKYLINE_PHOTO;
  return HERO_PHOTO;
}

/** The trip's name: a Karije trip's own, else where it goes and for how long. */
function tripTitle(data: PublicPlanResponse): string {
  if (data.curated?.name) return data.curated.name;
  if (data.title) return data.title;
  const dest = data.destination || data.origin;
  if (!dest) return "Group trip";
  if (data.days && data.days > 1) return `${data.days} days in ${dest}`;
  if (data.days === 1) return `A day in ${dest}`;
  return dest;
}

/** Each person keeps one pale tint; neighbouring hues sit well apart. */
const TINTS = [47, 150, 15, 195, 340, 95];
function tint(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = TINTS[h % TINTS.length];
  return { background: `hsl(${hue} 75% 86%)`, color: `hsl(${hue} 45% 22%)` };
}

function Avatar({ name, className = "" }: { name: string; className?: string }) {
  return (
    <span aria-hidden="true" style={tint(name)}
      className={`tv-avatar inline-grid place-items-center rounded-full font-bold shrink-0 ${className}`}>
      {name.trim().slice(0, 1).toUpperCase()}
    </span>
  );
}

const btnPrimary = "kj-btn w-full !py-3.5 text-[15px] active:scale-[0.98] disabled:opacity-40";
const btnInk = "kj-btn-ink w-full !py-3.5 text-[15px] active:scale-[0.98] disabled:opacity-40";
const btnGhost = "w-full rounded-full border border-line-strong bg-card py-3 text-sm font-bold hover:border-foreground/60 transition active:scale-[0.98]";
const field = "w-full rounded-[14px] bg-card border border-line-strong px-4 py-3 text-[15px] outline-none focus:border-foreground focus:ring-2 focus:ring-signal/60 transition";

function Spinner({ className = "w-5 h-5" }: { className?: string }) {
  return <span aria-hidden="true" className={`inline-block rounded-full border-2 border-signal border-t-transparent animate-spin shrink-0 ${className}`} />;
}

// ── DayTimeline ───────────────────────────────────────────────────────────────

function DayTimeline({ days, selectedDate }: { days: PlanDay[]; selectedDate: string | null }) {
  const [all, setAll] = useState(days.length <= 3);
  const dayDate = (n: number) => {
    if (!selectedDate) return null;
    const d = new Date(parseLocalDate(selectedDate).getTime() + (n - 1) * 86_400_000);
    return d.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" });
  };
  return (
    <>
      <ol className="tv-timeline">
        {days.map((day, i) => (
          <li key={day.day} className={`tv-day ${!all && i >= 3 ? "hidden print:block" : ""}`}>
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-display text-xl">Day {day.day}</h3>
              {dayDate(day.day) && <span className="text-sm text-muted-foreground tabular-nums">{dayDate(day.day)}</span>}
            </div>
            {day.title && !/^day \d+$/i.test(day.title.trim()) && <p className="font-semibold mt-0.5">{day.title}</p>}
            {day.activities.length > 0 && (
              <ul className="mt-3 space-y-2.5">
                {day.activities.map((a, j) => (
                  <li key={j} className="grid grid-cols-[3.25rem_1fr_auto] gap-3 text-[15px] leading-snug">
                    <span className="text-muted-foreground tabular-nums pt-px">{a.time || ""}</span>
                    <span>{a.title}</span>
                    {a.cost_per_person > 0 ? <span className="text-sm text-muted-foreground tabular-nums">{fmtNGN(a.cost_per_person)}</span> : <span />}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
      {!all && (
        <button type="button" onClick={() => setAll(true)} className="mt-4 inline-flex items-center gap-1.5 text-sm font-bold underline underline-offset-4 print:hidden">
          Show all {days.length} days <ChevronDown className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </>
  );
}

// ── PaymentSection ────────────────────────────────────────────────────────────

/**
 * "redirecting" means we're handing off to Paystack — not that anything has
 * been paid. "verifying" is the wait after coming back while we ask the server
 * what actually happened. Only "paid" is a confirmed payment.
 */
type PayState = "idle" | "form" | "loading" | "redirecting" | "verifying" | "paid" | "installment_paid" | "unconfirmed";

function PaymentSection({
  tripId, participantId, perPerson, justPaid, paymentsEnabled, selectedDate,
  installmentsEnabled, installmentMinMonths, installmentMaxMonths, installmentMinAmount,
}: {
  tripId: string; participantId: string; perPerson: number; justPaid: boolean; paymentsEnabled: boolean;
  selectedDate: string | null;
  installmentsEnabled: boolean; installmentMinMonths: number; installmentMaxMonths: number;
  installmentMinAmount: number | null;
}) {
  const [payState, setPayState] = useState<PayState>(justPaid ? "verifying" : "idle");
  const [email, setEmail]       = useState("");
  useEffect(() => { loadTraveller().then((d) => setEmail((v) => v || d.email)); }, []);
  const [error, setError]       = useState("");
  /**
   * Whether the server already holds an email for this person. They gave one
   * when they joined, so asking again at payment is asking twice for the same
   * thing. Assume not until the server says otherwise — the worst case is the
   * old behaviour, never a payment attempt with no address.
   */
  const [hasEmail, setHasEmail] = useState(false);

  // Installment plan state — null paymentPlan means "not asked yet".
  const [paymentPlan, setPaymentPlan]   = useState<"full" | "installment">("full");
  const [paidAmount, setPaidAmount]     = useState<number | null>(null);
  const [remaining, setRemaining]       = useState<number | null>(null);
  const [installmentMonths, setInstallmentMonths] = useState<number | null>(null);
  // Auto-pay: charge the saved card each month (opt-in, with notice before each charge).
  const [autopay, setAutopay]               = useState(false);
  const [autopayCard, setAutopayCard]       = useState<string | null>(null);
  const [autopayStopped, setAutopayStopped] = useState(false);
  const [autopayChoice, setAutopayChoice]   = useState(false);
  const [autopayBusy, setAutopayBusy]       = useState(false);
  const [showChooser, setShowChooser]   = useState(false);
  const [chooseMonths, setChooseMonths] = useState(installmentMinMonths);
  const [subscribeErr, setSubscribeErr] = useState("");
  const [subscribing, setSubscribing]   = useState(false);
  const [payInFull, setPayInFull]       = useState(false); // which charge the next redirect/form submit sends

  const { chooserMax, eligible: installmentEligible, longestPlan } = installmentQuote({
    perPerson, selectedDate, enabled: installmentsEnabled,
    minMonths: installmentMinMonths, maxMonths: installmentMaxMonths, minAmount: installmentMinAmount,
  });

  // Ask once on mount who this is. Doubles as recovery: if a payment landed
  // while the page was closed, this is where it gets picked up.
  useEffect(() => {
    let live = true;
    api.getMyPaymentStatus(tripId, participantId)
      .then((s) => {
        if (!live) return;
        setHasEmail(s.hasEmail);
        setPaymentPlan(s.paymentPlan);
        setPaidAmount(s.paidAmount);
        setRemaining(s.remaining);
        setInstallmentMonths(s.installmentMonths);
        setAutopay(!!s.autopay);
        setAutopayCard(s.autopayCard ?? null);
        setAutopayStopped(!!s.autopayStopped);
        if (s.paid) setPayState("paid");
      })
      .catch(() => { /* leave it to the pay flow to surface problems */ });
    return () => { live = false; };
  }, [tripId, participantId]);

  /**
   * Coming back from Paystack, ask the server whether the money actually
   * arrived. The webhook that marks someone paid can land a moment after the
   * browser redirect, so poll briefly rather than judging on the first answer.
   */
  useEffect(() => {
    if (payState !== "verifying") return;
    let live = true;
    let tries = 0;

    const check = async () => {
      try {
        const s = await api.getMyPaymentStatus(tripId, participantId);
        if (!live) return;
        if (s.paid) { setPayState("paid"); return; }
        // An installment payer never flips `paid` mid-plan — recordPayment
        // pushes nextDueAt ~30 days out the moment a charge lands, so seeing
        // it that far ahead is the signal this specific payment landed.
        if (s.paymentPlan === "installment" && s.nextDueAt && s.nextDueAt > Date.now() / 1000 + 25 * 24 * 60 * 60) {
          setPaidAmount(s.paidAmount);
          setRemaining(s.remaining);
          setInstallmentMonths(s.installmentMonths);
          setPayState("installment_paid");
          return;
        }
      } catch { /* keep trying — a blip shouldn't read as a failed payment */ }
      if (!live) return;
      // ~20s of grace for the webhook, then say so honestly.
      if (++tries >= 10) { setPayState("unconfirmed"); return; }
      setTimeout(check, 2000);
    };

    check();
    return () => { live = false; };
  }, [payState, tripId, participantId]);

  if (payState === "paid") {
    return (
      <div className="rounded-[18px] bg-google-green/10 p-4 flex items-center gap-3">
        <CheckCircle2 className="w-7 h-7 text-google-green shrink-0" aria-hidden="true" />
        <div>
          <div className="font-display text-lg text-google-green">Payment confirmed!</div>
          <p className="text-sm text-foreground/80 mt-0.5">You're all set. See you on the trip!</p>
        </div>
      </div>
    );
  }

  if (payState === "installment_paid") {
    return (
      <div className="rounded-[18px] bg-google-green/10 p-4 space-y-3">
        <div className="flex items-center gap-3">
          <CheckCircle2 className="w-7 h-7 text-google-green shrink-0" aria-hidden="true" />
          <div>
            <div className="font-display text-lg text-google-green">This month's payment is in!</div>
            <p className="text-sm text-foreground/80 mt-0.5">
              {autopay ? "Auto-pay will charge your card next month — we'll email you 3 days before." : "We'll remind you again next month."}
            </p>
          </div>
        </div>
        {paidAmount !== null && (
          <PlanProgress paid={paidAmount} total={perPerson} remaining={remaining} />
        )}
      </div>
    );
  }

  if (payState === "verifying" || payState === "redirecting") {
    return (
      <div className="rounded-[18px] bg-secondary p-4 flex items-center gap-3" role="status">
        <Spinner className="w-6 h-6" />
        <div>
          <div className="font-display text-lg">{payState === "verifying" ? "Checking your payment…" : "Taking you to Paystack…"}</div>
          <p className="text-sm text-muted-foreground mt-0.5">
            {payState === "verifying" ? "One moment — confirming with Paystack." : "Complete your payment on the next screen."}
          </p>
        </div>
      </div>
    );
  }

  if (payState === "unconfirmed") {
    return (
      <div className="rounded-[18px] bg-secondary p-4 space-y-3">
        <div>
          <div className="font-display text-lg">We haven't seen your payment yet</div>
          <p className="text-sm text-muted-foreground mt-0.5">
            If you completed it, this usually clears within a minute — refresh to check again.
            If something went wrong, you can try again.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => setPayState("verifying")} className={btnGhost}>Check again</button>
          <button onClick={() => setPayState("form")} className="kj-btn !py-3 text-sm">Try payment again</button>
        </div>
      </div>
    );
  }

  if (!paymentsEnabled) {
    return (
      <div className="rounded-[18px] bg-secondary p-4 text-sm">
        Online payments coming soon — the organiser will send payment details directly.
      </div>
    );
  }

  /**
   * We already have their email from joining, so go straight to paying. Only
   * someone who skipped the email field on join still sees a form. `full`
   * only ever matters for an installment payer settling the rest in one go.
   */
  function handlePayNow(full = false) {
    setPayInFull(full);
    if (hasEmail) {
      setPayState("redirecting");
      window.location.href = api.payLink(participantId, { full });
      return;
    }
    setPayState("form");
  }

  async function handlePay(e: React.FormEvent) {
    e.preventDefault();
    if (!email.includes("@")) { setError("Enter a valid email address."); return; }
    setPayState("loading");
    setError("");
    try {
      const { authorization_url } = await api.initPayment(tripId, { participantId, email: email.trim(), payInFull });
      setPayState("redirecting");
      window.location.href = authorization_url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment failed. Please try again.");
      setPayState("form");
    }
  }

  async function handleSubscribe() {
    setSubscribing(true);
    setSubscribeErr("");
    try {
      await api.subscribeInstallment(tripId, { participantId, months: chooseMonths, autopay: autopayChoice });
      setPaymentPlan("installment");
      setInstallmentMonths(chooseMonths);
      setAutopay(autopayChoice);
      setPaidAmount(0);
      setRemaining(perPerson);
      setShowChooser(false);
    } catch (err) {
      setSubscribeErr(err instanceof Error ? err.message : "Could not start the plan. Please try again.");
    } finally {
      setSubscribing(false);
    }
  }

  async function toggleAutopay(enabled: boolean) {
    setAutopayBusy(true);
    try {
      await api.setAutopay(tripId, participantId, enabled);
      setAutopay(enabled);
      setAutopayStopped(false);
      if (!enabled) setAutopayCard(null);
    } catch {
      /* leave it as it was; the button stays */
    } finally {
      setAutopayBusy(false);
    }
  }

  const installmentAmountPreview = Math.ceil(perPerson / chooseMonths);
  const belowMinAmount = installmentMinAmount != null && installmentAmountPreview < installmentMinAmount;
  const nextInstallmentAmount = remaining != null && installmentMonths
    ? Math.min(Math.ceil(perPerson / installmentMonths), remaining)
    : null;

  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="font-display text-lg leading-tight">
            {paymentPlan === "installment" ? "Your monthly plan" : "Pay your share"}
          </div>
          <div className="text-sm text-muted-foreground">Secure payment via Paystack</div>
        </div>
        <div className="text-right shrink-0">
          <div className="font-display text-2xl tabular-nums leading-none">
            {fmtNGN(paymentPlan === "installment" && nextInstallmentAmount != null ? nextInstallmentAmount : perPerson)}
          </div>
          <div className="text-xs text-muted-foreground mt-1">
            {paymentPlan === "installment" ? "next payment" : "per person"}
          </div>
        </div>
      </div>

      {/* Already on a plan — progress + next-payment actions */}
      {payState === "idle" && paymentPlan === "installment" && (
        <div className="space-y-3">
          <PlanProgress paid={paidAmount ?? 0} total={perPerson} remaining={remaining} months={installmentMonths} />
          <div className="rounded-[14px] bg-secondary px-4 py-3 text-sm flex items-center justify-between gap-3">
            <span>
              {!autopay
                ? "Auto-pay is off — we'll remind you each month."
                : autopayStopped
                  ? "Auto-pay stopped after your card was declined. Pay this month below, or turn it back on."
                  : autopayCard
                    ? <>Auto-pay is on · <span className="font-bold">{autopayCard}</span> is charged each month.</>
                    : "Auto-pay is on — pay this month by card and we'll use that card from next month."}
            </span>
            <button type="button" onClick={() => toggleAutopay(!autopay || autopayStopped)} disabled={autopayBusy}
              className="shrink-0 font-bold underline underline-offset-4">
              {autopayBusy ? "Saving…" : !autopay || autopayStopped ? "Turn on" : "Turn off"}
            </button>
          </div>
          <button onClick={() => handlePayNow(false)} className={btnPrimary}>
            Pay this month — {fmtNGN(nextInstallmentAmount ?? 0)} →
          </button>
          <button onClick={() => handlePayNow(true)} className="w-full text-center text-sm text-muted-foreground hover:text-foreground underline underline-offset-4 transition">
            Pay the rest in full instead — {fmtNGN(remaining ?? 0)}
          </button>
        </div>
      )}

      {/* Chooser — pick a plan instead of paying in full */}
      {payState === "idle" && paymentPlan === "full" && showChooser && (
        <div className="space-y-3">
          <div className="rounded-[18px] bg-secondary p-3 flex items-center justify-between gap-3">
            <button
              type="button" aria-label="Fewer months"
              onClick={() => setChooseMonths(m => Math.max(installmentMinMonths, m - 1))}
              className="w-11 h-11 rounded-full bg-card text-foreground text-xl grid place-items-center hover:bg-background active:scale-95 transition shrink-0"
            >−</button>
            <div className="text-center" aria-live="polite">
              <div className="font-display text-2xl tabular-nums leading-tight">{fmtNGN(installmentAmountPreview)}<span className="text-base text-muted-foreground">/month</span></div>
              <div className="text-sm text-muted-foreground tabular-nums">for {chooseMonths} {chooseMonths === 1 ? "month" : "months"}</div>
            </div>
            <button
              type="button" aria-label="More months"
              onClick={() => setChooseMonths(m => Math.min(chooserMax, m + 1))}
              className="w-11 h-11 rounded-full bg-card text-foreground text-xl grid place-items-center hover:bg-background active:scale-95 transition shrink-0"
            >+</button>
          </div>
          {belowMinAmount && (
            <p className="text-sm text-destructive text-center">
              That's below the {fmtNGN(installmentMinAmount!)}/month minimum for this trip — choose fewer months.
            </p>
          )}
          <label className="flex items-start gap-3 rounded-[14px] border border-line-strong px-3.5 py-3 text-sm cursor-pointer has-[:checked]:border-foreground">
            <input type="checkbox" checked={autopayChoice} onChange={e => setAutopayChoice(e.target.checked)} className="mt-1 w-4 h-4 accent-[hsl(var(--ink))] shrink-0" />
            <span className="text-muted-foreground">
              <span className="text-foreground font-bold">Pay automatically each month.</span> I authorise Karije to charge{" "}
              {fmtNGN(installmentAmountPreview)} to the card I pay with today, once a month, until my place is paid for.
              I'll get an email 3 days before each charge and can turn this off any time.
            </span>
          </label>
          {subscribeErr && <p className="text-sm text-destructive text-center">{subscribeErr}</p>}
          <div className="flex gap-2">
            <button onClick={handleSubscribe} disabled={subscribing || belowMinAmount} className={`${btnPrimary} flex-1`}>
              {subscribing ? "Starting…" : "Start this plan →"}
            </button>
            <button type="button" onClick={() => setShowChooser(false)} className="rounded-full border border-line-strong px-5 text-sm font-bold hover:border-foreground/60 transition">
              Back
            </button>
          </div>
        </div>
      )}

      {/* Plain idle — pay in full, or offer the monthly option */}
      {payState === "idle" && paymentPlan === "full" && !showChooser && (
        <div className="space-y-2">
          <button onClick={() => handlePayNow(false)} className={btnPrimary}>
            Pay in full — {fmtNGN(perPerson)} →
          </button>
          {installmentEligible && (
            <button onClick={() => { setChooseMonths(longestPlan); setShowChooser(true); }} className={btnGhost}>
              Pay monthly — from {fmtNGN(Math.ceil(perPerson / longestPlan))}/month →
            </button>
          )}
          {installmentsEnabled && !installmentEligible && (
            <p className="text-sm text-center text-muted-foreground">
              Monthly payments aren't available this close to the trip.
            </p>
          )}
        </div>
      )}

      {payState === "form" && (
        <form onSubmit={handlePay} className="space-y-2">
          <input
            type="email" autoFocus required
            value={email} onChange={e => setEmail(e.target.value)}
            placeholder="Your email (for payment receipt)"
            className={field}
          />
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" className={`${btnPrimary} flex-1`}>
              Pay {fmtNGN(payInFull ? (remaining ?? perPerson) : (nextInstallmentAmount ?? perPerson))} →
            </button>
            <button type="button" onClick={() => { setPayState("idle"); setError(""); }}
              className="rounded-full border border-line-strong px-5 text-sm font-bold hover:border-foreground/60 transition">
              Cancel
            </button>
          </div>
        </form>
      )}

      {payState === "loading" && (
        <div className="flex items-center justify-center py-3 gap-3 text-sm text-muted-foreground" role="status">
          <Spinner /> Opening secure payment…
        </div>
      )}
    </div>
  );
}

/** Paid so far against the whole share, for a monthly plan. */
function PlanProgress({ paid, total, remaining, months }: { paid: number; total: number; remaining: number | null; months?: number | null }) {
  const pct = total > 0 ? Math.min(100, (paid / total) * 100) : 0;
  return (
    <div className="rounded-[14px] bg-card/70 px-4 py-3">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span><span className="font-bold tabular-nums">{fmtNGN(paid)}</span> <span className="text-muted-foreground">of {fmtNGN(total)} paid</span></span>
        <span className="text-muted-foreground tabular-nums">
          {remaining !== null && remaining > 0 ? `${fmtNGN(remaining)} left` : months ? `${months} month plan` : ""}
        </span>
      </div>
      <div className="tv-bar mt-2" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
      {months && remaining !== null && remaining > 0 ? <div className="text-xs text-muted-foreground mt-1.5">{months} month plan</div> : null}
    </div>
  );
}

// ── JoinSection ───────────────────────────────────────────────────────────────

type JoinState = "idle" | "name-input" | "loading" | "joined" | "reminding" | "error";
/** What the page's other join buttons should offer. */
type JoinStatus = "open" | "unpaid" | "in" | "closed";

function JoinSection({
  tripId, initialCount, initialPaidCount, initialTotalCollected, initialNames,
  perPerson, squadSize, groupMin, paymentsEnabled, justPaid, selectedDate,
  installmentsEnabled, installmentMinMonths, installmentMaxMonths, installmentMinAmount,
  payFor, reservesPlaces, initialConfirmedCount, past, priceBlock, openSignal, onStatus, genderPrices, cancelled = false,
}: {
  /** The organiser cancelled it: nobody can join or pay, and Karije refunds whoever paid. */
  cancelled?: boolean;
  /** A trip with men's and women's prices: travellers choose when they join. */
  genderPrices?: { male: number; female: number } | null;
  /** The trip's date has passed: nobody new can join. */
  past: boolean;
  /** Joining reserves a place until the first payment confirms it. */
  reservesPlaces: boolean; initialConfirmedCount: number;
  /** A participant id from a reminder's pay link. */
  payFor: string | null;
  tripId: string; initialCount: number; initialPaidCount: number; initialTotalCollected: number;
  initialNames: (string | null)[]; perPerson: number; squadSize: number | null;
  groupMin: number | null; paymentsEnabled: boolean; justPaid: boolean;
  selectedDate: string | null;
  installmentsEnabled: boolean; installmentMinMonths: number; installmentMaxMonths: number;
  installmentMinAmount: number | null;
  /** The price, shown at the top of the card. */
  priceBlock: React.ReactNode;
  /** Bumped by the page's other "Join this trip" buttons: open the form. */
  openSignal: number;
  onStatus: (s: JoinStatus) => void;
}) {
  const storageKey = `msgo_pid_${tripId}`;
  const [count, setCount]             = useState(initialCount);
  const [paidCount, setPaidCount]     = useState(initialPaidCount);
  const [confirmedCount, setConfirmed] = useState(initialConfirmedCount);
  // This traveller's own place: confirmed by a payment, or reserved until a date.
  const [mine, setMine] = useState<{ confirmed: boolean; released: boolean; reservedUntil: number | null } | null>(null);
  const [totalCollected, setTotal]    = useState(initialTotalCollected);
  const [names, setNames]             = useState<(string | null)[]>(initialNames);
  const [participantId, setPid]       = useState<string | null>(() => {
    // A reminder's link names the traveller, so it works on a new phone too.
    if (payFor) { try { localStorage.setItem(storageKey, payFor); } catch { /* private mode */ } return payFor; }
    return localStorage.getItem(storageKey);
  });
  const [joinState, setJoinState]     = useState<JoinState>(participantId ? "joined" : "idle");
  const [nameInput, setNameInput]     = useState("");
  const [emailInput, setEmailInput]   = useState("");
  const [phoneInput, setPhoneInput]   = useState("");
  const [gender, setGender]           = useState<"male" | "female" | null>(null);
  const [error, setError]             = useState("");
  // Details we already have (account or this device): joining is one tap.
  const [known, setKnown]             = useState(false);
  const [editing, setEditing]         = useState(false);
  const [alreadyJoined, setAlreadyJoined] = useState(false);
  const { user } = useAuth();
  const signedIn = !!user;
  const pollRef                        = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let live = true;
    loadTraveller().then((d) => {
      if (!live) return;
      setNameInput((v) => v || d.name);
      setEmailInput((v) => v || d.email);
      setPhoneInput((v) => v || d.phone);
      setKnown(!!(d.name && d.email));
    });
    return () => { live = false; };
  }, []);

  // The sticky bar or the hero asked to join: open the form.
  useEffect(() => {
    if (openSignal > 0) setJoinState((s) => (s === "idle" ? "name-input" : s));
  }, [openSignal]);

  // Signed in on a phone that has never seen this trip: find their place.
  useEffect(() => {
    const token = session.get();
    if (participantId || !token) return;
    let live = true;
    api.getMyPlace(tripId, token).then(({ place }) => {
      if (!live || !place || place.status === "released") return;
      try { localStorage.setItem(storageKey, place.participantId); } catch { /* private mode */ }
      setPid(place.participantId);
      setJoinState("joined");
    }).catch(() => { /* not signed in any more, or offline */ });
    return () => { live = false; };
  }, [tripId, participantId, storageKey]);

  useEffect(() => {
    function poll() {
      pollRef.current = setTimeout(async () => {
        try {
          const data = await api.getParticipants(tripId);
          setCount(data.count);
          setPaidCount(data.paidCount);
          if (data.confirmedCount != null) setConfirmed(data.confirmedCount);
          setTotal(data.totalCollected);
          setNames(data.names);
        } catch { /* swallow */ }
        poll();
      }, 20_000);
    }
    poll();
    return () => { if (pollRef.current) clearTimeout(pollRef.current); };
  }, [tripId]);

  // Where this traveller's own place stands, on trips where it has to be paid for.
  useEffect(() => {
    if (!participantId || !reservesPlaces) { setMine(null); return; }
    let live = true;
    api.getMyPaymentStatus(tripId, participantId)
      .then((s) => { if (live) setMine({ confirmed: !!s.confirmed || s.paid, released: !!s.released, reservedUntil: s.reservedUntil ?? null }); })
      .catch(() => { /* the payment section surfaces problems */ });
    return () => { live = false; };
  }, [tripId, participantId, reservesPlaces, justPaid]);

  // Tell the page which join button to show elsewhere.
  useEffect(() => {
    const joined = joinState === "joined" || joinState === "reminding" || !!participantId;
    onStatus(
      cancelled ? "closed"
        : participantId && mine?.released ? "open"
        : joined ? (reservesPlaces && mine && !mine.confirmed ? "unpaid" : "in")
          : past ? "closed" : "open",
    );
  }, [joinState, participantId, mine, reservesPlaces, past, cancelled, onStatus]);

  /** Start again after a lapsed reservation. */
  function joinAgain() {
    try { localStorage.removeItem(storageKey); } catch { /* private mode */ }
    setPid(null);
    setMine(null);
    setJoinState("name-input");
  }

  /**
   * Claim a spot. `remindMe` is the "I'm in, not paying yet" path — we keep the
   * contact details so they get chased rather than quietly lost.
   */
  async function handleJoin(remindMe = false) {
    const phone = phoneInput.trim() ? normalisePhone(phoneInput) : null;
    if (phoneInput.trim() && !phone) { setError("That phone number doesn't look right."); return; }
    if (!nameInput.trim() || !emailInput.includes("@")) {
      setEditing(true);
      setJoinState("name-input");
      setError("Add your name and email — your receipt and trip updates go there.");
      return;
    }
    if (genderPrices && !gender) {
      setEditing(true);
      setJoinState("name-input");
      setError("Choose male or female: this trip has a different price for each.");
      return;
    }
    setJoinState("loading");
    setError("");
    setAlreadyJoined(false);
    try {
      const { count: newCount, participantId: pid, reservedUntil } = await api.joinPlan(tripId, {
        gender:   gender || undefined,
        name:     nameInput.trim()  || undefined,
        email:    emailInput.trim() || undefined,
        waNumber: phone || undefined,
        remindMe,
      });
      setCount(newCount);
      if (nameInput.trim()) setNames(prev => [...prev, nameInput.trim()]);
      rememberTraveller({ name: nameInput, email: emailInput, phone: phone || "" });
      localStorage.setItem(storageKey, pid);
      setPid(pid);
      if (reservesPlaces) setMine({ confirmed: false, released: false, reservedUntil: reservedUntil ?? null });
      setJoinState(remindMe ? "reminding" : "joined");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Something went wrong.";
      setAlreadyJoined(/already joined/i.test(msg));
      setError(msg);
      setEditing(true);
      setJoinState("name-input");
    }
  }

  const displayNames    = names.filter(Boolean) as string[];
  // Only paid places count towards the minimum on a trip that takes payment.
  const headcount       = reservesPlaces ? confirmedCount : count;
  const target          = squadSize ? perPerson * squadSize : 0;
  const progressPct     = target > 0 ? Math.min(100, (totalCollected / target) * 100) : 0;
  const allPaid         = squadSize && squadSize > 0 && paidCount >= squadSize;

  return (
    <section id="join" aria-labelledby="h-join" className="tv-panel tv-join p-5 lg:p-6 print:hidden scroll-mt-4">
      <h2 id="h-join" className="sr-only">Join and pay</h2>
      {priceBlock}

      {/* Who's going */}
      <div className="mt-5 pt-5 tv-sep">
        {allPaid && (
          <div className="rounded-[18px] bg-google-green/10 p-4 mb-4">
            <div className="font-display text-lg text-google-green">The whole squad paid!</div>
            <p className="text-sm mt-0.5">Trip is officially on. Pack your bags</p>
          </div>
        )}
        <div className="flex items-center gap-3">
          {displayNames.length > 0 && (
            <div className="flex -space-x-2 shrink-0">
              {displayNames.slice(0, 4).map((n, i) => <Avatar key={`${n}-${i}`} name={n} className="w-9 h-9 text-sm" />)}
              {displayNames.length > 4 && (
                <span aria-hidden="true" className="tv-avatar w-9 h-9 rounded-full bg-secondary grid place-items-center text-xs font-bold">+{displayNames.length - 4}</span>
              )}
            </div>
          )}
          <div className="min-w-0">
            <div className="font-display text-lg leading-tight">
              {count === 0
                ? "Be the first in!"
                : reservesPlaces
                  ? `${confirmedCount} confirmed`
                  : `${count} ${count === 1 ? "person" : "people"} already in`}
            </div>
            {reservesPlaces && count > confirmedCount ? (
              <p className="text-sm text-muted-foreground">
                + {count - confirmedCount} holding a place until they pay
              </p>
            ) : displayNames.length > 0 ? (
              <p className="text-sm text-muted-foreground truncate">
                {displayNames.slice(0, 6).join(", ")}
                {displayNames.length > 6 ? ` + ${displayNames.length - 6} more` : ""}
              </p>
            ) : null}
          </div>
        </div>
        {reservesPlaces && count > confirmedCount && displayNames.length > 0 && (
          <p className="text-sm text-muted-foreground mt-2 truncate">
            {displayNames.slice(0, 6).join(", ")}
            {displayNames.length > 6 ? ` + ${displayNames.length - 6} more` : ""}
          </p>
        )}

        {/* Minimum headcount — tells the squad whether this is actually
            happening, and gives them a reason to chase each other. */}
        {groupMin !== null && groupMin > 0 && (
          <div className="mt-4">
            <div className="tv-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, (headcount / groupMin) * 100)}%` }} /></div>
            <p className={`text-sm mt-2 ${headcount >= groupMin ? "text-google-green font-bold" : "text-muted-foreground"}`}>
              {headcount >= groupMin
                ? <span className="inline-flex items-center gap-1.5"><Check className="w-4 h-4" aria-hidden="true" /> Minimum reached — this trip is running</span>
                : `${groupMin - headcount} more ${groupMin - headcount === 1 ? "person" : "people"} needed for this to go ahead`}
            </p>
          </div>
        )}
        {(groupMin === null || groupMin <= 0) && squadSize && squadSize > 1 && count > 0 && (
          <div className="mt-4">
            <div className="tv-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, (count / squadSize) * 100)}%` }} /></div>
            <p className="text-sm mt-2 text-muted-foreground tabular-nums">{Math.min(count, squadSize)} of {squadSize} places taken</p>
          </div>
        )}

        {/* Payment progress — instalments count towards it too */}
        {(paidCount > 0 || totalCollected > 0) && !allPaid && (
          <p className="text-sm mt-3 tabular-nums">
            <span className="font-bold">{fmtNGN(totalCollected)} collected</span>
            {target > 0 && <span className="text-muted-foreground"> · {paidCount} / {squadSize || "?"} paid · Target: {fmtNGN(target)}</span>}
            <span className="sr-only">{Math.round(progressPct)}% of the target</span>
          </p>
        )}
      </div>

      {/* Join + pay */}
      <div className="mt-5">
      {cancelled ? (
        <div className="rounded-[18px] bg-secondary p-4" role="status">
          <div className="font-bold">This has been cancelled</div>
          <p className="text-sm mt-0.5">If you paid, Karije is refunding you and will email you when it's sent. <Link to="/start/explore" className="underline underline-offset-4">See what else is on</Link></p>
        </div>
      ) : participantId && mine?.released ? (
        <div className="space-y-3">
          <div className="rounded-[18px] bg-secondary p-4">
            <div className="font-bold">Your reservation expired</div>
            <p className="text-sm text-muted-foreground mt-0.5">Places on this trip are only held for a short time until the first payment. Join again to get a new place.</p>
          </div>
          <button onClick={joinAgain} className={btnPrimary}>Join again</button>
        </div>
      ) : (joinState === "joined" || participantId) ? (
        <div className="space-y-4">
          {reservesPlaces && mine && !mine.confirmed ? (
            <div className="rounded-[18px] bg-signal/25 px-4 py-3">
              <div className="font-bold">Your place is reserved</div>
              <p className="text-sm mt-0.5">
                Pay {installmentsEnabled ? "in full or your first instalment" : "your share"}
                {mine.reservedUntil ? ` by ${fmtUnixDate(mine.reservedUntil)}` : ""} to confirm it. Unpaid places are released.
              </p>
              {mine.reservedUntil && <ReservationClock until={mine.reservedUntil} />}
            </div>
          ) : (
            <div className="rounded-[18px] bg-google-green/10 px-4 py-3 flex items-center gap-2 text-google-green font-bold">
              <Check className="w-5 h-5" aria-hidden="true" /> {reservesPlaces ? "Your place is confirmed" : "You're in the squad!"}
            </div>
          )}
          <PaymentSection
            tripId={tripId} participantId={participantId!}
            perPerson={perPerson} justPaid={justPaid} paymentsEnabled={paymentsEnabled}
            selectedDate={selectedDate}
            installmentsEnabled={installmentsEnabled}
            installmentMinMonths={installmentMinMonths}
            installmentMaxMonths={installmentMaxMonths}
            installmentMinAmount={installmentMinAmount}
          />
          {!signedIn && <SaveToAccount tripId={tripId} email={emailInput} />}
        </div>
      ) : joinState === "reminding" ? (
        <div className="rounded-[18px] bg-secondary p-4 space-y-1">
          <div className="font-bold">You're on the list</div>
          <p className="text-sm text-muted-foreground">
            {reservesPlaces && mine?.reservedUntil
              ? `Your place is reserved until ${fmtUnixDate(mine.reservedUntil)}. We'll remind you — pay by then to keep it.`
              : "We'll message you a reminder before the squad locks it in. Pay whenever you're ready."}
          </p>
          <button onClick={() => setJoinState("joined")} className="text-sm font-bold underline underline-offset-4 pt-1">
            Actually, let me pay now →
          </button>
        </div>
      ) : joinState === "name-input" ? (
        <div className="space-y-3">
          {known && !editing ? (
            <div className="rounded-[18px] bg-secondary px-4 py-3 text-sm flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-muted-foreground">Joining as</div>
                <div className="font-bold truncate">{nameInput}</div>
                <div className="text-muted-foreground truncate">{emailInput}{phoneInput ? ` · ${phoneInput}` : ""}</div>
              </div>
              <button type="button" onClick={() => setEditing(true)} className="text-sm font-bold underline underline-offset-4 shrink-0">
                Change
              </button>
            </div>
          ) : (<>
          <input
            type="text" autoFocus value={nameInput}
            onChange={e => setNameInput(e.target.value)}
            placeholder="Your first name" maxLength={40} autoComplete="given-name"
            className={field}
          />
          <input
            type="email" inputMode="email" value={emailInput} autoComplete="email"
            onChange={e => setEmailInput(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") handleJoin(false); }}
            placeholder="Email — for your receipt"
            className={field}
          />
          <input
            type="tel" inputMode="tel" autoComplete="tel" value={phoneInput}
            onChange={e => { setPhoneInput(e.target.value); setError(""); }}
            onKeyDown={e => { if (e.key === "Enter") handleJoin(false); }}
            placeholder="Phone number — optional"
            className={field}
          />
          <p className="text-sm text-muted-foreground leading-relaxed">
            We use this to send your receipt and let you know if anything about the trip changes. We'll remember it for next time.
          </p>
          </>)}

          {genderPrices && (
            <div role="radiogroup" aria-label="Your price" className="grid grid-cols-2 gap-2">
              {(["male", "female"] as const).map(g => (
                <button key={g} type="button" role="radio" aria-checked={gender === g}
                  onClick={() => { setGender(g); setError(""); }}
                  className={`rounded-[18px] border-2 px-3 py-2.5 text-left transition ${gender === g ? "border-foreground bg-secondary" : "border-line-strong hover:border-foreground/60"}`}>
                  <span className="block text-sm font-bold">{g === "male" ? "Male" : "Female"}</span>
                  <span className="block text-sm tabular-nums">{fmtNGN(genderPrices[g])}</span>
                </button>
              ))}
            </div>
          )}

          <div className="flex gap-2">
            <button onClick={() => handleJoin(false)} className={`${btnPrimary} flex-1`}>
              I'm in!
            </button>
            <button onClick={() => setJoinState("idle")}
              className="rounded-full border border-line-strong px-5 text-sm font-bold hover:border-foreground/60 transition">
              Cancel
            </button>
          </div>

          {/* The honest second option — most people won't pay the moment they
              open a link from a group chat. */}
          <button onClick={() => handleJoin(true)} className="w-full text-sm text-muted-foreground hover:text-foreground underline underline-offset-4 transition py-1">
            Can't pay right now — remind me later
          </button>

          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}{" "}
              {alreadyJoined && (
                <Link to={`/login?next=${encodeURIComponent(`/plan/${tripId}`)}`} className="font-bold underline underline-offset-4">Sign in</Link>
              )}
            </p>
          )}
        </div>
      ) : joinState === "loading" ? (
        <div className="flex justify-center py-4" role="status" aria-label="Joining">
          <Spinner className="w-7 h-7" />
        </div>
      ) : past ? (
        <div className="rounded-[18px] bg-secondary p-4">
          <div className="font-bold">This trip has already happened</div>
          <p className="text-sm mt-0.5">
            <Link to="/start/explore" className="underline underline-offset-4">See trips coming up</Link>
          </p>
        </div>
      ) : (
        <button onClick={() => setJoinState("name-input")} className={`${btnPrimary} !py-4 !text-base`}>
          I'm in!
        </button>
      )}
      </div>

      {paymentsEnabled && !past && (
        <p className="mt-4 flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
          <Lock className="w-3.5 h-3.5" aria-hidden="true" /> Each person pays their own share, securely through Paystack
        </p>
      )}
    </section>
  );
}

/** Hours and minutes left on a reserved place, ticking each minute. */
function ReservationClock({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() / 1000), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const left = Math.max(0, until - now);
  if (left <= 0) return null;
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const d = Math.floor(h / 24);
  const text = d >= 2 ? `${d} days left to pay` : h >= 1 ? `${h} h ${m} min left to pay` : `${m} min left to pay`;
  return <p className="mt-2 font-display text-lg tabular-nums">{text}</p>;
}

// ── SaveToAccount ─────────────────────────────────────────────────────────────

/**
 * After joining without an account: one tap emails a sign-in link that brings
 * them back to this trip. Their place is already under that email, so signing
 * in puts it in "My trips" and on every device.
 */
function SaveToAccount({ tripId, email }: { tripId: string; email: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [addr, setAddr] = useState(email);
  useEffect(() => { setAddr((v) => v || email); }, [email]);
  async function send() {
    if (!addr.includes("@")) { setState("error"); return; }
    setState("sending");
    try {
      await api.sendMagicLink({ email: addr.trim(), redirect: `/plan/${tripId}` });
      setState("sent");
    } catch {
      setState("error");
    }
  }
  if (state === "sent") {
    return (
      <div className="rounded-[18px] bg-secondary px-4 py-3 text-sm">
        <div className="font-bold">Check your email</div>
        <p className="text-muted-foreground mt-0.5">Tap the link we sent to {addr} — this trip will be in your account, on any phone.</p>
      </div>
    );
  }
  return (
    <div className="rounded-[18px] bg-secondary px-4 py-4 text-sm space-y-3">
      <div>
        <div className="font-bold">Keep this trip in your account</div>
        <p className="text-muted-foreground mt-0.5">See your trips and payments on any phone, and skip typing your details next time. No password needed.</p>
      </div>
      {!email && (
        <input type="email" value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="Your email" aria-label="Your email" className={field} />
      )}
      <button type="button" onClick={send} disabled={state === "sending"} className={`${btnGhost} disabled:opacity-50`}>
        {state === "sending" ? "Sending…" : `Email me a sign-in link${email ? ` (${email})` : ""}`}
      </button>
      {state === "error" && <p className="text-sm text-destructive">Couldn't send that — check the email and try again.</p>}
    </div>
  );
}

// ── ShareSection ──────────────────────────────────────────────────────────────

function shareText(name: string | null, url: string, kind?: string | null) {
  return inviteMessage(name, url, kind);
}

function ShareSection({ tripId, name, kind }: { tripId: string; name: string | null; kind?: string | null }) {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/plan/${tripId}`;
  const waText = encodeURIComponent(shareText(name, url, kind));

  return (
    <div className="grid grid-cols-2 gap-2 print:hidden">
      <button
        onClick={() => { navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
        className={`rounded-full py-3 text-sm font-bold border transition active:scale-[0.98] ${
          copied ? "bg-google-green/10 text-google-green border-google-green/30" : "bg-card border-line-strong hover:border-foreground/60"
        }`}
      >
        {copied ? (<span className="inline-flex items-center gap-1"><Check className="w-4 h-4" aria-hidden="true" /> Link copied</span>) : "Copy link"}
      </button>
      <a
        href={`https://wa.me/?text=${waText}`}
        target="_blank" rel="noopener noreferrer"
        className="rounded-full py-3 text-sm font-bold text-center bg-[hsl(145_72%_27%)] text-white hover:brightness-105 active:scale-[0.98] transition"
      >
        Share on WhatsApp
      </a>
    </div>
  );
}

// ── Loading skeleton ──────────────────────────────────────────────────────────

function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-[18px] bg-secondary ${className}`} />;
}

function LoadingSkeleton() {
  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-14 space-y-4 lg:space-y-0" aria-label="Loading the trip" role="status">
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
      <Skeleton className="h-80 w-full" />
    </div>
  );
}

// ── Page sections ─────────────────────────────────────────────────────────────

function Section({ id, title, children, aside }: { id: string; title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="tv-section" data-reveal>
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={id} className="font-display text-[26px] lg:text-[32px] leading-tight">{title}</h2>
        {aside}
      </div>
      <div className="mt-4 lg:mt-5">{children}</div>
    </section>
  );
}

/** Who runs the trip, as a mark: their logo, else their initial in their colour. */
function OrganiserMark({ agency, className = "w-11 h-11" }: { agency: NonNullable<PublicPlanResponse["agency"]>; className?: string }) {
  const logo = imageUrl(agency.logoUrl);
  if (logo) return <img src={logo} alt="" className={`${className} rounded-full object-contain bg-white p-1 shrink-0`} />;
  return (
    <span aria-hidden="true" className={`${className} rounded-full grid place-items-center font-display text-lg shrink-0 text-white`}
      style={{ background: agency.color || "hsl(var(--ink))" }}>
      {agency.name.trim().slice(0, 1).toUpperCase()}
    </span>
  );
}

const waLink = (n: string) => `https://wa.me/${n.replace(/[^\d]/g, "").replace(/^0/, "234")}`;

// ── Main page ─────────────────────────────────────────────────────────────────

export default function PlanView() {
  const { tripId }      = useParams<{ tripId: string }>();
  const [searchParams]  = useSearchParams();
  const justPaid        = searchParams.get("paid") === "1";
  const payErr          = searchParams.get("payerr");
  const toClaim         = searchParams.get("claim") === "1";

  const [data, setData]     = useState<PublicPlanResponse | null>(null);
  const [loading, setLoad]  = useState(true);
  const [error, setError]   = useState<string | null>(null);
  const [claimed, setClaimed] = useState(false);

  /**
   * Landing here straight after signing up, on a trip made before there was an
   * account to put it in. Adopt it now, so planning first and registering
   * second doesn't cost someone the thing they just built.
   */
  const { user, getIdToken } = useAuth();
  useEffect(() => {
    if (!toClaim || !tripId || !user) return;
    let live = true;
    const token = getIdToken();
    if (!token) return;
    api.claimTrip(tripId, token)
      .then(() => { if (live) setClaimed(true); })
      .catch(() => { /* already someone else's, or offline — the plan still shows */ });
    return () => { live = false; };
  }, [toClaim, tripId, user, getIdToken]);

  // Offline: the last copy of this plan is kept on the phone, so the
  // itinerary still opens with no signal on the road.
  const [offline, setOffline] = useState<number | null>(null);
  const cacheKey = `karije_plan_cache_${tripId}`;
  const reload = useCallback(() => {
    if (!tripId) return;
    api.getPublicPlan(tripId)
      .then((d) => {
        setData(d); setOffline(null); setError(null);
        try { localStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), d })); } catch { /* storage full or private */ }
      })
      .catch((err) => {
        let cached: { at: number; d: PublicPlanResponse } | null = null;
        try { cached = JSON.parse(localStorage.getItem(cacheKey) || "null"); } catch { /* */ }
        if (cached?.d) { setData((cur) => cur || cached!.d); setOffline(cached.at); }
        else setError(err.message);
      })
      .finally(() => setLoad(false));
  }, [tripId, cacheKey]);

  useEffect(() => {
    if (!tripId) { setError("Invalid plan link."); setLoad(false); return; }
    reload();
  }, [tripId, reload]);

  useEffect(() => {
    const name = data?.curated?.name || data?.title || data?.destination;
    document.title = name ? `${name} Squad Trip · Karije` : "Squad Trip · Karije";
  }, [data]);

  // A trip page is a checkout: the site's quick-links bar steps aside for the pay bar.
  useEffect(() => {
    document.body.classList.add("tv-plan-page");
    return () => document.body.classList.remove("tv-plan-page");
  }, []);

  // Join state, shared with the sticky bar and the hero's button.
  const [joinStatus, setJoinStatus] = useState<JoinStatus>("open");
  const [openSignal, setOpenSignal] = useState(0);
  const [joinInView, setJoinInView] = useState(false);
  const goJoin = useCallback(() => {
    document.getElementById("join")?.scrollIntoView({ behavior: "smooth", block: "start" });
    setOpenSignal((n) => n + 1);
  }, []);
  useEffect(() => {
    const el = document.getElementById("join");
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setJoinInView(e.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, [data, loading]);

  // Sections rise in as they enter; with no script, or reduced motion, they simply show.
  useEffect(() => {
    if (!data || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]:not(.is-in)"));
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); } });
    }, { rootMargin: "0px 0px -8% 0px" });
    els.forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.top < window.innerHeight) el.classList.add("is-in");
      else { el.classList.add("tv-reveal"); io.observe(el); }
    });
    return () => io.disconnect();
  }, [data, offline]);

  const [shared, setShared] = useState(false);
  async function shareTrip() {
    if (!tripId) return;
    const url = `${window.location.origin}/plan/${tripId}`;
    try {
      if (navigator.share) { await navigator.share({ title: data ? tripTitle(data) : "Trip", text: shareText(data ? tripTitle(data) : null, url, noun) }); return; }
      await navigator.clipboard.writeText(url);
      setShared(true); setTimeout(() => setShared(false), 2000);
    } catch { /* closed the share sheet */ }
  }

  // A Karije listing set up as an event says "event" instead of "trip".
  const noun = (data?.kind || data?.curated?.kind) === "event" ? "event" : "trip";
  // Men's and women's prices: on a Karije listing or an organiser's own trip.
  const gp = data?.genderPrices || data?.curated?.genderPrices || null;
  const cb = data?.cost_breakdown;
  const quote = data && cb ? installmentQuote({
    perPerson: cb.per_person, selectedDate: data.selectedDate, enabled: data.installmentsEnabled,
    minMonths: data.installmentMinMonths, maxMonths: data.installmentMaxMonths, minAmount: data.installmentMinAmount,
  }) : null;
  const organiserName = data?.agency?.name || data?.organiserName || (data?.curated ? "Karije" : null);
  const where = data ? (data.curated
    ? data.curated.location
    : data.location
      ? (data.destination && !data.location.toLowerCase().includes(data.destination.toLowerCase()) ? `${data.location}, ${data.destination}` : data.location)
    : data.origin && data.destination && data.origin !== data.destination
      ? `${data.origin} to ${data.destination}`
      : data.destination) : null;

  // The price as the card and the sticky bar show it.
  const priceBlock = data && cb ? (
    <div>
      <div className="flex items-baseline gap-2 flex-wrap">
        {gp ? (
          <span className="font-display text-[28px] leading-tight tabular-nums">Men {fmtNGN(gp.male)} · Women {fmtNGN(gp.female)}</span>
        ) : (
          <>
            <span className="font-display text-[40px] leading-none tabular-nums">{fmtNGN(cb.per_person)}</span>
            <span className="text-muted-foreground">per person</span>
          </>
        )}
      </div>
      {data.currency && data.currency !== "NGN" && data.currencies && (
        <div className="text-sm mt-1.5">About <b>{money(fromNaira(cb.per_person, data.currency, data.currencies), data.currency)}</b>{data.paymentsEnabled ? ", charged in naira" : ""}</div>
      )}
      {quote?.monthlyFrom && data.paymentsEnabled && (
        <p className="mt-2 text-[15px]">or from <b className="tabular-nums">{fmtNGN(quote.monthlyFrom)}</b> a month, paid off before the trip</p>
      )}
      {data.payBy && <p className="text-sm text-muted-foreground mt-1.5">Pay by {fmtDate(data.payBy)}</p>}
      {/* An agency sells the trip at one price — the AI plan's
          transport/lodging split and squad total don't apply. */}
      {!data.agency && (cb.transport_total > 0 || cb.lodging_total > 0) && (
        <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
          <div><dt className="text-muted-foreground">Transport</dt><dd className="font-bold tabular-nums">{fmtNGN(cb.transport_total / Math.max(1, data.squadSize || 1))}/p</dd></div>
          <div><dt className="text-muted-foreground">Lodging</dt><dd className="font-bold tabular-nums">{fmtNGN(cb.lodging_total / Math.max(1, data.squadSize || 1))}/p</dd></div>
          {data.squadSize && <div><dt className="text-muted-foreground">Full squad total</dt><dd className="font-bold tabular-nums">{fmtNGN(cb.total)}</dd></div>}
        </dl>
      )}
    </div>
  ) : null;

  const showSticky = !!data && !!cb && !loading && (joinStatus === "open" || joinStatus === "unpaid") && !joinInView;

  return (
    <main className="min-h-screen bg-background print:bg-white print:min-h-0">
      {/* Print-only header */}
      <div className="hidden print:flex items-center gap-3 px-8 pt-6 pb-4 border-b border-border mb-4">
        <div className="font-display font-bold text-lg">Karije</div>
        <span className="text-muted-foreground">·</span>
        <div className="font-semibold">
          {data ? tripTitle(data) : ""} · Trip itinerary
        </div>
        {data?.selectedDate && (
          <span className="ml-auto text-sm text-muted-foreground">{fmtRange(data.selectedDate, data.days)}</span>
        )}
      </div>

      {/* The trip's photo, its name, who runs it and when */}
      <header className="tv-hero kj-dark print:hidden">
        {data && (
          <img
            src={placePhoto(data)}
            alt=""
            aria-hidden="true"
            className="tv-hero-img"
            onError={(e) => { e.currentTarget.style.display = "none"; }}
          />
        )}
        <div aria-hidden="true" className="tv-hero-scrim" />
        <div className="relative z-[1] mx-auto w-full max-w-[1200px] px-4 lg:px-8 pt-4 flex items-center justify-between gap-3">
          <KarijeLogo size="sm" />
          {data && (
            <button type="button" onClick={shareTrip} className="inline-flex items-center gap-2 rounded-full bg-ink/60 text-white px-4 py-2.5 text-sm font-bold hover:bg-ink/80 transition">
              {shared ? <Check className="w-4 h-4" aria-hidden="true" /> : <Share2 className="w-4 h-4" aria-hidden="true" />}
              {shared ? "Link copied" : "Share"}
            </button>
          )}
        </div>
        <div className="relative z-[1] mt-auto mx-auto w-full max-w-[1200px] px-4 lg:px-8 pb-8 lg:pb-14">
          {data ? (
            <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-14">
              <div className="tv-rise max-w-[44rem]">
                {data.agency ? (
                  <div className="flex items-center gap-3 flex-wrap">
                    <OrganiserMark agency={data.agency} />
                    <div className="leading-tight">
                      <div className="text-sm text-white/80">Organised by</div>
                      <div className="font-bold text-white">
                        {data.agency.handle
                          ? <Link to={`/o/${data.agency.handle}`} className="underline decoration-2 underline-offset-4 decoration-white/50 hover:decoration-white">{data.agency.name}</Link>
                          : data.agency.name}
                      </div>
                    </div>
                    {data.agency.waNumber && (
                      <a href={waLink(data.agency.waNumber)} target="_blank" rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-full bg-[hsl(145_72%_27%)] text-white px-3.5 py-2 text-sm font-bold hover:brightness-105 transition">
                        <MessageCircle className="w-4 h-4" aria-hidden="true" /> WhatsApp
                      </a>
                    )}
                  </div>
                ) : data.curated ? (
                  <p className="text-sm font-bold text-white/90">A Karije {noun}</p>
                ) : null}
                <h1 className="mt-4 text-white text-[clamp(2.6rem,9vw,5.75rem)] leading-[0.95] tracking-[-0.025em]">
                  {tripTitle(data)}
                </h1>
                {data.curated?.tagline && <p className="mt-4 text-lg lg:text-xl text-white/90 max-w-[34rem]">{data.curated.tagline}</p>}
                <p className="mt-4 text-[15px] lg:text-base text-white/90 font-semibold">
                  {[where, data.selectedDate ? fmtRange(data.selectedDate, data.days) : null, data.cancelled ? "Cancelled" : data.past ? `This ${noun} has happened` : null].filter(Boolean).join(" · ")}
                </p>
                {cb && (joinStatus === "open" || joinStatus === "unpaid") && (
                  <button type="button" onClick={goJoin} className="kj-btn mt-7 hidden lg:inline-flex !px-7 !py-4 text-base">
                    {joinStatus === "unpaid" ? "Pay to keep your place" : `Join this ${noun}`} <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          ) : !error ? (
            <div className="space-y-3" aria-hidden="true">
              <div className="h-14 w-2/3 rounded-[18px] bg-white/10 animate-pulse" />
              <div className="h-5 w-1/3 rounded-full bg-white/10 animate-pulse" />
            </div>
          ) : null}
        </div>
      </header>

      <div className="mx-auto max-w-[1200px] px-4 lg:px-8 pt-5 lg:pt-0 pb-28 lg:pb-24 print:max-w-full print:px-8 print:pb-8">
        <div className="space-y-3 empty:hidden lg:pt-6">
          {/* Adopted on arrival from sign-up — say so, or it looks like nothing happened */}
          {claimed && (
            <div className="rounded-[18px] bg-signal/25 px-5 py-4 print:hidden">
              <div className="font-display text-lg">Saved to your plans</div>
              <p className="text-sm">
                This trip is yours now — find it any time in{" "}
                <Link to="/my-plans?tab=trips" className="underline font-bold">My Plans</Link>.
              </p>
            </div>
          )}

          {/* Couldn't start a payment from a pay link */}
          {payErr && !justPaid && (
            <div role="alert" className="rounded-[18px] bg-destructive/10 px-5 py-4 print:hidden">
              <div className="font-display text-lg text-destructive">We couldn't open the payment page</div>
              <p className="text-sm mt-0.5">
                {payErr === "email" ? "We need your email for the receipt — add it below and pay from there."
                  : payErr === "amount" ? "This trip has no price set yet. Ask the organiser, then try again."
                  : payErr === "nopay" ? "This trip isn't paid through Karije — the organiser will tell you how to pay."
                  : "Nothing was charged. Please try again in a minute; if it keeps happening, email hello@karije.com."}
              </p>
            </div>
          )}

          {/* Payment success banner */}
          {justPaid && (
            <div className="rounded-[18px] bg-google-green/10 px-5 py-4 flex items-center gap-3 print:hidden">
              <CheckCircle2 className="w-6 h-6 text-google-green shrink-0" aria-hidden="true" />
              <div>
                <div className="font-display text-lg text-google-green">Payment confirmed!</div>
                <p className="text-sm">You're all set. See you on the trip!</p>
              </div>
            </div>
          )}

          {offline && (
            <div role="status" className="rounded-[18px] bg-secondary px-4 py-3 text-sm print:hidden">
              You're offline. This is the copy saved on this phone on {new Date(offline).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.
            </div>
          )}
        </div>

        {loading && <div className="pt-6"><LoadingSkeleton /></div>}

        {error && !loading && (
          <div className="py-16 text-center">
            <h1 className="font-display text-3xl mb-2">Plan not available</h1>
            <p className="text-muted-foreground max-w-xs mx-auto">{error}</p>
            <Link to="/" className="kj-btn mt-6">Plan your own trip</Link>
          </div>
        )}

        {data && !loading && (
          <div className="flex flex-col gap-10 lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-14 lg:gap-y-0 print:block">
            {/* The facts at a glance */}
            <dl className="tv-facts lg:col-start-1 lg:row-start-1 lg:mt-8 print:hidden">
              {data.selectedDate && (
                <div><dt>When</dt><dd>{fmtRange(data.selectedDate, data.days)}</dd></div>
              )}
              {data.days ? <div><dt>Length</dt><dd>{data.days} day{data.days === 1 ? "" : "s"}</dd></div> : null}
              {data.squadSize ? <div><dt>Group</dt><dd>Up to {data.squadSize} people</dd></div> : null}
              {data.selectedDate
                ? <div><dt>Countdown</dt><dd>{countdownText(data.selectedDate)}</dd></div>
                : organiserName ? <div><dt>Run by</dt><dd>{organiserName}</dd></div> : null}
            </dl>

            {/* Joining and paying. Sticky on desktop and lifted over the
                photo, so the thing a traveller came to do never scrolls away. */}
            <aside className="tv-aside space-y-4 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:self-start lg:sticky lg:top-6 print:hidden">
              {/* A friend trip Karije is booking: friends buy their places from Karije. */}
              {data.managed && (
                <div className="tv-panel p-5">
                  <div className="font-display text-lg">Booked and run by Karije</div>
                  <p className="text-sm mt-1.5">
                    Karije is booking this trip. Your place is <strong>{fmtNGN(data.managed.price)}</strong>, paid to Karije
                    {data.managed.payBy ? <> by <strong>{fmtDate(data.managed.payBy)}</strong></> : null}.
                    You're buying it from Karije under our <Link to="/terms" className="underline underline-offset-4">terms</Link>, so refunds and changes come to us.
                  </p>
                </div>
              )}

              {tripId && cb && (
                <JoinSection
                  tripId={tripId}
                  initialCount={data.participantCount}
                  initialPaidCount={data.paidCount}
                  initialTotalCollected={data.totalCollected}
                  initialNames={data.participants.map(p => p.name)}
                  perPerson={cb.per_person}
                  squadSize={data.squadSize}
                  groupMin={data.groupMin}
                  paymentsEnabled={data.paymentsEnabled}
                  justPaid={justPaid}
                  selectedDate={data.selectedDate}
                  installmentsEnabled={data.installmentsEnabled}
                  installmentMinMonths={data.installmentMinMonths}
                  installmentMaxMonths={data.installmentMaxMonths}
                  installmentMinAmount={data.installmentMinAmount}
                  payFor={searchParams.get("p")}
                  reservesPlaces={!!data.reservesPlaces}
                  initialConfirmedCount={data.confirmedCount ?? data.paidCount}
                  past={!!data.past}
                  cancelled={!!data.cancelled}
                  priceBlock={priceBlock}
                  openSignal={openSignal}
                  onStatus={setJoinStatus}
                  genderPrices={gp || null}
                />
              )}

              {/* An agency's sign-up questions and discount codes, once you've joined */}
              {tripId && !data.past && data.agentId && <SignupExtras tripId={tripId} form={data.form || null} paymentsEnabled={data.paymentsEnabled} />}

              {/* The organiser's own controls — renders nothing for anyone else */}
              {/* "How should this trip work?" (Free / Reminders / Karije books it) is hidden for now:
                  every trip is free and Karije sends the payment reminders itself. It still shows on a
                  trip that already asked Karije to book it, so its organiser can accept Karije's price. */}
              {tripId && user && <TripCollectionPanel tripId={tripId} onlyBooking />}

              {/* Share + print */}
              <div className="tv-panel p-5 space-y-3">
                <h2 className="font-display text-lg">Share with the squad</h2>
                <ShareSection tripId={tripId!} name={tripTitle(data)} kind={noun} />
                <button
                  onClick={() => window.print()}
                  className="w-full rounded-full py-3 text-sm font-bold bg-secondary hover:bg-secondary/70 active:scale-[0.98] transition inline-flex items-center justify-center gap-2"
                >
                  <Printer className="w-4 h-4" aria-hidden="true" /> Print / Save as PDF
                </button>
              </div>
            </aside>

            {/* The trip itself — what they're being invited to */}
            <div className="space-y-14 lg:space-y-20 lg:col-start-1 lg:row-start-2 lg:pt-14 print:space-y-6">
              {data.highlights?.length > 0 && (
                <Section id="h-highlights" title="Why go">
                  <ul className={`grid gap-3 ${data.highlights.length % 3 === 0 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
                    {data.highlights.map((h, i) => (
                      <li key={i} className="tv-soft p-4 text-[17px] leading-snug font-semibold">{h}</li>
                    ))}
                  </ul>
                </Section>
              )}

              {data.included?.length > 0 && (
                <Section id="h-included" title="What's included">
                  <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
                    {data.included.map((item, i) => (
                      <li key={i} className="flex items-start gap-3 text-[16px] leading-snug">
                        <Check className="w-5 h-5 mt-0.5 shrink-0" strokeWidth={2.75} aria-hidden="true" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </Section>
              )}

              {/* Transport + hotel — from a planned friend trip */}
              {(data.transport || data.hotel) && (
                <Section id="h-getting" title="Travel and stay">
                  <div className="grid gap-3 sm:grid-cols-2">
                    {data.transport && (
                      <div className="tv-panel p-4 flex gap-4 items-center">
                        {data.transport.logo
                          ? <img src={data.transport.logo} alt="" className="w-16 h-16 rounded-[14px] object-contain bg-white shrink-0 print:hidden" />
                          : null}
                        <div className="min-w-0">
                          <div className="text-sm text-muted-foreground">Transport</div>
                          <div className="font-display text-lg leading-tight truncate">{data.transport.operator}</div>
                          {(data.transport.depart_time || data.transport.arrive_time) && (
                            <div className="text-sm text-muted-foreground truncate">
                              {data.transport.depart_time && `Departs ${data.transport.depart_time}`}
                              {data.transport.depart_time && data.transport.arrive_time && " · "}
                              {data.transport.arrive_time && `Arrives ${data.transport.arrive_time}`}
                            </div>
                          )}
                          <div className="font-bold tabular-nums mt-1">{fmtNGN(data.transport.price_per_person)}</div>
                        </div>
                      </div>
                    )}
                    {data.hotel && (
                      <div className="tv-panel p-4 flex gap-4 items-center">
                        {data.hotel.imageUrl && (
                          <img src={imageUrl(data.hotel.imageUrl) || data.hotel.imageUrl} alt="" className="w-16 h-16 rounded-[14px] object-cover shrink-0 print:hidden"
                            onError={(e) => { e.currentTarget.style.display = "none"; }} />
                        )}
                        <div className="min-w-0">
                          <div className="text-sm text-muted-foreground">Accommodation</div>
                          <div className="font-display text-lg leading-tight truncate">{data.hotel.name}</div>
                          <div className="text-sm text-muted-foreground truncate">
                            {data.hotel.area}{data.hotel.rating ? ` · rated ${data.hotel.rating.toFixed(1)}` : ""}
                          </div>
                          <div className="font-bold tabular-nums mt-1">{fmtNGN(data.hotel.price_per_night)} <span className="font-normal text-muted-foreground text-sm">a night</span></div>
                        </div>
                      </div>
                    )}
                  </div>
                </Section>
              )}

              {data.days_plan?.length > 0 && (
                <Section id="h-plan" title="Day by day">
                  <DayTimeline days={data.days_plan} selectedDate={data.selectedDate} />
                </Section>
              )}

              {data.paymentsEnabled && cb && !data.past && !data.cancelled && (
                <Section id="h-paying" title="How paying works">
                  <dl className="tv-paying">
                    {quote?.eligible ? (
                      <div>
                        <dt>Pay in full, or small small</dt>
                        <dd>{fmtNGN(cb.per_person)} at once, or monthly from {fmtNGN(quote.monthlyFrom!)} over up to {quote.longestPlan} months. Every plan is paid off before the trip.</dd>
                      </div>
                    ) : (
                      <div>
                        <dt>One price, paid once</dt>
                        <dd>{fmtNGN(cb.per_person)} per person, paid on this page. No hidden fees on top.</dd>
                      </div>
                    )}
                    {data.reservesPlaces && (
                      <div>
                        <dt>Your place is held for {data.reservationHours ?? 24} hours</dt>
                        <dd>Joining reserves your place. Your first payment confirms it; unpaid places go back to the group.</dd>
                      </div>
                    )}
                    <div>
                      <dt>Everyone pays their own share</dt>
                      <dd>Nobody has to collect money for the group. Each person joins and pays here, and the organiser sees who's in.</dd>
                    </div>
                    <div>
                      <dt>Paid securely through Paystack</dt>
                      <dd>Card, bank transfer or USSD. You get a receipt by email straight away.</dd>
                    </div>
                  </dl>
                </Section>
              )}

              {/* Who runs it — the trust a stranger's link needs */}
              {data.agency && (
                <Section id="h-organiser" title="Your organiser">
                  <div className="tv-soft p-5 flex flex-col sm:flex-row sm:items-center gap-4">
                    <OrganiserMark agency={data.agency} className="w-14 h-14" />
                    <div className="flex-1 min-w-0">
                      <div className="font-display text-xl">{data.agency.name}</div>
                      <p className="text-[15px] mt-0.5">{data.agency.tagline || "Runs this trip and takes bookings and payments through Karije."}</p>
                    </div>
                    {data.agency.waNumber && (
                      <a href={waLink(data.agency.waNumber)} target="_blank" rel="noreferrer"
                        className="kj-btn-ink !py-3 text-sm shrink-0 print:hidden">
                        <MessageCircle className="w-4 h-4" aria-hidden="true" /> Ask a question
                      </a>
                    )}
                  </div>
                </Section>
              )}

              {/* Planning together: group chat, polls, split costs, comments, co-editing */}
              {tripId && !offline && (
                <div data-reveal>
                  <PlanTogether tripId={tripId} days={data.days_plan || []} version={data.planVersion ?? 0} past={!!data.past} onPlanChanged={reload} />
                </div>
              )}

              {/* Ratings: open to read; only people who went can write one */}
              {data.experienceId && <ReviewsBlock kind="experience" id={data.experienceId} title="What people say about this trip" />}
              {data.agentId && <ReviewsBlock kind="agency" id={data.agentId} title={`Reviews of ${data.agency?.name || "this agency"}`} />}
              {!data.experienceId && !data.agentId && tripId && data.past && <ReviewsBlock kind="trip" id={tripId} title="How did it go?" />}

              {/* For the organiser among the travellers */}
              <div className="tv-ink-band kj-dark print:hidden" data-reveal>
                <div>
                  <h2 className="font-display text-[26px] lg:text-[32px] leading-tight text-white">Run trips of your own?</h2>
                  <p className="mt-2 text-white/85 max-w-[30rem]">Take bookings and payments like this page does. Free to list; Karije keeps 2% of what you're paid out, never more than ₦30,000 a month.</p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Link to="/pro" className="kj-btn">List a trip free <ArrowRight className="w-4 h-4" aria-hidden="true" /></Link>
                  <Link to="/start" className="inline-flex items-center rounded-full border border-white/40 text-white px-5 py-3 text-sm font-bold hover:border-white transition">Plan a trip with AI</Link>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* The thumb-reach action on a phone: price and the next step, always there */}
      {data && cb && (
        <div className="tv-sticky lg:hidden print:hidden" data-hidden={!showSticky} aria-hidden={!showSticky}>
          <div className="mx-3 mb-[max(0.75rem,env(safe-area-inset-bottom))] rounded-[22px] bg-ink text-white pl-5 pr-2 py-2 flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className={`font-display leading-tight tabular-nums ${gp ? "text-base" : "text-xl"}`}>
                {gp ? `M ${fmtNGN(gp.male)} · W ${fmtNGN(gp.female)}` : fmtNGN(cb.per_person)}
              </div>
              <div className="text-xs text-white/75 truncate">
                {quote?.monthlyFrom && data.paymentsEnabled ? `per person · or ${fmtNGN(quote.monthlyFrom)}/month` : "per person"}
              </div>
            </div>
            <button type="button" onClick={goJoin} tabIndex={showSticky ? 0 : -1} className="kj-btn !py-3.5 !px-5 text-[15px] shrink-0">
              {joinStatus === "unpaid" ? "Pay now" : `Join this ${noun}`}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

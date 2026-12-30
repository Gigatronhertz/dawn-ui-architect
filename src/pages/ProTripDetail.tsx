import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, Copy, Download, Printer, MessageCircle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { api, imageUrl, session, type AgencySquadMember, type AgencyTripDetail, type ProPayout } from "@/lib/api";
import ProShell from "@/components/ProShell";
import ProTripTools from "@/components/trip/ProTripTools";
import { Premium, PREMIUM_LOCKED } from "@/lib/premium";
import { Cover, Initials, MoneyBar, MoneyStrip, Panel, PlacesKey, PlacesStrip, Pill, Spinner } from "@/components/pro/kit";
import { feeSentence, fmtDate, fmtDateTime, fmtNGN, fmtTripDate, moneySplit, timeLeft, useFeePercent, type Places } from "@/lib/organiser";

/**
 * One organiser trip: who booked, who paid, and who still needs chasing,
 * with the money beside it. The trip's settings (price, monthly payments,
 * cover photo, listing) sit below, then the selling tools.
 *
 * Every contact detail a traveller gave is shown — email and phone, never one
 * or the other. Paid rows carry the amount, the moment it landed and the
 * Paystack reference, so a payment can be matched against a statement.
 */

/** Digits only — what wa.me expects, and what tel: is happiest with. */
const waDigits = (n: string) => n.replace(/[^\d]/g, "");

type Tab = "all" | "paid" | "pending";

/** The trip's ledger position; the server adds Karije's fee to it. */
type TripMoney = NonNullable<AgencyTripDetail["money"]> & { karijeFee?: number; feePercent?: number; readyToDisburse?: boolean };

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => { navigator.clipboard?.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
      aria-label={`Copy ${label}`}
      className="w-7 h-7 grid place-items-center rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary shrink-0"
    >
      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

function statusOf(m: AgencySquadMember): { label: string; tone: "good" | "signal" | "warn" | "neutral" | "bad" } {
  if (m.paid) return { label: "Paid", tone: "good" };
  if (m.status === "confirmed") return { label: m.paymentPlan === "installment" ? `Paying monthly${m.installmentMonths ? ` · ${m.installmentMonths} mo` : ""}` : "Part paid", tone: "signal" };
  if (m.status === "released") return { label: "Released", tone: "neutral" };
  if (m.status === "reserved" && m.reservedUntil) return { label: `Held, released ${timeLeft(m.reservedUntil)}`, tone: "warn" };
  return { label: "Not paid", tone: "warn" };
}

/** One traveller, with everything they gave us. */
function TravellerRow({ m, perPerson, onRemind, sending }: {
  m: AgencySquadMember; perPerson: number; onRemind: () => void; sending: boolean;
}) {
  const st = statusOf(m);
  const total = m.amount ?? perPerson;
  const paidSoFar = m.paid ? total : (m.paidAmount ?? 0);
  return (
    <li className={`px-4 sm:px-5 py-4 grid grid-cols-[36px,minmax(0,1fr)] sm:grid-cols-[36px,minmax(0,1fr),auto] gap-x-3 gap-y-2 items-start ${m.status === "released" ? "opacity-70" : ""}`}>
      <Initials name={m.name || "?"} />
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[15px] font-bold">{m.name || "Unnamed traveller"}</span>
          <Pill tone={st.tone}>{st.label}</Pill>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-muted-foreground">
          {m.email && (
            <span className="inline-flex items-center gap-1 min-w-0 max-w-full">
              <a href={`mailto:${m.email}`} className="truncate hover:text-foreground hover:underline">{m.email}</a>
              <CopyButton value={m.email} label="email" />
            </span>
          )}
          {m.waNumber && (
            <span className="inline-flex items-center gap-1">
              <a href={`tel:${waDigits(m.waNumber)}`} className="hover:text-foreground hover:underline tabular-nums">{m.waNumber}</a>
              <CopyButton value={m.waNumber} label="phone" />
              <a href={`https://wa.me/${waDigits(m.waNumber)}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${m.name || "traveller"}`} className="w-7 h-7 grid place-items-center rounded-md hover:text-foreground hover:bg-secondary">
                <MessageCircle className="w-3.5 h-3.5" />
              </a>
            </span>
          )}
          {!m.email && !m.waNumber && <span>No contact details given</span>}
        </div>
        {/* Money and the chase history, on the phone under the name. */}
        <div className="mt-1.5 text-[13px] text-muted-foreground sm:hidden tabular-nums">
          <b className="text-foreground">{fmtNGN(paidSoFar)}</b> of {fmtNGN(total)}
          {m.paid ? ` · ${fmtDateTime(m.paidAt)}` : m.remindersSent > 0 ? ` · chased ${m.remindersSent}×` : " · not chased yet"}
        </div>
        {m.paid && m.reference && (
          <div className="mt-0.5 text-xs text-muted-foreground truncate" title={m.reference}>Ref {m.reference}</div>
        )}
        {!m.paid && m.status !== "released" && (
          <button onClick={onRemind} disabled={sending} className="kp-btn-ghost kp-btn-sm mt-2.5 sm:hidden">
            {sending ? "Sending…" : "Remind"}
          </button>
        )}
      </div>
      <div className="hidden sm:flex items-start gap-4">
        <div className="text-right tabular-nums min-w-[9rem]">
          <div className="text-[15px] font-bold">{fmtNGN(paidSoFar)} <span className="font-normal text-muted-foreground text-[13px]">of {fmtNGN(total)}</span></div>
          <div className="text-[13px] text-muted-foreground">
            {m.paid ? fmtDateTime(m.paidAt)
              : m.nextDueAt ? `Next due ${fmtDate(m.nextDueAt)}`
              : m.remindersSent > 0 ? `Chased ${m.remindersSent}× · ${fmtDate(m.lastRemindedAt)}`
              : `Booked ${fmtDate(m.joinedAt)}`}
          </div>
        </div>
        <div className="w-[84px] flex justify-end">
          {!m.paid && m.status !== "released" && (
            <button onClick={onRemind} disabled={sending} className="kp-btn-ghost kp-btn-sm">
              {sending ? <Spinner className="w-3.5 h-3.5" /> : "Remind"}
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

function Switch({ on, onClick, disabled, label }: { on: boolean; onClick: () => void; disabled?: boolean; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onClick} disabled={disabled} className="kp-switch" />;
}

export default function ProTripDetail() {
  const { tripId } = useParams<{ tripId: string }>();
  const { user, loading, getIdToken } = useAuth();
  const navigate = useNavigate();
  const feePercentDefault = useFeePercent();

  const [data, setData]       = useState<AgencyTripDetail | null>(null);
  const [busy, setBusy]       = useState(true);
  const [err, setErr]         = useState("");
  const [note, setNote]       = useState("");
  const [sending, setSending] = useState<string | null>(null);
  const [copied, setCopied]   = useState(false);
  const [tab, setTab]         = useState<Tab>("all");
  const [exporting, setExporting] = useState(false);
  const [completedBusy, setCompletedBusy] = useState(false);
  const [listedBusy, setListedBusy] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverErr, setCoverErr]   = useState("");
  const [payouts, setPayouts] = useState<ProPayout[] | null>(null);

  const [instBusy, setInstBusy]         = useState(false);
  const [priceInput, setPriceInput]       = useState("");
  const [includedInput, setIncludedInput] = useState("");
  const [payByInput, setPayByInput]       = useState("");
  const [holdHours, setHoldHours]         = useState("24");
  const [priceBusy, setPriceBusy]         = useState(false);
  const [priceNote, setPriceNote]         = useState("");
  const [instNote, setInstNote]           = useState("");
  const [instMinMonths, setInstMinMonths] = useState("2");
  const [instMaxMonths, setInstMaxMonths] = useState("12");
  const [instMinAmount, setInstMinAmount] = useState("");

  const shareUrl = `${window.location.origin}/plan/${tripId}`;

  async function uploadCover(file: File | undefined) {
    if (!file || !tripId) return;
    setCoverBusy(true);
    setCoverErr("");
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      await api.uploadTripCover(tripId, file, token);
      await load();
    } catch (e) {
      setCoverErr(e instanceof Error ? e.message : "Could not upload the cover photo.");
    } finally {
      setCoverBusy(false);
    }
  }

  const load = useCallback(async () => {
    const token = session.get();
    if (!token) { navigate("/pro/login", { replace: true }); return; }
    try {
      setData(await api.getAgencyTrip(tripId!, token));
      setErr("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load this trip.");
    } finally {
      setBusy(false);
    }
  }, [tripId, navigate]);

  useEffect(() => {
    if (loading) return;
    if (!user) { navigate("/pro/login", { replace: true }); return; }
    load();
  }, [user, loading, load, navigate]);

  // Payout history for this trip (read-only; Karije records payouts).
  useEffect(() => {
    if (loading || !user || PREMIUM_LOCKED || !tripId) return;
    const token = session.get();
    if (!token) return;
    api.getProMoneyTrip(tripId, token).then(d => setPayouts(d.payouts)).catch(() => setPayouts(null));
  }, [tripId, user, loading]);

  useEffect(() => {
    const name = data?.trip.title || data?.trip.city;
    document.title = name ? `${name} · Karije for organisers` : "Trip · Karije for organisers";
  }, [data]);

  // Arriving from "Add photo" on the overview: go to the settings below.
  useEffect(() => {
    if (data && window.location.hash === "#settings") {
      document.getElementById("settings")?.scrollIntoView({ block: "start" });
    }
  }, [data]);

  // Re-seed the editable fields whenever fresh data lands, so they show what's stored.
  useEffect(() => {
    if (!data) return;
    setInstMinMonths(String(data.trip.installmentMinMonths));
    setInstMaxMonths(String(data.trip.installmentMaxMonths));
    setInstMinAmount(data.trip.installmentMinAmount ? String(data.trip.installmentMinAmount) : "");
    setPriceInput(String(data.trip.pricePerPerson || ""));
    setIncludedInput((data.trip.included || []).join("\n"));
    setPayByInput(data.trip.payBy || "");
    setHoldHours(String(data.trip.reservationHours ?? 24));
  }, [data]);

  async function savePrice() {
    if (!data) return;
    const price = Math.round(Number(priceInput));
    if (!Number.isFinite(price) || price <= 0) { setPriceNote("Set a price per person above zero."); return; }
    setPriceBusy(true);
    setPriceNote("");
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      await api.updateAgencyTrip(tripId!, {
        // Leave the price out once it's locked, so the rest still saves.
        ...(data.trip.priceLocked ? {} : { pricePerPerson: price }),
        included: includedInput.split("\n").map(l => l.trim()).filter(Boolean),
        payBy: payByInput || null,
        reservationHours: Number(holdHours),
      }, token);
      setPriceNote("Saved.");
      await load();
    } catch (e) {
      setPriceNote(e instanceof Error ? e.message : "Could not save the price.");
    } finally {
      setPriceBusy(false);
    }
  }

  async function toggleInstallments() {
    if (!data) return;
    const next = !data.trip.installmentsEnabled;
    setInstBusy(true);
    setInstNote("");
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      await api.updateAgencyTrip(tripId!, { installmentsEnabled: next }, token);
      setInstNote(next ? "Monthly payments are on for this trip." : "Monthly payments are off.");
      await load();
    } catch (e) {
      setInstNote(e instanceof Error ? e.message : "Could not update the trip.");
    } finally {
      setInstBusy(false);
    }
  }

  async function saveInstallmentSettings() {
    if (!data) return;
    setInstBusy(true);
    setInstNote("");
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      const minMonths = Math.max(2, Math.round(Number(instMinMonths)) || 2);
      const maxMonths = Math.max(minMonths, Math.round(Number(instMaxMonths)) || 12);
      await api.updateAgencyTrip(tripId!, {
        installmentMinMonths: minMonths,
        installmentMaxMonths: maxMonths,
        installmentMinAmount: instMinAmount.trim() ? Math.round(Number(instMinAmount)) : null,
      }, token);
      setInstNote("Saved.");
      await load();
    } catch (e) {
      setInstNote(e instanceof Error ? e.message : "Could not save those settings.");
    } finally {
      setInstBusy(false);
    }
  }

  const squad   = useMemo(() => data?.squad ?? [], [data]);
  const paid    = useMemo(() => squad.filter(s => s.paid),  [squad]);
  // Released reservations (never paid in time) aren't anyone to chase.
  const pending = useMemo(() => squad.filter(s => !s.paid && s.status !== "released"), [squad]);
  const shown   = tab === "paid" ? paid : tab === "pending" ? pending : squad;

  async function remind(participantIds?: string[]) {
    setSending(participantIds?.[0] ?? "all");
    setNote("");
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      const res = await api.remindAgencyTrip(tripId!, participantIds, token);
      if (res.message)   setNote(res.message);
      else if (res.sent) setNote(`Reminder sent to ${res.sent} ${res.sent === 1 ? "person" : "people"}.`);
      else {
        const reason = res.results?.[0]?.reason;
        setNote(
          reason === "too_soon"      ? "Already chased in the last hour. Give it a moment."
          : reason === "already_paid" ? "They have already paid."
          : reason === "unreachable"  ? "No way to reach them yet: email delivery isn't set up."
          : "Nothing was sent."
        );
      }
      await load();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not send the reminder.");
    } finally {
      setSending(null);
    }
  }

  /** The CSV route is behind the bearer token, so pull it with the header and hand the browser a blob. */
  async function exportCsv() {
    setExporting(true);
    setNote("");
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      const res = await fetch(api.agencyTripCsvUrl(tripId!), { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error("Could not build the export.");
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href = url;
      a.download = `${(data?.trip.title || "trip").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-travellers.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not export the list.");
    } finally {
      setExporting(false);
    }
  }

  async function toggleListed() {
    if (!data) return;
    const next = !data.trip.listed;
    setListedBusy(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      await api.updateAgencyTrip(tripId!, { listed: next }, token);
      setNote(next ? "Now showing in the Karije listings." : "Taken off the listings. The share link still works.");
      await load();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not update the trip.");
    } finally {
      setListedBusy(false);
    }
  }

  /** Purely organisational: moves the trip to Completed without touching its status. */
  async function toggleCompleted() {
    if (!data) return;
    const next = !data.trip.completedAt;
    setCompletedBusy(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      await api.updateAgencyTrip(tripId!, { completed: next }, token);
      setNote(next ? "Marked completed. It's moved to the Completed list." : "Reopened. It's back in your Trips list.");
      await load();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not update the trip.");
    } finally {
      setCompletedBusy(false);
    }
  }

  if (loading || busy) {
    return (
      <main className="min-h-screen bg-background grid place-items-center">
        <div className="w-8 h-8 rounded-full border-2 border-signal border-t-transparent animate-spin" />
      </main>
    );
  }

  if (err || !data) {
    return (
      <main className="min-h-screen bg-background grid place-items-center px-6">
        <div className="text-center space-y-4 max-w-sm">
          <p className="text-muted-foreground">{err || "Trip not found."}</p>
          <Link to="/pro/dashboard" className="kp-link">Back to the dashboard</Link>
        </div>
      </main>
    );
  }

  const { trip, summary } = data;
  const money = data.money as TripMoney | null;
  const feePercent = money?.feePercent ?? feePercentDefault;
  const live = squad.filter(s => s.status !== "released");
  const places: Places = {
    paid: live.filter(s => s.paid).length,
    paying: live.filter(s => !s.paid && s.status === "confirmed").length,
    holding: live.filter(s => !s.paid && s.status !== "confirmed").length,
    size: Number(trip.squadSize) || 0,
  };
  const open = Math.max(0, places.size - places.paid - places.paying - places.holding);
  const fig = { collected: money?.collected ?? summary.collected, karijeFee: money?.karijeFee ?? 0, paidOut: money?.paidOut ?? 0 };
  const split = moneySplit(fig);
  const fullValue = places.size * (trip.pricePerPerson || trip.perPerson || 0);
  const date = fmtTripDate(trip.selectedDate);
  const backTo = trip.completedAt ? "/pro/dashboard?tab=completed" : "/pro/dashboard?tab=trips";

  const emptyCopy =
    tab === "paid"    ? "Nobody has paid yet. Chase the people still paying and they'll appear here."
    : tab === "pending" ? "Everyone who booked has paid. Nothing to chase."
    : "Nobody has booked yet. Copy the link and share it in your WhatsApp groups; people show up here as they book.";

  const header = (
    <div className="mb-6 sm:mb-8">
      <div className="grid grid-cols-[auto,minmax(0,1fr)] lg:grid-cols-[auto,minmax(0,1fr),auto] gap-x-4 sm:gap-x-5 gap-y-4 items-start">
        <div className="flex items-start gap-1 sm:gap-3">
          <Link to={backTo} aria-label="Back to trips" className="-ml-2 w-9 h-9 grid place-items-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary shrink-0 sm:mt-1">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <Cover src={imageUrl(trip.coverUrl)} city={trip.city} className="w-[88px] h-[88px] sm:w-[168px] sm:h-[112px] rounded-xl shrink-0 [&>span]:text-base" />
        </div>
        <div className="min-w-0">
          <h1 className="kp-h1">{trip.title || trip.city}</h1>
          <p className="mt-1.5 text-[14px] sm:text-[15px] text-muted-foreground">
            {[trip.city, `${trip.days} ${trip.days === 1 ? "day" : "days"}`, date, trip.genderPrices ? `Men ${fmtNGN(trip.genderPrices.male)} · Women ${fmtNGN(trip.genderPrices.female)}` : `${fmtNGN(trip.pricePerPerson || trip.perPerson)} a person`].filter(Boolean).join(" · ")}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Pill tone={trip.listed ? "good" : "neutral"}>{trip.listed ? "Listed on Karije" : "Link only"}</Pill>
            {trip.installmentsEnabled && <Pill tone="neutral">Pay monthly on</Pill>}
            {trip.completedAt && <Pill tone="neutral">Completed {fmtDate(trip.completedAt)}</Pill>}
          </div>
        </div>
        <div className="col-span-2 lg:col-span-1 flex flex-wrap items-center gap-2 lg:justify-end">
          <button
            type="button"
            onClick={() => { navigator.clipboard?.writeText(shareUrl); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
            className="kp-btn"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? "Copied" : "Copy link"}
          </button>
          <Link to={`/pro/trips/${trip.id}/flyer`} className="kp-btn-ghost"><Printer className="w-4 h-4" /> Flyer</Link>
          <button onClick={toggleCompleted} disabled={completedBusy} className="kp-btn-ghost">
            {completedBusy ? "Saving…" : trip.completedAt ? "Reopen" : "Mark completed"}
          </button>
        </div>
      </div>

      {/* The trip's places, one cell each. */}
      <div className="mt-6 kp-well !p-4 sm:!p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 mb-3">
          <p className="text-[15px]">
            <b className="tabular-nums">{places.paid + places.paying + places.holding}</b> of <span className="tabular-nums">{places.size}</span> places taken
            <span className="text-muted-foreground"> · {open} open</span>
          </p>
          <p className="text-[13px] text-muted-foreground tabular-nums">
            {fmtNGN(split.collected)} collected of {fmtNGN(fullValue)} if every place pays
          </p>
        </div>
        <PlacesStrip places={places} />
        <div className="mt-3"><PlacesKey places={places} /></div>
      </div>
    </div>
  );

  return (
    <ProShell active={trip.completedAt ? "completed" : "trips"} backTo={backTo} title={trip.title || trip.city} header={header}>
      {trip.completedAt && (
        <p className="mb-5 rounded-xl bg-secondary/70 px-4 py-3 text-sm">
          Marked completed {fmtDate(trip.completedAt)}. The share link and everyone's receipts still work as before.
        </p>
      )}

      {/* On a phone: the money first (it's short), then everyone, then the link. */}
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1.75fr),minmax(0,1fr)] items-start">
        {/* ── Travellers ─────────────────────────────────────────────── */}
        <Panel
          title="Travellers"
          id="h-travellers"
          className="overflow-hidden order-2 lg:order-none w-full"
          action={
            <>
              <Premium inline>
                <button onClick={exportCsv} disabled={exporting || squad.length === 0} className="kp-btn-ghost kp-btn-sm" aria-label="Export the traveller list as CSV">
                  {exporting ? <Spinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                  <span className="hidden sm:inline">CSV</span>
                </button>
              </Premium>
              {pending.length > 0 && (
                <button onClick={() => remind()} disabled={sending !== null} className="kp-btn-ink kp-btn-sm">
                  {sending === "all" ? "Sending…" : `Chase ${pending.length} unpaid`}
                </button>
              )}
            </>
          }
        >
          <div className="kp-tabs px-4 sm:px-5">
            {([
              { key: "all",     label: "Everyone",     n: squad.length },
              { key: "paid",    label: "Paid",         n: paid.length },
              { key: "pending", label: "Still paying", n: pending.length },
            ] as const).map(t => (
              <button key={t.key} type="button" onClick={() => setTab(t.key)} aria-pressed={tab === t.key}>
                {t.label} <span className="tabular-nums text-muted-foreground font-normal">{t.n}</span>
              </button>
            ))}
          </div>

          {note && <p role="status" className="text-sm bg-secondary/60 px-5 py-2.5">{note}</p>}

          {shown.length === 0 ? (
            <p className="m-5 rounded-xl border border-dashed border-input px-4 py-4 text-[15px] text-muted-foreground">{emptyCopy}</p>
          ) : (
            <ul className="kp-rows">
              {shown.map(m => (
                <TravellerRow key={m.id} m={m} perPerson={trip.perPerson} sending={sending === m.id} onRemind={() => remind([m.id])} />
              ))}
            </ul>
          )}
          <p className="px-5 py-3 text-[13px] text-muted-foreground border-t border-border/70">
            Reminders go out by email. WhatsApp check-ins switch on by themselves once WhatsApp is connected.
          </p>
        </Panel>

        {/* ── Money and the link ─────────────────────────────────────── */}
        <div className="contents lg:grid gap-6">
          <Panel title="Money" id="h-trip-money" className="order-1 lg:order-none w-full" bodyClassName="px-5 pb-5 space-y-4">
            <MoneyStrip m={fig} feePercent={feePercent} compact />
            <div>
              <MoneyBar m={fig} />
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <li className="inline-flex items-center gap-1.5"><span className="kp-swatch kp-m-fee" aria-hidden="true" />Karije's fee</li>
                <li className="inline-flex items-center gap-1.5"><span className="kp-swatch kp-m-out" aria-hidden="true" />Paid out</li>
                <li className="inline-flex items-center gap-1.5"><span className="kp-swatch kp-m-come" aria-hidden="true" />Still to come</li>
              </ul>
            </div>
            {payouts && payouts.length > 0 && (
              <div>
                <h3 className="text-[13px] text-muted-foreground mb-1.5">Payouts</h3>
                <ul className="space-y-1.5 text-sm">
                  {payouts.map(p => (
                    <li key={p.id} className="flex items-center gap-3">
                      <span className="font-bold tabular-nums">{fmtNGN(p.amount)}</span>
                      <span className="flex-1 truncate text-muted-foreground">{p.note || "Payout"}</span>
                      <span className="text-[13px] text-muted-foreground">{p.paid_at ? fmtDate(p.paid_at) : "Pending"}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-[13px] text-muted-foreground leading-relaxed">
              {feeSentence(feePercent)}{" "}
              {money?.readyToDisburse ? "Every place is paid: this trip is ready to pay out." : "Karije holds the money until the trip is paid up, so it can refund if the trip doesn't run."}
            </p>
          </Panel>

          <Panel title="Share link" id="h-share" className="order-3 lg:order-none w-full" bodyClassName="px-5 pb-5">
            <div className="flex items-stretch">
              <input readOnly value={shareUrl} aria-label="Share link" className="kp-input !rounded-r-none !text-[13px] min-w-0" onFocus={e => e.currentTarget.select()} />
              <button
                type="button"
                onClick={() => { navigator.clipboard?.writeText(shareUrl); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
                className="kp-btn-ink !rounded-l-none !h-[42px]"
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
              {[
                ["Opens", trip.viewCount],
                ["Booked", summary.joined],
                ["Paying", summary.confirmed ?? summary.paid],
              ].map(([k, v]) => (
                <div key={String(k)} className="rounded-xl bg-secondary/50 py-2.5">
                  <dd className={`text-lg font-bold tabular-nums ${Number(v) === 0 ? "text-muted-foreground" : ""}`}>{v}</dd>
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                </div>
              ))}
            </dl>
          </Panel>
        </div>
      </div>

      {/* ── Trip settings ─────────────────────────────────────────────── */}
      <section id="settings" aria-labelledby="h-settings" className="mt-12 scroll-mt-6">
        <h2 id="h-settings" className="kp-h1 !text-[22px] mb-4">Trip settings</h2>

        <div className="kp-settings-row">
          <div>
            <h3 className="kp-h2">Price and what's included</h3>
            <p className="kp-help">
              {trip.priceLocked
                ? "The price is locked: someone has already paid at it. Everything else can still change."
                : "What each traveller pays, and what they get for it."}
            </p>
            {(trip.pricePerPerson || 0) > 0 && (
              <p className="kp-help">
                Per traveller, Karije pays you <b className="text-foreground tabular-nums">{fmtNGN(Math.round(trip.pricePerPerson * (100 - feePercent) / 100))}</b> after its {feePercent}%.
              </p>
            )}
          </div>
          <div className="kp-well grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="edit-price" className="kp-label">Price per person (₦)</label>
              <input id="edit-price" type="number" inputMode="numeric" min={1} value={priceInput} onChange={(e) => setPriceInput(e.target.value)} disabled={trip.priceLocked} className="kp-input" />
              <p className="kp-help">{trip.stopCosts > 0 ? `Your stop costs come to ${fmtNGN(trip.stopCosts)} a person.` : "Fixed once anyone has paid."}</p>
            </div>
            <div>
              <label htmlFor="edit-payby" className="kp-label">Pay by</label>
              <input id="edit-payby" type="date" value={payByInput} onChange={(e) => setPayByInput(e.target.value)} className="kp-input" />
              <p className="kp-help">The last day travellers can pay. Optional.</p>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="edit-hold" className="kp-label">Hold an unpaid place for</label>
              <select id="edit-hold" value={holdHours} onChange={(e) => setHoldHours(e.target.value)} className="kp-input sm:max-w-[16rem]">
                {[["6", "6 hours"], ["12", "12 hours"], ["24", "1 day"], ["48", "2 days"], ["72", "3 days"], ["168", "7 days"]].map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
              <p className="kp-help">Someone who books has this long to pay (in full or a first instalment) before their place is released.</p>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="edit-included" className="kp-label">What's included</label>
              <textarea id="edit-included" rows={4} value={includedInput} onChange={(e) => setIncludedInput(e.target.value)} placeholder={"Return transport\n2 nights hotel\nCarnival tickets"} className="kp-input" />
              <p className="kp-help">One item per line. Travellers see this on the trip page.</p>
            </div>
            <div className="sm:col-span-2 flex items-center gap-3">
              <button onClick={savePrice} disabled={priceBusy} className="kp-btn-ink">{priceBusy ? "Saving…" : "Save price and details"}</button>
              {priceNote && <span role="status" className="text-[13px] text-muted-foreground">{priceNote}</span>}
            </div>
          </div>
        </div>

        <div className="kp-settings-row">
          <div>
            <h3 className="kp-h2">Pay small small</h3>
            <p className="kp-help">Let travellers pay their share monthly instead of all at once. Karije collects each month and holds it with the rest.</p>
          </div>
          <div className="kp-well">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-bold">Monthly payments</p>
                <p className="text-[13px] text-muted-foreground">{trip.installmentsEnabled ? "On for this trip" : "Off: travellers pay in full"}</p>
              </div>
              <Premium inline>
                <Switch on={trip.installmentsEnabled} onClick={toggleInstallments} disabled={instBusy} label="Monthly payments" />
              </Premium>
            </div>
            {trip.installmentsEnabled && (
              <div className="mt-4 pt-4 border-t border-border grid grid-cols-3 gap-3 items-end">
                <div>
                  <label htmlFor="edit-inst-min" className="kp-label !text-[13px]">Fewest months</label>
                  <input id="edit-inst-min" type="number" min={2} max={24} value={instMinMonths} onChange={(e) => setInstMinMonths(e.target.value)} className="kp-input" />
                </div>
                <div>
                  <label htmlFor="edit-inst-max" className="kp-label !text-[13px]">Most months</label>
                  <input id="edit-inst-max" type="number" min={2} max={24} value={instMaxMonths} onChange={(e) => setInstMaxMonths(e.target.value)} className="kp-input" />
                </div>
                <div>
                  <label htmlFor="edit-inst-amount" className="kp-label !text-[13px]">Least ₦ a month</label>
                  <input id="edit-inst-amount" type="number" min={0} placeholder="None" value={instMinAmount} onChange={(e) => setInstMinAmount(e.target.value)} className="kp-input" />
                </div>
                <div className="col-span-3 flex items-center gap-3">
                  <button onClick={saveInstallmentSettings} disabled={instBusy} className="kp-btn-ink">{instBusy ? "Saving…" : "Save monthly settings"}</button>
                </div>
              </div>
            )}
            {instNote && <p role="status" className="kp-help">{instNote}</p>}
          </div>
        </div>

        <div className="kp-settings-row">
          <div>
            <h3 className="kp-h2">Cover photo</h3>
            <p className="kp-help">Shown on the trip page, on its card in the listings, and on the flyer. A real photo of the place sells the trip.</p>
          </div>
          <div className="kp-well flex flex-wrap items-center gap-4">
            <Cover src={imageUrl(trip.coverUrl)} city={trip.city} className="w-40 h-28 rounded-xl" />
            <div>
              <label className="kp-btn-ink cursor-pointer">
                {coverBusy ? "Uploading…" : trip.coverUrl ? "Replace photo" : "Add a photo"}
                <input type="file" accept="image/jpeg,image/png,image/webp" disabled={coverBusy} className="sr-only" onChange={(e) => { uploadCover(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              <p className="kp-help">JPEG, PNG or WebP.</p>
              {coverErr && <p className="text-[13px] text-destructive mt-1">{coverErr}</p>}
            </div>
          </div>
        </div>

        <div className="kp-settings-row">
          <div>
            <h3 className="kp-h2">Where people find it</h3>
            <p className="kp-help">The share link always works. Listing also shows the trip in Karije's public listings under your name.</p>
          </div>
          <div className="kp-well flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-bold">List on Karije</p>
              <p className="text-[13px] text-muted-foreground">{trip.listed ? "Showing in the listings" : "Link only"}</p>
            </div>
            <Switch on={trip.listed} onClick={toggleListed} disabled={listedBusy} label="List on Karije" />
          </div>
        </div>
      </section>

      <section aria-labelledby="h-tools" className="mt-12">
        <h2 id="h-tools" className="kp-h1 !text-[22px]">Selling tools</h2>
        <p className="text-[15px] text-muted-foreground mt-1.5">Codes for early birds, questions for everyone who books, and a flyer for the office notice board.</p>
        <ProTripTools tripId={trip.id} />
      </section>
    </ProShell>
  );
}

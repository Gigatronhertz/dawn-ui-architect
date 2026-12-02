import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Check } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { api, imageUrl, session, type AgencySquadMember, type AgencyTripDetail } from "@/lib/api";
import ProShell from "@/components/ProShell";
import { Premium } from "@/lib/premium";

/**
 * One agency trip: who joined, who paid, and who still needs chasing.
 *
 * Every contact detail a traveller gave is shown — email and phone, never one
 * or the other. Paid rows carry the amount, the moment it landed and the
 * Paystack reference, so a payment can be matched against a statement.
 */

const fmtNGN = (n: number) =>
  new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(n || 0);

const fmtDate = (unix: number | null) =>
  unix ? new Date(unix * 1000).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : "—";

const fmtDateTime = (unix: number | null) =>
  unix
    ? new Date(unix * 1000).toLocaleString("en-NG", {
        day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
      })
    : "—";

/** Digits only — what wa.me expects, and what tel: is happiest with. */
const waDigits = (n: string) => n.replace(/[^\d]/g, "");

type Tab = "all" | "paid" | "pending";

/** A contact line you can read, copy, and act on. */
function Contact({ label, value, href, action }: {
  label: string;
  value: string;
  href: string;
  action?: { href: string; label: string };
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 min-w-0">
      <span className="text-[10px] font-jost text-muted-foreground/70 uppercase tracking-wider w-10 shrink-0">
        {label}
      </span>
      <a href={href} className="font-jost text-xs text-foreground hover:underline truncate">
        {value}
      </a>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        aria-label={`Copy ${label.toLowerCase()}`}
        className="text-[10px] font-jost text-muted-foreground hover:text-foreground transition-colors shrink-0"
      >
        {copied ? <Check className="w-3 h-3 inline" /> : "copy"}
      </button>
      {action && (
        <a
          href={action.href}
          target="_blank"
          rel="noreferrer"
          className="text-[10px] font-jost text-muted-foreground hover:text-foreground transition-colors shrink-0"
        >
          {action.label}
        </a>
      )}
    </div>
  );
}

/** One traveller, with everything they gave us. */
function TravellerRow({ m, perPerson, onRemind, sending }: {
  m: AgencySquadMember;
  perPerson: number;
  onRemind: () => void;
  sending: boolean;
}) {
  return (
    // first:border-t-0 — the card header above already draws that line.
    <div className="border-t border-border first:border-t-0 px-5 py-4 grid md:grid-cols-[1.4fr,1fr,auto] gap-4 items-start">
      {/* Who */}
      <div className="min-w-0 space-y-1.5">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="font-jost text-sm font-medium">{m.name || "Unnamed traveller"}</span>
          <span className={`inline-flex items-center gap-1.5 text-[10px] font-jost font-medium tracking-wider uppercase ${m.paid || m.status === "confirmed" ? "text-foreground" : "text-muted-foreground"}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${m.paid ? "bg-primary" : m.status === "confirmed" ? "bg-signal" : "bg-muted-foreground/50"}`} />
            {m.paid
              ? "Paid in full"
              : m.status === "confirmed" ? "Confirmed · paying"
              : m.status === "released" ? "Released · never paid"
              : m.status === "reserved" && m.reservedUntil ? `Reserved until ${fmtDate(m.reservedUntil)}`
              : "Pending"}
          </span>
          {m.paymentPlan === "installment" && (
            <span className="inline-flex items-center gap-1 text-[10px] font-jost font-medium border border-primary/30 bg-primary/10 text-foreground px-2 py-0.5">
              Installment{m.installmentMonths ? ` · ${m.installmentMonths}mo` : ""}
            </span>
          )}
        </div>

        {/* Email and phone both, always — never one or the other. */}
        {m.email && (
          <Contact label="Email" value={m.email} href={`mailto:${m.email}`} />
        )}
        {m.waNumber && (
          <Contact
            label="Phone"
            value={m.waNumber}
            href={`tel:${waDigits(m.waNumber)}`}
            action={{ href: `https://wa.me/${waDigits(m.waNumber)}`, label: "WhatsApp ↗" }}
          />
        )}
        {!m.email && !m.waNumber && (
          <div className="font-jost text-xs text-muted-foreground">No contact details given</div>
        )}
      </div>

      {/* Money, or the chase history */}
      <div className="font-jost text-xs space-y-0.5 min-w-0">
        {m.paid ? (
          <>
            <div className="text-sm font-medium tabular-nums">{fmtNGN(m.amount ?? perPerson)}</div>
            <div className="text-muted-foreground">{fmtDateTime(m.paidAt)}</div>
            {m.reference && (
              <div className="text-muted-foreground/70 font-mono text-[10px] truncate" title={m.reference}>
                ref {m.reference}
              </div>
            )}
          </>
        ) : (
          <>
            {m.paymentPlan === "installment" || (m.paidAmount ?? 0) > 0 ? (
              <div className="text-sm font-medium tabular-nums">
                {fmtNGN(m.paidAmount ?? 0)} <span className="text-muted-foreground font-normal">/ {fmtNGN(m.amount ?? perPerson)}</span>
              </div>
            ) : (
              <div className="text-muted-foreground">Joined {fmtDate(m.joinedAt)}</div>
            )}
            <div className="text-muted-foreground">
              {m.remindersSent > 0
                ? `Chased ${m.remindersSent}× · last ${fmtDate(m.lastRemindedAt)}`
                : "Not chased yet"}
            </div>
          </>
        )}
      </div>

      {/* Act */}
      <div className="md:text-right">
        {!m.paid && m.status !== "released" && (
          <button
            onClick={onRemind}
            disabled={sending}
            className="text-xs font-jost border border-border px-3 py-1.5 hover:border-signal transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            {sending ? "Sending…" : "Remind"}
          </button>
        )}
      </div>
    </div>
  );
}

export default function ProTripDetail() {
  const { tripId } = useParams<{ tripId: string }>();
  const { user, loading, getIdToken } = useAuth();
  const navigate = useNavigate();

  const [data, setData]       = useState<AgencyTripDetail | null>(null);
  const [busy, setBusy]       = useState(true);
  const [err, setErr]         = useState("");
  const [note, setNote]       = useState("");
  const [sending, setSending] = useState<string | null>(null);
  const [copied, setCopied]   = useState(false);
  const [tab, setTab]         = useState<Tab>("all");
  const [exporting, setExporting] = useState(false);
  const [completedBusy, setCompletedBusy] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverErr, setCoverErr]   = useState("");

  const [instBusy, setInstBusy]         = useState(false);
  // Price, what it includes, and when payment closes.
  const [priceInput, setPriceInput]       = useState("");
  const [includedInput, setIncludedInput] = useState("");
  const [payByInput, setPayByInput]       = useState("");
  const [holdHours, setHoldHours]         = useState("24");
  const [priceBusy, setPriceBusy]         = useState(false);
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

  // Name the tab after the trip, so several open at once stay tellable apart.
  useEffect(() => {
    const name = data?.trip.title || data?.trip.city;
    document.title = name ? `${name} · Karije Pro` : "Trip · Karije Pro";
  }, [data]);

  // Re-seed the editable installment fields whenever fresh data lands —
  // including right after this same form saves, so it reflects what's
  // actually stored rather than whatever's still sitting in the inputs.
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
    if (!Number.isFinite(price) || price <= 0) { setNote("Set a price per person above zero."); return; }
    setPriceBusy(true);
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
      setNote("Price and details saved.");
      await load();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not save the price.");
    } finally {
      setPriceBusy(false);
    }
  }

  async function toggleInstallments() {
    if (!data) return;
    const next = !data.trip.installmentsEnabled;
    setInstBusy(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      await api.updateAgencyTrip(tripId!, { installmentsEnabled: next }, token);
      setNote(next ? "Monthly payments turned on for this trip." : "Monthly payments turned off.");
      await load();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not update the trip.");
    } finally {
      setInstBusy(false);
    }
  }

  async function saveInstallmentSettings() {
    if (!data) return;
    setInstBusy(true);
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
      setNote("Monthly payment settings saved.");
      await load();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not save those settings.");
    } finally {
      setInstBusy(false);
    }
  }

  const squad   = data?.squad ?? [];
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
          reason === "too_soon"      ? "Already chased in the last hour — give it a moment."
          : reason === "already_paid" ? "They have already paid."
          : reason === "unreachable"  ? "No way to reach them yet — email delivery isn't configured."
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

  /**
   * The CSV route is behind the bearer token, so a plain link cannot fetch it.
   * Pull it with the header, then hand the browser a blob to save.
   */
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
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      await api.updateAgencyTrip(tripId!, { listed: next }, token);
      setNote(next ? "Now showing in the Karije catalog." : "Removed from the catalog — the share link still works.");
      await load();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not update the trip.");
    }
  }

  /** Purely organisational — moves the trip to the Completed tab without
   *  touching its status, so a traveller who already paid keeps their
   *  itinerary and receipt exactly as before. */
  async function toggleCompleted() {
    if (!data) return;
    const next = !data.trip.completedAt;
    setCompletedBusy(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      await api.updateAgencyTrip(tripId!, { completed: next }, token);
      setNote(next ? "Marked completed — it's moved to the Completed tab." : "Reopened — it's back in your Trips list.");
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
          <p className="text-muted-foreground font-jost font-light">{err || "Trip not found."}</p>
          <Link to="/pro/dashboard" className="inline-block text-sm text-foreground hover:underline">
            ← Back to the dashboard
          </Link>
        </div>
      </main>
    );
  }

  const { trip, summary, money, agency } = data;

  const emptyCopy =
    tab === "paid"    ? "Nobody has paid yet. Chase the pending list and they'll appear here."
    : tab === "pending" ? "Everyone who joined has paid. Nothing to chase."
    : "Nobody has joined yet. Share the link above and they'll show up here as they join.";

  return (
    <ProShell
      active={trip.completedAt ? "completed" : "trips"}
      backTo={trip.completedAt ? "/pro/dashboard?tab=completed" : "/pro/dashboard?tab=trips"}
      title={trip.title || trip.city}
      subtitle={
        `${trip.city} · ${trip.days} ${trip.days === 1 ? "day" : "days"} · ${fmtNGN(trip.perPerson)} per person`
        + (trip.selectedDate ? ` · ${trip.selectedDate}` : "")
      }
      actions={
        <>
          <button
            onClick={toggleCompleted}
            disabled={completedBusy}
            className={`text-xs font-medium rounded-lg px-3 py-2 border transition-colors whitespace-nowrap disabled:opacity-40 ${
              trip.completedAt
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                : "border-border text-muted-foreground hover:border-signal hover:text-foreground"
            }`}
          >
            {completedBusy ? "Saving…" : trip.completedAt ? (<span className="inline-flex items-center gap-1"><Check className="w-3.5 h-3.5" /> Completed</span>) : "Mark completed"}
          </button>
          <button
            onClick={toggleListed}
            className={`text-xs font-medium rounded-lg px-3 py-2 border transition-colors whitespace-nowrap ${
              trip.listed
                ? "border-primary bg-primary/10 text-foreground"
                : "border-border text-muted-foreground hover:border-signal hover:text-foreground"
            }`}
          >
            {trip.listed ? "Listed on Karije" : "Link only"}
          </button>
        </>
      }
    >
        {/* This organisational flag never touches status, so a trip marked
            done stays exactly as viewable/payable as it always was — this
            banner is the only place that fact needs saying out loud. */}
        {trip.completedAt && (
          <div className="rounded-2xl bg-emerald-500/10 ring-1 ring-emerald-500/20 px-5 py-3 mb-5 text-xs text-emerald-700 dark:text-emerald-400">
            Marked completed {fmtDate(trip.completedAt)}. The share link and everyone's receipts still work as before.
          </div>
        )}

        {/* The agency running it — the same branding a traveller sees. */}
        {agency && imageUrl(agency.logoUrl) && (
          <div className="flex items-center gap-2.5 mb-5">
            <img
              src={imageUrl(agency.logoUrl)!}
              alt={agency.name}
              className="h-7 w-auto max-w-[6rem] object-contain"
            />
            <span className="kj-label text-[11px] tracking-[0.24em] text-muted-foreground">
              {agency.name}
            </span>
          </div>
        )}

        {/* ── Cover photo ───────────────────────────────────────────────── */}
        {/* /api/listings already reads cover_image_id — a trip card with no
            photo is close to unsellable, so this is the highest-leverage
            single field this page was missing. */}
        <div className="rounded-2xl bg-card ring-hairline p-5 mb-6 flex flex-wrap items-center gap-4">
          <div
            className="w-28 h-20 rounded-xl overflow-hidden shrink-0 bg-secondary/60 grid place-items-center"
            style={{ backgroundColor: trip.coverUrl ? undefined : (agency?.color || "#6B7280") + "22" }}
          >
            {trip.coverUrl
              ? <img src={imageUrl(trip.coverUrl)!} alt="" className="w-full h-full object-cover" />
              : <span className="text-[10px] text-muted-foreground">No photo</span>}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-muted-foreground mb-1">Cover photo</div>
            <p className="text-xs text-muted-foreground mb-2">
              Shown on this trip's card in the Karije catalog.
            </p>
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer rounded-lg bg-foreground text-background px-3 py-2 hover:opacity-90 transition-opacity">
              {coverBusy ? "Uploading…" : trip.coverUrl ? "Replace photo" : "Add a photo"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={coverBusy}
                className="hidden"
                onChange={(e) => { uploadCover(e.target.files?.[0]); e.target.value = ""; }}
              />
            </label>
            {coverErr && <p className="text-xs text-destructive mt-1.5">{coverErr}</p>}
          </div>
        </div>

        {/* ── Price ─────────────────────────────────────────────────────── */}
        <div className="rounded-2xl bg-card ring-hairline p-5 mb-6">
          <div className="text-[11px] font-medium text-muted-foreground mb-3">Price</div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="edit-price" className="text-xs text-muted-foreground block mb-1.5">Price per person (₦)</label>
              <input
                id="edit-price" type="number" inputMode="numeric" min={1}
                value={priceInput} onChange={(e) => setPriceInput(e.target.value)}
                disabled={trip.priceLocked}
                className="w-full rounded-lg bg-secondary/60 ring-hairline px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60"
              />
              <p className="text-[11px] text-muted-foreground mt-1.5">
                {trip.priceLocked
                  ? "Locked — someone has already paid at this price."
                  : trip.stopCosts > 0
                    ? `Your stop costs come to ${fmtNGN(trip.stopCosts)} per person.`
                    : "What each traveller pays."}
              </p>
            </div>
            <div>
              <label htmlFor="edit-payby" className="text-xs text-muted-foreground block mb-1.5">Pay by</label>
              <input
                id="edit-payby" type="date"
                value={payByInput} onChange={(e) => setPayByInput(e.target.value)}
                className="w-full rounded-lg bg-secondary/60 ring-hairline px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              <p className="text-[11px] text-muted-foreground mt-1.5">The last day travellers can pay. Optional.</p>
            </div>
            <div>
              <label htmlFor="edit-hold" className="text-xs text-muted-foreground block mb-1.5">Hold an unpaid place for</label>
              <select
                id="edit-hold"
                value={holdHours} onChange={(e) => setHoldHours(e.target.value)}
                className="w-full rounded-lg bg-secondary/60 ring-hairline px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                {[["6", "6 hours"], ["12", "12 hours"], ["24", "1 day"], ["48", "2 days"], ["72", "3 days"], ["168", "7 days"]].map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
              <p className="text-[11px] text-muted-foreground mt-1.5">
                Someone who joins has this long to pay (in full or a first instalment) before their place is released.
              </p>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="edit-included" className="text-xs text-muted-foreground block mb-1.5">What's included</label>
              <textarea
                id="edit-included" rows={4}
                value={includedInput} onChange={(e) => setIncludedInput(e.target.value)}
                placeholder={"Return flights\n3 nights hotel\nCarnival tickets"}
                className="w-full rounded-lg bg-secondary/60 ring-hairline px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 placeholder:text-muted-foreground/50"
              />
              <p className="text-[11px] text-muted-foreground mt-1">One item per line. Travellers see this on the trip page.</p>
            </div>
            <button
              onClick={savePrice}
              disabled={priceBusy}
              className="sm:col-span-2 rounded-lg bg-foreground text-background px-4 py-2 text-xs font-medium hover:opacity-90 transition-opacity disabled:opacity-40"
            >
              {priceBusy ? "Saving…" : "Save price and details"}
            </button>
          </div>
        </div>

        {/* ── Monthly payments ──────────────────────────────────────────── */}
        <div className="rounded-2xl bg-card ring-hairline p-5 mb-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-medium text-muted-foreground mb-1">Monthly payments</div>
              <p className="text-xs text-muted-foreground">
                Let travellers subscribe and pay their share off over several months instead of all at once.
              </p>
            </div>
            <Premium className="shrink-0">
              <button
                onClick={toggleInstallments}
                disabled={instBusy}
                className={`shrink-0 text-xs font-medium rounded-lg px-3 py-2 border transition-colors whitespace-nowrap disabled:opacity-40 ${
                  trip.installmentsEnabled
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border text-muted-foreground hover:border-signal hover:text-foreground"
                }`}
              >
                {trip.installmentsEnabled ? "On" : "Off"}
              </button>
            </Premium>
          </div>
          {trip.installmentsEnabled && (
            <div className="mt-4 pt-4 border-t border-border grid grid-cols-3 gap-3 items-end">
              <div>
                <label htmlFor="edit-inst-min" className="text-[11px] text-muted-foreground block mb-1">Min. months</label>
                <input
                  id="edit-inst-min" type="number" min={2} max={24}
                  value={instMinMonths} onChange={(e) => setInstMinMonths(e.target.value)}
                  className="w-full rounded-lg bg-secondary/60 ring-hairline px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
              <div>
                <label htmlFor="edit-inst-max" className="text-[11px] text-muted-foreground block mb-1">Max. months</label>
                <input
                  id="edit-inst-max" type="number" min={2} max={24}
                  value={instMaxMonths} onChange={(e) => setInstMaxMonths(e.target.value)}
                  className="w-full rounded-lg bg-secondary/60 ring-hairline px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
              <div>
                <label htmlFor="edit-inst-amount" className="text-[11px] text-muted-foreground block mb-1">Min. ₦/month</label>
                <input
                  id="edit-inst-amount" type="number" min={0} placeholder="No minimum"
                  value={instMinAmount} onChange={(e) => setInstMinAmount(e.target.value)}
                  className="w-full rounded-lg bg-secondary/60 ring-hairline px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/40 placeholder:text-muted-foreground/50"
                />
              </div>
              <button
                onClick={saveInstallmentSettings}
                disabled={instBusy}
                className="col-span-3 rounded-lg bg-foreground text-background px-4 py-2 text-xs font-medium hover:opacity-90 transition-opacity disabled:opacity-40"
              >
                {instBusy ? "Saving…" : "Save monthly-payment settings"}
              </button>
            </div>
          )}
        </div>

        {/* ── Share link ────────────────────────────────────────────────── */}
        <div className="rounded-2xl bg-card ring-hairline p-5 mb-6 flex flex-wrap items-center gap-3 justify-between">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-muted-foreground mb-1">
              Share this link
            </div>
            <div className="text-sm truncate">{shareUrl}</div>
          </div>
          <button
            onClick={() => {
              navigator.clipboard?.writeText(shareUrl);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="rounded-lg bg-foreground text-background px-4 py-2 text-xs font-medium hover:opacity-90 transition-opacity shrink-0"
          >
            {copied ? (<span className="inline-flex items-center gap-1"><Check className="w-3.5 h-3.5" /> Copied</span>) : "Copy link"}
          </button>
        </div>

        {/* ── Money ─────────────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-4 mb-6">
          {[
            { label: "Link views",  value: String(trip.viewCount) },
            // Confirmed = paid in full or a first instalment; reserved = joined, not paid yet.
            { label: "Confirmed",   value: `${summary.confirmed ?? summary.paid} of ${summary.joined}` },
            { label: "Reserved",    value: String(summary.reserved ?? Math.max(0, summary.joined - summary.paid)) },
            { label: "Collected",   value: fmtNGN(summary.collected) },
            { label: "Due to you",  value: fmtNGN(money?.dueToOrganiser ?? summary.collected) },
          ].map(s => (
            <div key={s.label} className="rounded-2xl bg-card ring-hairline p-5">
              <div className="text-[11px] font-medium text-muted-foreground mb-1">
                {s.label}
              </div>
              <div className="font-display text-2xl font-semibold tabular-nums truncate">{s.value}</div>
            </div>
          ))}
        </div>

        {/* ── Travellers ────────────────────────────────────────────────── */}
        <div className="rounded-3xl bg-card ring-hairline overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 px-5 py-4 border-b border-border">
            <h2 className="font-display font-semibold">Travellers</h2>
            {/* Tabs */}
            <div className="flex items-center gap-0.5 rounded-lg bg-secondary/60 p-0.5">
              {([
                { key: "all",     label: "All",     n: squad.length },
                { key: "paid",    label: "Paid",    n: paid.length },
                { key: "pending", label: "Pending", n: pending.length },
              ] as const).map(t => (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  aria-pressed={tab === t.key}
                  className={`text-xs px-3 py-1.5 rounded-md transition-colors ${
                    tab === t.key
                      ? "bg-background text-foreground font-medium shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t.label} <span className="tabular-nums opacity-60">{t.n}</span>
                </button>
              ))}
            </div>
            <div className="flex-1" />
            <Premium inline>
              <button
                onClick={exportCsv}
                disabled={exporting || squad.length === 0}
                className="text-xs rounded-lg border border-border px-3 py-2 hover:border-signal transition-colors disabled:opacity-40 whitespace-nowrap"
              >
                {exporting ? "Preparing…" : "↓ Export CSV"}
              </button>
            </Premium>
            {pending.length > 0 && (
              <button
                onClick={() => remind()}
                disabled={sending !== null}
                className="text-xs font-medium rounded-lg bg-foreground text-background px-3 py-2 hover:opacity-90 transition-opacity disabled:opacity-40 whitespace-nowrap"
              >
                {sending === "all" ? "Sending…" : `Chase all ${pending.length} unpaid`}
              </button>
            )}
          </div>

          {note && (
            <p className="text-xs bg-secondary/60 px-5 py-2.5 border-b border-border">{note}</p>
          )}

          {shown.length === 0 ? (
            <div className="p-12 text-center">
              <p className="text-sm text-muted-foreground max-w-sm mx-auto">{emptyCopy}</p>
            </div>
          ) : (
            shown.map(m => (
              <TravellerRow
                key={m.id}
                m={m}
                perPerson={trip.perPerson}
                sending={sending === m.id}
                onRemind={() => remind([m.id])}
              />
            ))
          )}
        </div>

        <p className="text-[11px] text-muted-foreground mt-4">
          Reminders go out by email. WhatsApp check-ins switch on automatically once
          the WhatsApp provider is configured — no change needed here.
        </p>
    </ProShell>
  );
}

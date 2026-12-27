import { useEffect, useState, useCallback, useMemo, Fragment } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { RefreshCw, Plus, Check, ChevronDown, Search, Link2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import {
  api, imageUrl,
  type AgencyTripDetail, type DashboardData, type TripRow, type TripTemplate, type ProMoneyTrip, type ProPayout,
} from "@/lib/api";
import ProShell, { type ProNav } from "@/components/ProShell";
import ProfileEditor from "@/components/pro/ProfileEditor";
import { PREMIUM_LOCKED, PremiumTag } from "@/lib/premium";
import { Cover, MoneyBar, MoneyStrip, Panel, PlacesStrip, Pill, Spinner, type PillTone } from "@/components/pro/kit";
import { daysUntil, feeSentence, fmtDate, fmtNGN, fmtTripDate, moneySplit, timeLeft, useFeePercent, type Places } from "@/lib/organiser";

/**
 * The organiser's home: what needs them today, the money Karije holds for
 * them, and every trip with its photo and how full it is. Tabs (trips,
 * completed, money, templates, settings) live in the URL so the sidebar can
 * link straight to each one and a reload keeps its place.
 */

/** The /api/pro/money rows, with Karije's fee the ledger now returns. */
type MoneyTrip = ProMoneyTrip & { karijeFee?: number; feePercent?: number };
type MoneyTotals = { collected: number; paidOut: number; outstanding: number; karijeFee?: number };

/**
 * How a trip's status reads. `custom` is the status every organiser-built
 * trip carries; the voting statuses belong to the retired group flow and stay
 * only so an old row does not render a bare string.
 */
const STATUS_MAP: Record<string, { label: string; tone: PillTone }> = {
  custom:         { label: "Collecting",     tone: "warn"    },
  intake:         { label: "Intake",         tone: "neutral" },
  generating:     { label: "Planning",       tone: "neutral" },
  plan_review:    { label: "Review",         tone: "neutral" },
  payment:        { label: "Collecting",     tone: "warn"    },
  active:         { label: "Confirmed",      tone: "good"    },
  error:          { label: "Error",          tone: "bad"     },
  awaiting_group: { label: "Awaiting group", tone: "warn"    },
  voting_dates:   { label: "Voting dates",   tone: "neutral" },
  voting_hotel:   { label: "Voting hotel",   tone: "neutral" },
};

/** Fixed order for the status filter, so it doesn't reshuffle as trips change. */
const STATUS_ORDER = [
  "generating", "plan_review", "intake", "custom", "payment",
  "awaiting_group", "voting_dates", "voting_hotel", "active", "error",
];

/** Unpaid people who actually joined — places nobody claimed are not a chase. */
const unpaidOf = (t: TripRow) => Math.max(0, Number(t.total_members ?? 0) - Number(t.paid_count ?? 0));

function timeAgo(unixSeconds: number): string {
  const days = Math.floor((Date.now() / 1000 - unixSeconds) / 86400);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} mo ago`;
  return `${Math.floor(months / 12)} y ago`;
}

const tripName = (t: TripRow) => t.title || t.destination || "Untitled trip";

/** Places on a trip: from the trip's own traveller list when loaded, else from the dashboard row. */
function placesOf(t: TripRow, d?: AgencyTripDetail): Places {
  if (d) {
    const live = d.squad.filter(s => s.status !== "released");
    const paid = live.filter(s => s.paid).length;
    const paying = live.filter(s => !s.paid && s.status === "confirmed").length;
    const holding = live.filter(s => !s.paid && s.status !== "confirmed").length;
    return { paid, paying, holding, size: Number(d.trip.squadSize) || Number(t.squad_size) || 0 };
  }
  const paid = Number(t.paid_count) || 0;
  return { paid, paying: 0, holding: unpaidOf(t), size: Number(t.squad_size) || 0 };
}

const filledOf = (p: Places) => p.paid + p.paying + p.holding;

// ── Things that need the organiser ────────────────────────────────────────────

type Attention = {
  key: string;
  tone: "now" | "soon" | "info";
  title: string;
  detail: string;
  tripId?: string;
  action?:
    | { kind: "remind"; tripId: string; ids?: string[]; label: string }
    | { kind: "link"; to: string; label: string }
    | { kind: "copy"; url: string; label: string };
};

function buildAttention(open: TripRow[], details: Record<string, AgencyTripDetail>, hasPayoutAccount: boolean): Attention[] {
  const out: Attention[] = [];
  const now = Date.now() / 1000;
  for (const t of open) {
    const d = details[t.id];
    const name = tripName(t);
    // Who still owes money on this trip: one line per trip, with the place
    // that is released soonest, so the list stays short on a busy day.
    const p = placesOf(t, d);
    const owing = d ? d.squad.filter(s => !s.paid && s.status !== "released") : [];
    const unpaid = d ? owing.length : unpaidOf(t);
    if (unpaid > 0) {
      const days = daysUntil(t.selected_date);
      const holders = owing.filter(s => s.status !== "confirmed" && s.reservedUntil);
      const soonest = holders.reduce<number | null>((m, s) => (m === null || s.reservedUntil! < m ? s.reservedUntil! : m), null);
      const monthly = owing.filter(s => s.status === "confirmed").length;
      const bits = [
        holders.length ? `${holders.length} holding a place, first released ${timeLeft(soonest!)}` : null,
        monthly ? `${monthly} paying monthly` : null,
        days !== null && days >= 0 ? `leaves in ${days} ${days === 1 ? "day" : "days"}` : null,
      ].filter(Boolean);
      const urgent = (soonest !== null && soonest - now < 12 * 3600) || (days !== null && days <= 7);
      out.push({
        key: `unpaid-${t.id}`, tone: urgent ? "now" : "soon", tripId: t.id,
        title: `${name}: ${unpaid} still to pay`,
        detail: bits.join(" · ") || "Booked, not paid yet",
        action: { kind: "remind", tripId: t.id, label: `Chase ${unpaid}` },
      });
    }
    const filled = filledOf(p);
    if (p.size > 0 && filled < p.size && filled / p.size >= 0.75) {
      const left = p.size - filled;
      out.push({
        key: `full-${t.id}`, tone: "info", tripId: t.id,
        title: `${name} is nearly full`,
        detail: `${left} ${left === 1 ? "place" : "places"} left of ${p.size}`,
        action: { kind: "copy", url: `${window.location.origin}/plan/${t.id}`, label: "Copy link" },
      });
    }
    if (d && !d.trip.coverUrl) {
      out.push({
        key: `cover-${t.id}`, tone: "info", tripId: t.id,
        title: `Add a cover photo to ${name}`,
        detail: "A trip with a photo gets opened more on WhatsApp and Instagram",
        action: { kind: "link", to: `/pro/trips/${t.id}#settings`, label: "Add photo" },
      });
    }
  }
  if (!hasPayoutAccount && open.length > 0) {
    out.push({
      key: "payout", tone: "soon",
      title: "Add the bank account Karije pays you into",
      detail: "Payouts can't be sent until one is on file",
      action: { kind: "link", to: "/pro/setup", label: "Add account" },
    });
  }
  const rank = { now: 0, soon: 1, info: 2 } as const;
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

// ── Pieces ────────────────────────────────────────────────────────────────────

/** Round toggle: an empty ring marks a trip done, a filled check reopens it. */
const CompleteToggle = ({ done, busy, onClick }: { done: boolean; busy: boolean; onClick: () => void }) => (
  <button
    type="button"
    onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (!busy) onClick(); }}
    disabled={busy}
    title={done ? "Move back to Trips" : "Mark as completed"}
    aria-label={done ? "Move back to Trips" : "Mark as completed"}
    className={`w-7 h-7 rounded-full grid place-items-center transition-colors shrink-0 disabled:opacity-40 ${
      done ? "bg-ink text-white hover:bg-ink/80" : "ring-[1.5px] ring-inset ring-input text-transparent hover:ring-foreground hover:text-foreground/50"
    }`}
  >
    {busy ? <Spinner className="w-3 h-3" /> : <Check className="w-3.5 h-3.5" strokeWidth={3} />}
  </button>
);

function TripCard({ t, d }: { t: TripRow; d?: AgencyTripDetail }) {
  const p = placesOf(t, d);
  const date = fmtTripDate(t.selected_date);
  const days = daysUntil(t.selected_date);
  const collected = d?.money?.collected ?? (Number(t.total_collected) || 0);
  const price = d?.trip.pricePerPerson ?? 0;
  return (
    <Link to={`/pro/trips/${t.id}`} className="kp-trip-card group">
      <div className="relative aspect-[16/9] overflow-hidden">
        <Cover src={imageUrl(d?.trip.coverUrl ?? null)} city={t.destination || ""} className="absolute inset-0 w-full h-full" />
        {days !== null && days >= 0 && days <= 30 && (
          <span className="absolute left-3 top-3 kp-pill kp-pill-signal">{days === 0 ? "Today" : `In ${days} ${days === 1 ? "day" : "days"}`}</span>
        )}
      </div>
      <div className="p-4 flex flex-col gap-3 flex-1">
        <div className="min-w-0">
          <h3 className="text-base font-bold leading-snug truncate">{tripName(t)}</h3>
          <p className="text-[13px] text-muted-foreground truncate mt-0.5">
            {[date, t.destination, price ? `${fmtNGN(price)} a person` : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <PlacesStrip places={p} />
        <div className="flex items-baseline justify-between gap-3 text-sm mt-auto">
          <span className="text-muted-foreground">
            <b className="text-foreground tabular-nums">{p.paid}</b> of {p.size || "—"} paid
            {p.paying + p.holding > 0 && <> · {p.paying + p.holding} still paying</>}
          </span>
          <span className="font-bold tabular-nums">{fmtNGN(collected)}</span>
        </div>
      </div>
    </Link>
  );
}

/** One trip in the Trips and Completed lists: photo, places, money, the next thing to do. */
function TripListRow({ t, d, variant, pending, onToggleComplete }: {
  t: TripRow; d?: AgencyTripDetail; variant: "active" | "completed"; pending: boolean;
  onToggleComplete: (trip: TripRow, completed: boolean) => void;
}) {
  const p = placesOf(t, d);
  const status = STATUS_MAP[t.status] ?? { label: t.status, tone: "neutral" as const };
  const unpaid = p.paying + p.holding;
  const collected = d?.money?.collected ?? (Number(t.total_collected) || 0);
  const next =
    variant === "completed" ? `Completed ${timeAgo(t.completed_at!)}`
    : unpaid > 0 ? `${unpaid} still paying`
    : p.paid > 0 && p.paid >= p.size ? "Everyone has paid"
    : Number(t.total_members ?? 0) > 0 ? "Everyone has paid"
    : "Waiting for the first booking";
  const date = fmtTripDate(t.selected_date);

  // The toggle is a sibling of the link, never inside it: a button inside an
  // <a> is invalid and the browser drops its clicks.
  return (
    <div className="flex items-center gap-3 sm:gap-4 px-4 sm:px-5 py-3.5 kp-row-link">
      <CompleteToggle done={variant === "completed"} busy={pending} onClick={() => onToggleComplete(t, variant !== "completed")} />
      <Link to={`/pro/trips/${t.id}`} className="flex-1 min-w-0 grid grid-cols-[56px,minmax(0,1fr)] md:grid-cols-[72px,minmax(0,2.2fr),minmax(0,1.6fr),minmax(0,1fr)] items-center gap-x-4 gap-y-2">
        <Cover src={imageUrl(d?.trip.coverUrl ?? null)} city={t.destination || ""} className="kp-cover-sm w-14 h-14 md:w-[72px] md:h-[54px] rounded-lg row-span-2 md:row-span-1" />
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[15px] font-bold truncate">{tripName(t)}</span>
            {variant === "active" && <span className="hidden sm:inline-flex"><Pill tone={status.tone}>{status.label}</Pill></span>}
          </div>
          <div className="text-[13px] text-muted-foreground truncate mt-0.5">
            {[date, t.destination, t.days ? `${t.days} ${t.days === 1 ? "day" : "days"}` : null].filter(Boolean).join(" · ")}
          </div>
        </div>
        <div className="min-w-0">
          <PlacesStrip places={p} size="sm" />
          <div className="text-[13px] text-muted-foreground mt-1.5 tabular-nums">
            <b className="text-foreground">{p.paid}</b> of {p.size || "—"} paid · {next}
          </div>
        </div>
        <div className="hidden md:block text-right">
          <div className="text-[15px] font-bold tabular-nums">{fmtNGN(collected)}</div>
          <div className="text-xs text-muted-foreground">collected</div>
        </div>
      </Link>
    </div>
  );
}

/** Shown in place of the Money tab while bookkeeping is a locked premium feature. */
const MoneyLocked = () => (
  <Panel className="p-8 text-center max-w-xl">
    <PremiumTag />
    <h2 className="kp-h2 mt-4">Bookkeeping is coming</h2>
    <p className="text-[15px] text-muted-foreground mt-2 leading-relaxed">
      Every naira in, every payout out, tracked and exportable. It's on the way.
    </p>
  </Panel>
);

/** "Where's my money" — read-only. Payouts are recorded by Karije, not here. */
function MoneyTab({ trips, feePercent, loading }: { trips: MoneyTrip[]; feePercent: number; loading: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  // Totals are summed from the rows as shown, so the strip and the table agree to the naira.
  const totals = useMemo(() => trips.reduce(
    (a, t) => {
      const s = moneySplit({ collected: t.collected, karijeFee: t.karijeFee ?? 0, paidOut: t.paidOut });
      return { collected: a.collected + s.collected, karijeFee: a.karijeFee + s.fee, paidOut: a.paidOut + s.paidOut, toCome: a.toCome + s.toCome, yours: a.yours + s.yours };
    },
    { collected: 0, karijeFee: 0, paidOut: 0, toCome: 0, yours: 0 },
  ), [trips]);

  if (loading) {
    return <div className="py-16 grid place-items-center text-muted-foreground"><Spinner className="w-6 h-6" /></div>;
  }

  return (
    <div className="space-y-6">
      <MoneyStrip m={totals} feePercent={feePercent} />

      <Panel
        title="By trip"
        id="h-money-trips"
        action={<span className="text-[13px] text-muted-foreground hidden sm:inline">{trips.length} {trips.length === 1 ? "trip" : "trips"} holding money</span>}
      >
        {trips.length === 0 ? (
          <p className="mx-5 mb-5 rounded-xl border border-dashed border-input px-4 py-4 text-[15px] text-muted-foreground">
            Nothing collected yet. Once a traveller pays into one of your trips, it shows here with Karije's fee and what's yours.
          </p>
        ) : (
          <>
            {/* Desktop: a real table, numbers right-aligned and summed at the foot. */}
            <div className="hidden md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[13px] text-muted-foreground">
                    <th className="text-left font-normal py-2 pl-5">Trip</th>
                    <th className="text-right font-normal py-2 px-3">Collected</th>
                    <th className="text-right font-normal py-2 px-3">Karije {feePercent}%</th>
                    <th className="text-right font-normal py-2 px-3">Yours</th>
                    <th className="text-right font-normal py-2 px-3">Paid out</th>
                    <th className="text-right font-normal py-2 px-3">Still to come</th>
                    <th className="w-10 pr-3" aria-label="Details" />
                  </tr>
                </thead>
                <tbody>
                  {trips.map(t => {
                    const s = moneySplit({ collected: t.collected, karijeFee: t.karijeFee ?? 0, paidOut: t.paidOut });
                    const isOpen = open === t.tripId;
                    return (
                      <Fragment key={t.tripId}>
                        <tr className="border-t border-border/70 kp-row-link cursor-pointer" onClick={() => setOpen(isOpen ? null : t.tripId)}>
                          <td className="py-3.5 pl-5 pr-3">
                            <div className="font-bold truncate max-w-[22rem]">{t.name}</div>
                            <div className="text-[13px] text-muted-foreground">
                              {t.paidCount} of {t.squadSize || "—"} paid in full{t.tripDate ? ` · ${fmtTripDate(t.tripDate)}` : ""}
                            </div>
                          </td>
                          <td className="py-3.5 px-3 text-right tabular-nums">{fmtNGN(s.collected)}</td>
                          <td className="py-3.5 px-3 text-right tabular-nums text-muted-foreground">−{fmtNGN(s.fee)}</td>
                          <td className="py-3.5 px-3 text-right tabular-nums font-bold">{fmtNGN(s.yours)}</td>
                          <td className={`py-3.5 px-3 text-right tabular-nums ${s.paidOut ? "" : "text-muted-foreground"}`}>{fmtNGN(s.paidOut)}</td>
                          <td className="py-3.5 px-3 text-right tabular-nums font-bold">{fmtNGN(s.toCome)}</td>
                          <td className="pr-4 text-right">
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              aria-label={`${isOpen ? "Hide" : "Show"} payouts for ${t.name}`}
                              onClick={(e) => { e.stopPropagation(); setOpen(isOpen ? null : t.tripId); }}
                              className="w-8 h-8 grid place-items-center rounded-lg hover:bg-secondary"
                            >
                              <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                            </button>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr><td colSpan={7} className="px-5 pb-4"><MoneyTripDetail tripId={t.tripId} /></td></tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border">
                    <td className="py-3.5 pl-5 font-bold">All trips</td>
                    <td className="py-3.5 px-3 text-right tabular-nums font-bold">{fmtNGN(totals.collected)}</td>
                    <td className="py-3.5 px-3 text-right tabular-nums text-muted-foreground">−{fmtNGN(totals.karijeFee)}</td>
                    <td className="py-3.5 px-3 text-right tabular-nums font-bold">{fmtNGN(totals.yours)}</td>
                    <td className="py-3.5 px-3 text-right tabular-nums font-bold">{fmtNGN(totals.paidOut)}</td>
                    <td className="py-3.5 px-3 text-right tabular-nums font-bold">{fmtNGN(totals.toCome)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Phone: each trip is a card with its five figures in a well. */}
            <ul className="md:hidden kp-rows">
              {trips.map(t => {
                const s = moneySplit({ collected: t.collected, karijeFee: t.karijeFee ?? 0, paidOut: t.paidOut });
                const isOpen = open === t.tripId;
                return (
                  <li key={t.tripId} className="px-4 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-bold truncate">{t.name}</div>
                        <div className="text-[13px] text-muted-foreground">{t.paidCount} of {t.squadSize || "—"} paid in full</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-bold tabular-nums">{fmtNGN(s.toCome)}</div>
                        <div className="text-xs text-muted-foreground">still to come</div>
                      </div>
                    </div>
                    <MoneyBar m={{ collected: s.collected, karijeFee: s.fee, paidOut: s.paidOut }} />
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px]">
                      <dt className="text-muted-foreground">Collected</dt><dd className="text-right tabular-nums">{fmtNGN(s.collected)}</dd>
                      <dt className="text-muted-foreground">Karije {feePercent}%</dt><dd className="text-right tabular-nums">−{fmtNGN(s.fee)}</dd>
                      <dt className="text-muted-foreground">Yours</dt><dd className="text-right tabular-nums font-bold">{fmtNGN(s.yours)}</dd>
                      <dt className="text-muted-foreground">Paid out</dt><dd className="text-right tabular-nums">{fmtNGN(s.paidOut)}</dd>
                    </dl>
                    <button type="button" onClick={() => setOpen(isOpen ? null : t.tripId)} aria-expanded={isOpen} className="kp-link mt-3 text-[13px]">
                      {isOpen ? "Hide payouts" : "Payouts and account"}
                    </button>
                    {isOpen && <div className="mt-3"><MoneyTripDetail tripId={t.tripId} /></div>}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Panel>

      <p className="text-[13px] text-muted-foreground max-w-[70ch]">
        {feeSentence(feePercent)} Karije holds what travellers pay until it pays you, so a trip that doesn't run can still be refunded.
      </p>
    </div>
  );
}

function MoneyTripDetail({ tripId }: { tripId: string }) {
  const { getIdToken } = useAuth();
  const [data, setData] = useState<(ProMoneyTrip & { payouts: ProPayout[] }) | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const token = getIdToken();
    if (!token) return;
    api.getProMoneyTrip(tripId, token).then(setData).catch(() => setFailed(true));
  }, [tripId, getIdToken]);

  if (failed) return <p className="text-[13px] text-muted-foreground">Couldn't load the payouts for this trip.</p>;
  if (!data) return <p className="text-[13px] text-muted-foreground">Loading payouts…</p>;

  return (
    <div className="kp-well !p-4 space-y-3 text-[13px]">
      {data.payoutAccount ? (
        <p>Pays out to <b>{data.payoutAccount.accountName}</b> · {data.payoutAccount.accountNo}</p>
      ) : (
        <p className="text-[#7a4a06]">No payout account on this trip yet. <Link to="/pro/setup" className="font-bold underline">Add one in settings</Link> before it's ready to pay out.</p>
      )}
      {data.payouts.length > 0 ? (
        <ul className="space-y-1.5">
          {data.payouts.map(p => (
            <li key={p.id} className="flex items-center gap-3">
              <span className="tabular-nums font-bold w-28">{fmtNGN(p.amount)}</span>
              <span className="flex-1 text-muted-foreground truncate">{p.note || "Payout"}</span>
              <span className="text-muted-foreground">{p.paid_at ? fmtDate(p.paid_at) : "Pending"}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">No payouts yet on this trip.</p>
      )}
    </div>
  );
}

const TAB_META: Record<ProNav, { title: string }> = {
  overview:  { title: "Overview" },
  trips:     { title: "Trips" },
  completed: { title: "Completed" },
  money:     { title: "Money" },
  templates: { title: "Templates" },
  profile:   { title: "Public page" },
  settings:  { title: "Settings" },
};

const isTab = (v: string | null): v is ProNav =>
  v === "overview" || v === "trips" || v === "completed" || v === "money" || v === "templates" || v === "profile" || v === "settings";

// ── Main page ─────────────────────────────────────────────────────────────────

const ProDashboard = () => {
  const navigate = useNavigate();
  const { user, loading: authLoading, getIdToken } = useAuth();
  const feePercent = useFeePercent();
  const [data, setData] = useState<DashboardData | null>(null);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState("");
  const [templates, setTemplates] = useState<TripTemplate[]>([]);
  const [details, setDetails] = useState<Record<string, AgencyTripDetail>>({});
  const [moneyTrips, setMoneyTrips] = useState<MoneyTrip[]>([]);
  const [moneyLoading, setMoneyLoading] = useState(!PREMIUM_LOCKED);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [flash, setFlash] = useState("");

  const [params] = useSearchParams();
  const raw = params.get("tab");
  const activeTab: ProNav = isTab(raw) ? raw : "overview";

  const load = useCallback(async () => {
    const token = getIdToken();
    if (!token) return;
    setFetching(true);
    setError("");
    try {
      const d = await api.getProDashboard(token);
      setData(d);
      // Each open trip's own page data carries its photo, who is holding a
      // place and until when, and its money — the overview is built from it.
      const ids = d.trips.filter(t => !t.completed_at && t.agent_id).slice(0, 12).map(t => t.id);
      const results = await Promise.allSettled(ids.map(id => api.getAgencyTrip(id, token)));
      const next: Record<string, AgencyTripDetail> = {};
      results.forEach((r, i) => { if (r.status === "fulfilled") next[ids[i]] = r.value; });
      setDetails(next);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not load the dashboard.";
      if (msg.includes("No agency") || (err as { status?: number })?.status === 404) {
        navigate("/pro/setup");
        return;
      }
      setError(msg);
    } finally {
      setFetching(false);
    }
  }, [getIdToken, navigate]);

  const loadMoney = useCallback(async () => {
    if (PREMIUM_LOCKED) return;
    const token = getIdToken();
    if (!token) return;
    try {
      const d = await api.getProMoney(token) as { trips: MoneyTrip[]; totals: MoneyTotals };
      setMoneyTrips(d.trips);
    } catch { setMoneyTrips([]); }
    finally { setMoneyLoading(false); }
  }, [getIdToken]);

  // Templates load beside the dashboard: a failure here is not a reason to
  // show an error where the trips and the money are.
  const loadTemplates = useCallback(async () => {
    const token = getIdToken();
    if (!token) return;
    try {
      const d = await api.listTripTemplates(token);
      setTemplates(d.templates ?? []);
    } catch {
      setTemplates([]);
    }
  }, [getIdToken]);

  async function removeTemplate(t: TripTemplate) {
    const token = getIdToken();
    if (!token) return;
    const before = templates;
    setTemplates(prev => prev.filter(x => x.id !== t.id));
    try {
      await api.deleteTripTemplate(t.id, token);
    } catch {
      setTemplates(before);
    }
  }

  /** Optimistic complete/reopen; puts the row back if the save fails. */
  async function setCompleted(trip: TripRow, completed: boolean) {
    const token = getIdToken();
    if (!token) return;
    const previous = trip.completed_at ?? null;
    setPendingIds(prev => new Set(prev).add(trip.id));
    setData(prev => prev && {
      ...prev,
      trips: prev.trips.map(t => t.id === trip.id ? { ...t, completed_at: completed ? Math.floor(Date.now() / 1000) : null } : t),
    });
    try {
      await api.updateAgencyTrip(trip.id, { completed }, token);
    } catch {
      setData(prev => prev && {
        ...prev,
        trips: prev.trips.map(t => t.id === trip.id ? { ...t, completed_at: previous } : t),
      });
    } finally {
      setPendingIds(prev => { const next = new Set(prev); next.delete(trip.id); return next; });
    }
  }

  async function runAction(a: Attention) {
    if (!a.action) return;
    if (a.action.kind === "copy") {
      navigator.clipboard?.writeText(a.action.url);
      setFlash("Link copied. Paste it in your WhatsApp groups.");
      return;
    }
    if (a.action.kind !== "remind") return;
    const token = getIdToken();
    if (!token) return;
    setBusyAction(a.key);
    setFlash("");
    try {
      const res = await api.remindAgencyTrip(a.action.tripId, a.action.ids, token);
      const reason = res.results?.[0]?.reason;
      setFlash(
        res.message ? res.message
        : res.sent ? `Reminder sent to ${res.sent} ${res.sent === 1 ? "person" : "people"}.`
        : reason === "too_soon" ? "Already chased in the last hour. Give it a moment."
        : reason === "unreachable" ? "No way to reach them yet: email delivery isn't set up."
        : "Nothing was sent."
      );
    } catch (e) {
      setFlash(e instanceof Error ? e.message : "Could not send the reminder.");
    } finally {
      setBusyAction(null);
    }
  }

  useEffect(() => {
    document.title = "Organiser dashboard · Karije";
    if (!authLoading && !user) navigate("/pro/setup");
  }, [authLoading, user, navigate]);

  useEffect(() => {
    if (user) { load(); loadTemplates(); loadMoney(); }
  }, [user, load, loadTemplates, loadMoney]);

  const trips = useMemo(() => data?.trips ?? [], [data]);
  const openTrips      = useMemo(() => trips.filter(t => !t.completed_at), [trips]);
  const completedTrips = useMemo(
    () => [...trips.filter(t => t.completed_at)].sort((a, b) => (b.completed_at ?? 0) - (a.completed_at ?? 0)),
    [trips],
  );

  const presentStatuses = useMemo(() => {
    const seen = new Set(openTrips.map(t => t.status));
    const ordered = STATUS_ORDER.filter(s => seen.has(s));
    const extra = [...seen].filter(s => !STATUS_ORDER.includes(s));
    return [...ordered, ...extra];
  }, [openTrips]);

  const visibleTrips = useMemo(() => {
    const q = search.trim().toLowerCase();
    return openTrips.filter(t => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (!q) return true;
      return `${t.title || ""} ${t.destination || ""} ${t.origin || ""}`.toLowerCase().includes(q);
    });
  }, [openTrips, statusFilter, search]);

  const agent = data?.agent ?? null;
  const hasPayoutAccount = !!(agent as { payout_account_no?: string | null } | null)?.payout_account_no;
  const attention = useMemo(() => buildAttention(openTrips, details, hasPayoutAccount), [openTrips, details, hasPayoutAccount]);
  const actionable = attention.filter(a => a.tone !== "info").length;

  const moneyTotals = useMemo(() => moneyTrips.reduce(
    (a, t) => ({ collected: a.collected + t.collected, karijeFee: a.karijeFee + (t.karijeFee ?? 0), paidOut: a.paidOut + t.paidOut }),
    { collected: 0, karijeFee: 0, paidOut: 0 },
  ), [moneyTrips]);
  const toCome = moneySplit(moneyTotals).toCome;

  const upcoming = useMemo(() => openTrips
    .filter(t => { const d = daysUntil(t.selected_date); return d !== null && d >= 0; })
    .sort((a, b) => String(a.selected_date).localeCompare(String(b.selected_date))), [openTrips]);
  const cardTrips = useMemo(() => {
    const dated = upcoming;
    const rest = openTrips.filter(t => !dated.includes(t));
    return [...dated, ...rest];
  }, [upcoming, openTrips]);

  if (authLoading || (!data && !error && user)) {
    return (
      <main className="min-h-screen bg-background grid place-items-center">
        <div className="w-8 h-8 rounded-full border-2 border-signal border-t-transparent animate-spin" />
      </main>
    );
  }
  if (!user) return null;

  const summary = data?.summary ?? null;
  const owing = openTrips.reduce((s, t) => {
    const d = details[t.id];
    return s + (d ? d.squad.filter(x => !x.paid && x.status !== "released").length : unpaidOf(t));
  }, 0);
  const owingTrips = openTrips.filter(t => {
    const d = details[t.id];
    return d ? d.squad.some(x => !x.paid && x.status !== "released") : unpaidOf(t) > 0;
  }).length;

  const finding =
    activeTab === "overview"
      ? openTrips.length === 0
        ? "Build a trip, share one link, and see who books and pays right here."
        : `${owing > 0 ? `${owing} ${owing === 1 ? "traveller is" : "travellers are"} still paying on ${owingTrips} ${owingTrips === 1 ? "trip" : "trips"}.` : "Everyone who booked has paid."}${!PREMIUM_LOCKED ? ` ${fmtNGN(toCome)} is still to come to you.` : ""}`
    : activeTab === "trips" ? `${openTrips.length} ${openTrips.length === 1 ? "trip" : "trips"} still running. Tick the circle once a trip has happened.`
    : activeTab === "completed" ? "Trips you've marked done. Share links and receipts keep working."
    : activeTab === "money" ? "What travellers paid, what Karije keeps, and what's yours."
    : activeTab === "templates" ? "A trip you run again: the same stops, only the dates move."
    : activeTab === "profile" ? "Your page on Karije: who you are, what's on sale, and photos from trips you've run."
    : "How you show up to travellers, and how Karije pays you.";

  return (
    <ProShell
      active={activeTab}
      title={TAB_META[activeTab].title}
      subtitle={finding}
      agent={agent}
      attentionCount={actionable}
      actions={
        <>
          {(activeTab === "overview" || activeTab === "trips" || activeTab === "money") && (
            <button
              onClick={() => { load(); loadMoney(); }}
              disabled={fetching}
              className="kp-btn-ghost !px-0 w-[38px]"
              title="Refresh"
              aria-label="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${fetching ? "animate-spin" : ""}`} />
            </button>
          )}
          <Link to="/pro/trips/new" className="kp-btn">
            <Plus className="w-4 h-4" strokeWidth={2.5} />
            New trip
          </Link>
        </>
      }
    >
      {error && (
        <div className="mb-6 rounded-xl bg-[#ffedea] text-[#831c1e] px-4 py-3 flex items-center justify-between gap-4 text-sm">
          <p>{error}</p>
          <button onClick={load} className="font-bold underline shrink-0">Retry</button>
        </div>
      )}

      {flash && (
        <p role="status" className="mb-5 rounded-xl bg-secondary/70 px-4 py-3 text-sm flex items-center justify-between gap-3">
          {flash}
          <button onClick={() => setFlash("")} className="text-muted-foreground hover:text-foreground text-[13px] font-bold shrink-0">Dismiss</button>
        </p>
      )}

      {/* ── Overview ─────────────────────────────────────────────────────── */}
      {activeTab === "overview" && summary && (
        <div className="flex flex-col gap-6 sm:gap-8">
          {/* On a phone the things to do come first, then the money. */}
          {!PREMIUM_LOCKED && (
            <section aria-labelledby="h-money-now" className="order-2 lg:order-none">
              <div className="flex items-baseline justify-between gap-4 mb-3">
                <h2 id="h-money-now" className="kp-h2">Your money</h2>
                <Link to="/pro/dashboard?tab=money" className="kp-link text-[13px]">By trip</Link>
              </div>
              <MoneyStrip m={moneyTotals} feePercent={feePercent} />
              <p className="text-[13px] text-muted-foreground mt-2.5">{feeSentence(feePercent)}</p>
            </section>
          )}

          <div className="contents lg:grid gap-6 lg:grid-cols-[minmax(0,1.7fr),minmax(0,1fr)] items-start">
            <Panel
              title="Needs you today"
              id="h-attention"
              className="order-1 lg:order-none"
              action={attention.length > 0 ? <span className="text-[13px] text-muted-foreground tabular-nums">{attention.length} {attention.length === 1 ? "thing" : "things"}</span> : undefined}
            >
              {attention.length === 0 ? (
                <p className="mx-5 mb-5 rounded-xl border border-dashed border-input px-4 py-4 text-[15px] text-muted-foreground">
                  {openTrips.length === 0 ? "Nothing yet. Build your first trip and this fills with who to chase." : "Nothing needs you right now. Everyone who booked has paid."}
                </p>
              ) : (
                <ul className="kp-rows pb-1">
                  {attention.slice(0, 7).map(a => (
                    <li key={a.key} className="flex items-center gap-3 px-5 py-3 min-h-[64px]">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${a.tone === "now" ? "bg-[#c4242a]" : a.tone === "soon" ? "bg-signal" : "bg-input"}`}
                        aria-label={a.tone === "now" ? "Urgent" : a.tone === "soon" ? "Soon" : "Worth doing"}
                      />
                      <div className="flex-1 min-w-0">
                        {a.tripId ? (
                          <Link to={`/pro/trips/${a.tripId}`} className="block text-[15px] font-bold leading-snug hover:underline underline-offset-2">{a.title}</Link>
                        ) : (
                          <p className="text-[15px] font-bold leading-snug">{a.title}</p>
                        )}
                        <p className="text-[13px] text-muted-foreground line-clamp-2">{a.detail}</p>
                      </div>
                      {a.action && (a.action.kind === "link" ? (
                        <Link to={a.action.to} className="kp-btn-ghost kp-btn-sm shrink-0">{a.action.label}</Link>
                      ) : (
                        <button type="button" onClick={() => runAction(a)} disabled={busyAction === a.key} className="kp-btn-ghost kp-btn-sm shrink-0">
                          {busyAction === a.key ? <Spinner className="w-3.5 h-3.5" /> : a.action.kind === "copy" ? <Link2 className="w-3.5 h-3.5" /> : null}
                          {a.action.label}
                        </button>
                      ))}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <div className="order-4 lg:order-none grid gap-6">
              <Panel title="Coming up" id="h-upcoming" action={<Link to="/pro/dashboard?tab=trips" className="kp-link text-[13px]">All trips</Link>}>
                {upcoming.length === 0 ? (
                  <p className="px-5 pb-5 text-[15px] text-muted-foreground">No dated trips ahead. Set a start date on a trip to see it here.</p>
                ) : (
                  <ul className="kp-rows pb-1">
                    {upcoming.slice(0, 3).map(t => {
                      const dd = new Date(`${t.selected_date}T12:00:00`);
                      const p = placesOf(t, details[t.id]);
                      return (
                        <li key={t.id}>
                          <Link to={`/pro/trips/${t.id}`} className="flex items-center gap-3 px-5 py-3 kp-row-link">
                            <span className="w-11 h-12 rounded-lg bg-secondary grid place-items-center text-center shrink-0 leading-none">
                              <span>
                                <span className="block text-[11px] font-bold text-muted-foreground uppercase">{dd.toLocaleDateString("en-NG", { month: "short" })}</span>
                                <span className="block font-display text-lg">{dd.getDate()}</span>
                              </span>
                            </span>
                            <span className="flex-1 min-w-0">
                              <span className="block text-[15px] font-bold truncate">{tripName(t)}</span>
                              <span className="block text-[13px] text-muted-foreground tabular-nums">{filledOf(p)} of {p.size} places taken · in {daysUntil(t.selected_date)} days</span>
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>

              <Panel title="Your share links" id="h-links">
                <dl className="grid grid-cols-2 border-t border-border/70">
                  {[
                    { label: "Link opens", value: String(summary.total_views), sub: "every open, all trips" },
                    { label: "Opened, then booked", value: summary.join_rate_pct !== null ? `${summary.join_rate_pct}%` : "—", sub: summary.join_rate_pct !== null ? "of link opens" : "no opens yet" },
                    { label: "Booked, then paid", value: summary.payment_rate_pct !== null ? `${summary.payment_rate_pct}%` : "—", sub: summary.payment_rate_pct !== null ? "paid in full" : "no bookings yet" },
                    { label: "Trips completed", value: String(summary.trips_completed), sub: "all time" },
                  ].map((s, i) => (
                    <div key={s.label} className={`px-5 py-3.5 ${i % 2 ? "border-l border-border/70" : ""} ${i > 1 ? "border-t border-border/70" : ""}`}>
                      <dt className="text-[13px] text-muted-foreground">{s.label}</dt>
                      <dd className={`kp-fig !text-lg ${s.value === "0" || s.value === "—" ? "text-muted-foreground" : ""}`}>{s.value}</dd>
                      <dd className="text-xs text-muted-foreground">{s.sub}</dd>
                    </div>
                  ))}
                </dl>
              </Panel>
            </div>
          </div>

          <section aria-labelledby="h-open-trips" className="order-3 lg:order-none">
            <div className="flex items-baseline justify-between gap-4 mb-3">
              <h2 id="h-open-trips" className="kp-h2">Open trips</h2>
              {openTrips.length > 0 && <Link to="/pro/dashboard?tab=trips" className="kp-link text-[13px]">Manage all {openTrips.length}</Link>}
            </div>
            {cardTrips.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-input px-6 py-10 text-center">
                <h3 className="kp-h2">Your first trip takes about five minutes</h3>
                <p className="text-[15px] text-muted-foreground mt-2 max-w-md mx-auto">
                  Set the price, add the days, share one link. Travellers book and pay in full or monthly; you see every naira here.
                </p>
                <Link to="/pro/trips/new" className="kp-btn mt-5"><Plus className="w-4 h-4" strokeWidth={2.5} /> Build a trip</Link>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {cardTrips.slice(0, 6).map(t => <TripCard key={t.id} t={t} d={details[t.id]} />)}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ── Trips ────────────────────────────────────────────────────────── */}
      {activeTab === "trips" && (
        <Panel className="overflow-hidden">
          {openTrips.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 sm:px-5 pt-3">
              <div className="kp-tabs flex-1 min-w-0">
                <button type="button" aria-pressed={statusFilter === "all"} onClick={() => setStatusFilter("all")}>
                  All <span className="tabular-nums text-muted-foreground font-normal">{openTrips.length}</span>
                </button>
                {presentStatuses.length > 1 && presentStatuses.map(s => {
                  const info = STATUS_MAP[s] ?? { label: s, tone: "neutral" as const };
                  return (
                    <button key={s} type="button" aria-pressed={statusFilter === s} onClick={() => setStatusFilter(s)}>
                      {info.label} <span className="tabular-nums text-muted-foreground font-normal">{openTrips.filter(t => t.status === s).length}</span>
                    </button>
                  );
                })}
              </div>
              <label className="relative w-full sm:w-64 pb-3 sm:pb-0">
                <span className="sr-only">Search trips</span>
                <Search className="w-4 h-4 absolute left-3 top-[13px] text-muted-foreground" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search trips" className="kp-input !h-10 !pl-9" />
              </label>
            </div>
          )}
          {openTrips.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <h2 className="kp-h2">No trips running</h2>
              <p className="text-[15px] text-muted-foreground mt-2 mb-5 max-w-sm mx-auto">Build a trip, share one link, and watch who books and pays, all from here.</p>
              <Link to="/pro/trips/new" className="kp-btn"><Plus className="w-4 h-4" strokeWidth={2.5} /> Build a trip</Link>
            </div>
          ) : visibleTrips.length === 0 ? (
            <p className="px-6 py-12 text-[15px] text-muted-foreground text-center">Nothing matches {search.trim() ? `"${search.trim()}"` : "that filter"}.</p>
          ) : (
            <div className="kp-rows mt-2 border-t border-border/70">
              {visibleTrips.map(t => (
                <TripListRow key={t.id} t={t} d={details[t.id]} variant="active" pending={pendingIds.has(t.id)} onToggleComplete={setCompleted} />
              ))}
            </div>
          )}
        </Panel>
      )}

      {/* ── Completed ────────────────────────────────────────────────────── */}
      {activeTab === "completed" && (
        <Panel className="overflow-hidden">
          {completedTrips.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <h2 className="kp-h2">Nothing marked done yet</h2>
              <p className="text-[15px] text-muted-foreground mt-2 max-w-sm mx-auto">
                Tick the circle on a trip in Trips once it has run. It moves here, out of your working list.
              </p>
            </div>
          ) : (
            <div className="kp-rows">
              {completedTrips.map(t => (
                <TripListRow key={t.id} t={t} d={details[t.id]} variant="completed" pending={pendingIds.has(t.id)} onToggleComplete={setCompleted} />
              ))}
            </div>
          )}
        </Panel>
      )}

      {activeTab === "money" && (PREMIUM_LOCKED ? <MoneyLocked /> : <MoneyTab trips={moneyTrips} feePercent={feePercent} loading={moneyLoading} />)}

      {/* ── Templates ────────────────────────────────────────────────────── */}
      {activeTab === "templates" && (
        <Panel className="overflow-hidden">
          {templates.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <h2 className="kp-h2">No templates yet</h2>
              <p className="text-[15px] text-muted-foreground mt-2 mb-5 max-w-md mx-auto">
                When you build a trip, tick <b className="text-foreground">Save as a template</b> before you create it.
                The next run starts from that shape instead of an empty day.
              </p>
              <Link to="/pro/trips/new" className="kp-btn-ink">Build a trip</Link>
            </div>
          ) : (
            <ul className="kp-rows">
              {templates.map(t => (
                <li key={t.id} className="px-4 sm:px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[15px] font-bold truncate">{t.name}</div>
                    <div className="text-[13px] text-muted-foreground mt-0.5 tabular-nums">
                      {t.city ? `${t.city} · ` : ""}{t.dayCount} {t.dayCount === 1 ? "day" : "days"} · {fmtNGN(t.perPerson)} a person · {t.squadSize} {t.squadSize === 1 ? "place" : "places"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link to={`/pro/trips/new?template=${t.id}`} className="kp-btn kp-btn-sm">Start a trip from this</Link>
                    <button onClick={() => removeTemplate(t)} aria-label={`Delete the ${t.name} template`} className="kp-btn-ghost kp-btn-sm">Delete</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {/* ── Settings ─────────────────────────────────────────────────────── */}
      {activeTab === "profile" && <ProfileEditor getToken={getIdToken} />}

      {activeTab === "settings" && agent && (
        <SettingsSummary agent={agent} email={user.email} feePercent={feePercent} />
      )}
    </ProShell>
  );
};

function SettingsSummary({ agent, email, feePercent }: { agent: DashboardData["agent"]; email: string; feePercent: number }) {
  const a = agent as DashboardData["agent"] & { payout_account_no?: string | null; payout_account_name?: string | null; tagline?: string };
  const name = a.agency_name || "";
  const logo = imageUrl(a.logo_image_id ? `/api/trip-image/${a.logo_image_id}` : null);
  const initials = name.trim().split(/\s+/).filter(Boolean).map((w: string) => w[0]).join("").slice(0, 2).toUpperCase() || "··";
  const example = 100000;
  const fee = Math.round(example * feePercent / 100);
  return (
    <div>
      <div className="kp-settings-row">
        <div>
          <h2 className="kp-h2">Your organisation</h2>
          <p className="kp-help">What travellers see on every trip link and flyer.</p>
        </div>
        <div className="kp-well space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-12 h-12 rounded-xl grid place-items-center overflow-hidden text-white font-display text-base shrink-0" style={{ backgroundColor: logo ? "#fff" : (a.color || "#161412") }}>
              {logo ? <img src={logo} alt="" className="w-full h-full object-contain" /> : initials}
            </span>
            <div className="min-w-0">
              <div className="font-bold truncate">{name}</div>
              {a.tagline && <div className="text-[13px] text-muted-foreground truncate">{a.tagline}</div>}
            </div>
          </div>
          <dl className="grid gap-2 text-sm">
            {[
              ["Sign-in email", email],
              ["Phone", a.phone],
              ["WhatsApp for travellers", a.wa_number || a.phone],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4"><dt className="text-muted-foreground">{k}</dt><dd className="font-semibold text-right truncate">{v || "—"}</dd></div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-2">
            <Link to="/pro/setup" className="kp-btn-ink kp-btn-sm">Edit profile and verification</Link>
            <Link to="/pro/dashboard?tab=profile" className="kp-btn-ghost kp-btn-sm">Public page and photos</Link>
          </div>
        </div>
      </div>

      <div className="kp-settings-row">
        <div>
          <h2 className="kp-h2">How Karije is paid</h2>
          <p className="kp-help">{feeSentence(feePercent)}</p>
        </div>
        <div className="kp-well">
          <p className="text-[15px]">On a trip that collects <b className="tabular-nums">{fmtNGN(example)}</b>:</p>
          <dl className="mt-3 grid gap-1.5 text-sm max-w-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Travellers pay</dt><dd className="tabular-nums">{fmtNGN(example)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Karije keeps {feePercent}%</dt><dd className="tabular-nums">−{fmtNGN(fee)}</dd></div>
            <div className="flex justify-between border-t border-border pt-1.5 font-bold"><dt>Karije pays you</dt><dd className="tabular-nums">{fmtNGN(example - fee)}</dd></div>
          </dl>
          <p className="kp-help mt-3">No card on file, no subscription, nothing to pay before a trip collects money.</p>
        </div>
      </div>

      <div className="kp-settings-row">
        <div>
          <h2 className="kp-h2">Payout account</h2>
          <p className="kp-help">Where Karije sends your share once a trip is paid up.</p>
        </div>
        <div className="kp-well flex flex-wrap items-center justify-between gap-3">
          {a.payout_account_no ? (
            <p className="text-sm"><b>{a.payout_account_name || "Account on file"}</b> · {a.payout_account_no}</p>
          ) : (
            <p className="text-sm"><Pill tone="warn">Not added</Pill> <span className="ml-2 text-muted-foreground">Payouts can't be sent until one is on file.</span></p>
          )}
          <Link to="/pro/setup" className="kp-btn-ghost kp-btn-sm">{a.payout_account_no ? "Change" : "Add account"}</Link>
        </div>
      </div>
    </div>
  );
}

export default ProDashboard;

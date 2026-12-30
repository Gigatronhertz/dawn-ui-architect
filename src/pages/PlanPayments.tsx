/**
 * Payments overview for someone running a trip they planned from a Karije
 * listing. Shows what Karije has collected, its fee, what has been sent to
 * the organiser and what's still to come; everyone who joined and what
 * they've paid; and lets the organiser ask for a refund or cancel the trip.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Nav } from "@/components/Nav";
import { useAuth } from "@/contexts/AuthContext";
import { api, type PlanPayments as Data, type PlanPaymentPerson } from "@/lib/api";

const naira = (n: number) => `₦${Math.round(n || 0).toLocaleString("en-NG")}`;
const STATUS: Record<PlanPaymentPerson["status"], { label: string; cls: string }> = {
  paid:           { label: "Paid in full",   cls: "bg-google-green/15 text-google-green" },
  paying_monthly: { label: "Paying monthly", cls: "bg-signal/25 text-foreground" },
  part_paid:      { label: "Part paid",      cls: "bg-signal/25 text-foreground" },
  not_paid:       { label: "Not paid yet",   cls: "bg-secondary text-muted-foreground" },
  released:       { label: "Place expired",  cls: "bg-secondary text-muted-foreground line-through" },
  refund_requested: { label: "Refund asked for", cls: "bg-signal/25 text-foreground" },
  refunded:       { label: "Refunded",       cls: "bg-secondary text-muted-foreground" },
};
const fmtDate = (sec: number) => new Date(sec * 1000).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });

export default function PlanPayments() {
  const { tripId = "" } = useParams();
  const { user, loading, getIdToken } = useAuth();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState<"all" | "paid" | "unpaid">("all");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!user) return;
    let live = true;
    (async () => {
      try {
        const token = await getIdToken();
        if (!token) throw new Error("Please sign in again.");
        const d = await api.getPlanPayments(tripId, token);
        if (live) setData(d);
      } catch (e) {
        if (live) setErr(e instanceof Error ? e.message : "Could not load payments.");
      }
    })();
    return () => { live = false; };
  }, [user, tripId, getIdToken, reload]);

  async function act(key: string, fn: (token: string) => Promise<unknown>) {
    setBusy(key); setActionErr("");
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      await fn(token);
      setReload(r => r + 1);
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally { setBusy(null); }
  }

  const askRefund = (p: PlanPaymentPerson) => {
    if (!window.confirm(`Ask Karije to refund ${p.name || "this person"} the ${naira(p.paidAmount)} they paid? Their place will be given up.`)) return;
    act(p.id, (t) => api.requestRefund(tripId, p.id, t));
  };

  const rows = useMemo(() => (data?.people || []).filter(p =>
    filter === "all" ? true : filter === "paid" ? p.status === "paid" : ["paying_monthly", "part_paid", "not_paid"].includes(p.status),
  ), [data, filter]);

  if (!loading && !user) return <Navigate to={`/login?next=${encodeURIComponent(`/my-plans/${tripId}/payments`)}`} replace />;

  return (
    <main className="min-h-screen bg-background text-foreground">
      <Nav />
      <div className="mx-auto max-w-4xl px-4 sm:px-6 pt-24 pb-28">
        <Link to="/my-plans" className="inline-flex items-center gap-1.5 text-sm font-bold underline underline-offset-4"><ArrowLeft className="w-4 h-4" aria-hidden="true" /> My plans</Link>
        {err && <p className="mt-6 rounded-[18px] bg-secondary p-4 text-sm" role="alert">{err}</p>}
        {!data && !err && <p className="mt-6 text-sm text-muted-foreground">Loading…</p>}
        {data && (
          <>
            <h1 className="mt-4 font-display text-3xl sm:text-4xl leading-tight">{data.name}</h1>
            <p className="mt-1 text-muted-foreground">Payments overview{data.date ? ` · ${new Date(`${data.date}T12:00:00`).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })}` : ""}{data.squadSize ? ` · ${data.squadSize} places` : ""}</p>

            {data.cancelled && (
              <div className="mt-6 rounded-[18px] bg-secondary p-4" role="status">
                <div className="font-bold">You cancelled this {data.kind} on {fmtDate(data.cancelled.at)}.</div>
                <p className="text-sm mt-1">Nobody else can join or pay. Karije is refunding everyone who paid{data.totals.refundRequests ? `: ${data.totals.refundRequests} still to refund` : ", and all refunds are done"}.</p>
              </div>
            )}

            {data.karijeRuns && (
              <div className="mt-6 rounded-[18px] bg-secondary p-4">
                <div className="font-bold">Karije runs this {data.kind}</div>
                <p className="text-sm mt-1">Everyone pays Karije and Karije looks after it. You can see who has joined and paid here. Want to run your own trips and get paid? <Link to="/pro/login?mode=signup" className="font-bold underline underline-offset-4">Become an organiser</Link></p>
              </div>
            )}
            {data.money && <section aria-labelledby="money-h" className="mt-6 rounded-[22px] bg-foreground text-background p-5">
              <h2 id="money-h" className="font-display text-xl">Your money</h2>
              <p className="text-sm opacity-80 mt-1">Everyone pays Karije. We keep a {data.money.feePercent}% fee and send you the rest.</p>
              <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { k: "Collected", v: naira(data.money.collected) },
                  { k: `Karije fee (${data.money.feePercent}%)`, v: naira(data.money.karijeFee) },
                  { k: "Sent to you", v: naira(data.money.paidOut) },
                  { k: "Still to come", v: naira(data.money.outstanding) },
                ].map(c => (
                  <div key={c.k} className="rounded-[16px] bg-background/10 p-3">
                    <dt className="text-xs opacity-80">{c.k}</dt>
                    <dd className="font-display text-xl tabular-nums mt-0.5">{c.v}</dd>
                  </div>
                ))}
              </dl>
              {data.money.payouts.length > 0 && (
                <ul className="mt-4 space-y-1 text-sm">
                  {data.money.payouts.map((x, i) => (
                    <li key={i} className="flex justify-between gap-3"><span>{x.at ? fmtDate(x.at) : "Sent"}{x.reference ? ` · ref ${x.reference}` : ""}</span><b className="tabular-nums">{naira(x.amount)}</b></li>
                  ))}
                </ul>
              )}
              <p className="text-sm mt-4"><Link to="/my-plans?tab=details#payout" className="font-bold underline underline-offset-4">Where we send your money</Link></p>
            </section>}

            <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { k: "Still to pay", v: naira(Math.max(0, data.totals.expected - data.totals.collected)) },
                { k: "Expected", v: naira(data.totals.expected) },
                { k: "Paid in full", v: `${data.totals.paidInFull} of ${data.totals.joined}` },
                data.genderPrices
                  ? { k: "Men · women", v: `${data.totals.men} · ${data.totals.women}` }
                  : { k: "Joined", v: String(data.totals.joined) },
              ].map(c => (
                <div key={c.k} className="rounded-[18px] bg-secondary p-4">
                  <div className="text-xs text-muted-foreground">{c.k}</div>
                  <div className="font-display text-xl tabular-nums mt-0.5">{c.v}</div>
                </div>
              ))}
            </div>
            {data.genderPrices && <p className="mt-3 text-sm text-muted-foreground">Prices: men {naira(data.genderPrices.male)}, women {naira(data.genderPrices.female)}.</p>}
            <p className="mt-1 text-sm text-muted-foreground">Monthly payments: {data.monthly ? "on" : "off"}.</p>

            <div role="radiogroup" aria-label="Show" className="mt-6 flex gap-2">
              {(["all", "paid", "unpaid"] as const).map(f => (
                <button key={f} type="button" role="radio" aria-checked={filter === f} onClick={() => setFilter(f)}
                  className={`rounded-full px-4 py-2 text-sm font-bold ${filter === f ? "bg-foreground text-background" : "bg-secondary"}`}>
                  {f === "all" ? "Everyone" : f === "paid" ? "Paid" : "Still to pay"}
                </button>
              ))}
            </div>

            {rows.length === 0 ? (
              <p className="mt-6 text-sm text-muted-foreground">{data.people.length ? "Nobody here." : "Nobody has joined yet. Share the trip link with your group."}</p>
            ) : (
              <ul className="mt-4 space-y-2">
                {rows.map((p) => (
                  <li key={p.id} className="rounded-[18px] border border-border p-4 flex flex-wrap items-start gap-x-4 gap-y-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-bold">{p.name || "Someone"}{p.gender && <span className="ml-2 text-xs font-bold rounded-full bg-secondary px-2 py-0.5 align-middle">{p.gender === "male" ? "Male" : "Female"}</span>}</div>
                      <div className="text-sm text-muted-foreground truncate">{[p.email, p.phone].filter(Boolean).join(" · ") || "No contact details"}</div>
                      {p.ticketCode && <div className="text-sm mt-1">Ticket <b className="tabular-nums tracking-wide">{p.ticketCode}</b></div>}
                    </div>
                    <div className="text-right">
                      <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold ${STATUS[p.status].cls}`}>{STATUS[p.status].label}</span>
                      <div className="text-sm tabular-nums mt-1">{p.status === "refunded" ? "Money sent back" : `${naira(p.paidAmount)} of ${naira(p.price)}`}</div>
                      {p.paidAmount > 0 && !data.karijeRuns && !["refund_requested", "refunded"].includes(p.status) && !data.cancelled && (
                        <button type="button" onClick={() => askRefund(p)} disabled={busy === p.id}
                          className="mt-2 text-sm font-bold underline underline-offset-4 disabled:opacity-50">
                          {busy === p.id ? "Asking…" : "Dropped out? Ask for a refund"}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {actionErr && <p className="mt-4 rounded-[18px] bg-secondary p-4 text-sm" role="alert">{actionErr}</p>}
            <p className="mt-6"><Link to={`/plan/${data.tripId}`} className="text-sm font-bold underline underline-offset-4">Open the page your group sees</Link></p>

            {!data.cancelled && !data.karijeRuns && (
              <section aria-labelledby="cancel-h" className="mt-10 rounded-[18px] border border-border p-5">
                <h2 id="cancel-h" className="font-display text-xl">Can't go ahead?</h2>
                <p className="text-sm text-muted-foreground mt-1">Cancel the {data.kind}: nobody else can join or pay, we email everyone, and Karije refunds whoever has paid.</p>
                {!cancelOpen ? (
                  <button type="button" onClick={() => setCancelOpen(true)} className="mt-3 rounded-full bg-secondary px-4 py-2 text-sm font-bold">Cancel this {data.kind}</button>
                ) : (
                  <div className="mt-3 space-y-3">
                    <label className="block text-sm font-bold" htmlFor="cancel-reason">Tell your group why (optional)</label>
                    <textarea id="cancel-reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={500} rows={2}
                      className="w-full rounded-[14px] bg-secondary px-3 py-2 text-sm" placeholder="The venue is closed that weekend" />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={busy === "cancel"}
                        onClick={() => act("cancel", (t) => api.cancelMyPlan(tripId, reason.trim(), t)).then(() => setCancelOpen(false))}
                        className="rounded-full bg-destructive text-destructive-foreground px-4 py-2 text-sm font-bold disabled:opacity-50">
                        {busy === "cancel" ? "Cancelling…" : `Yes, cancel and refund everyone`}
                      </button>
                      <button type="button" onClick={() => setCancelOpen(false)} className="rounded-full bg-secondary px-4 py-2 text-sm font-bold">Keep it</button>
                    </div>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}

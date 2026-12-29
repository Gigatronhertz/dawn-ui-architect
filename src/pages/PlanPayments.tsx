/**
 * Payments overview for someone running a trip they planned from a Karije
 * listing. Admin switches it on per person ("Organiser view"). Shows everyone
 * who joined, which ticket they chose, what they've paid, and their ticket code.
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
};

export default function PlanPayments() {
  const { tripId = "" } = useParams();
  const { user, loading, getIdToken } = useAuth();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState<"all" | "paid" | "unpaid">("all");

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
  }, [user, tripId, getIdToken]);

  const rows = useMemo(() => (data?.people || []).filter(p =>
    filter === "all" ? true : filter === "paid" ? p.status === "paid" : p.status !== "paid" && p.status !== "released",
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

            <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { k: "Collected", v: naira(data.totals.collected) },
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
                {rows.map((p, i) => (
                  <li key={i} className="rounded-[18px] border border-border p-4 flex flex-wrap items-start gap-x-4 gap-y-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-bold">{p.name || "Someone"}{p.gender && <span className="ml-2 text-xs font-bold rounded-full bg-secondary px-2 py-0.5 align-middle">{p.gender === "male" ? "Male" : "Female"}</span>}</div>
                      <div className="text-sm text-muted-foreground truncate">{[p.email, p.phone].filter(Boolean).join(" · ") || "No contact details"}</div>
                      {p.ticketCode && <div className="text-sm mt-1">Ticket <b className="tabular-nums tracking-wide">{p.ticketCode}</b></div>}
                    </div>
                    <div className="text-right">
                      <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold ${STATUS[p.status].cls}`}>{STATUS[p.status].label}</span>
                      <div className="text-sm tabular-nums mt-1">{naira(p.paidAmount)} of {naira(p.price)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-6"><Link to={`/plan/${data.tripId}`} className="text-sm font-bold underline underline-offset-4">Open the page your group sees</Link></p>
          </>
        )}
      </div>
    </main>
  );
}

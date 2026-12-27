/**
 * Flights. Karije doesn't sell tickets itself yet, so this takes the trip
 * details, Karije's team prices it with a ticketing partner, and the price
 * comes back here. For a flight two or more months away the traveller can
 * ask to pay small small, in monthly parts finished before the flight.
 */
import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { Nav } from "@/components/Nav";
import { useAuth } from "@/contexts/AuthContext";
import { flights, money, type FlightRequest } from "@/lib/together";

const input = "tv-field";
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const fmt = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
const monthsUntil = (s: string) => Math.floor((Date.parse(s) - Date.now()) / (30 * 86400000));

export default function Flights() {
  const { user, loading } = useAuth();
  const [list, setList] = useState<FlightRequest[] | null>(null);
  const [f, setF] = useState({ origin: "Lagos", destination: "", departOn: "", returnOn: "", adults: 1, cabin: "economy", payPlan: "full" as "full" | "monthly", months: 3 });
  const [err, setErr] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => { document.title = "Flights · Karije"; }, []);
  useEffect(() => { if (user) flights.list().then((r) => setList(r.requests)).catch(() => setList([])); }, [user]);
  if (loading) return <main className="min-h-screen bg-background" />;
  if (!user) return <Navigate to="/login?next=/flights" replace />;

  const maxMonths = f.departOn ? Math.min(6, monthsUntil(f.departOn)) : 0;
  async function send() {
    setErr("");
    try {
      await flights.request({ ...f, returnOn: f.returnOn || undefined, months: f.payPlan === "monthly" ? f.months : undefined });
      setSent(true); setList((await flights.list()).requests);
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not send it."); }
  }

  return (
    <main className="min-h-screen bg-background pb-24">
      <Nav />
      <div className="mx-auto max-w-3xl px-4 tv-page-head">
        <h1 className="font-display text-[40px] md:text-[52px] leading-none tracking-[-0.02em]">Flights</h1>
        <p className="text-[17px] mt-3 max-w-xl">Tell us where and when. Karije's team finds the fare and sends you the price, usually the same day. Booking more than two months ahead? Pay small small, finished before you fly.</p>

        {sent ? (
          <div className="tv-panel p-6 mt-7">
            <p className="font-display text-xl">Got it. We'll send the price to {user.email}.</p>
            <button type="button" onClick={() => setSent(false)} className="kj-btn-outline text-sm mt-3">Ask about another flight</button>
          </div>
        ) : (
          <div className="tv-panel p-5 lg:p-6 mt-7 space-y-5">
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block text-sm font-bold">From<input className={`${input} mt-1`} value={f.origin} onChange={(e) => setF({ ...f, origin: e.target.value })} /></label>
              <label className="block text-sm font-bold">To<input className={`${input} mt-1`} value={f.destination} placeholder="e.g. Accra" onChange={(e) => setF({ ...f, destination: e.target.value })} /></label>
              <label className="block text-sm font-bold">Leaving<input type="date" min={day(1)} className={`${input} mt-1`} value={f.departOn} onChange={(e) => setF({ ...f, departOn: e.target.value })} /></label>
              <label className="block text-sm font-bold">Coming back (optional)<input type="date" min={f.departOn || day(1)} className={`${input} mt-1`} value={f.returnOn} onChange={(e) => setF({ ...f, returnOn: e.target.value })} /></label>
              <label className="block text-sm font-bold">Travellers
                <select className={`${input} mt-1`} value={f.adults} onChange={(e) => setF({ ...f, adults: Number(e.target.value) })}>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label className="block text-sm font-bold">Cabin
                <select className={`${input} mt-1`} value={f.cabin} onChange={(e) => setF({ ...f, cabin: e.target.value })}>
                  <option value="economy">Economy</option><option value="business">Business</option>
                </select>
              </label>
            </div>
            <fieldset>
              <legend className="tv-label">How do you want to pay?</legend>
              <div className="tv-seg max-w-md">
                <button type="button" aria-pressed={f.payPlan === "full"} onClick={() => setF({ ...f, payPlan: "full" })}>All at once</button>
                <button type="button" aria-pressed={f.payPlan === "monthly"} disabled={maxMonths < 2} onClick={() => setF({ ...f, payPlan: "monthly", months: Math.min(f.months, maxMonths) })} className="disabled:opacity-50">Small small, monthly</button>
              </div>
              {!f.departOn && <p className="text-sm text-muted-foreground mt-2">Pick a date to see if you can pay monthly.</p>}
              {f.departOn && maxMonths < 2 && <p className="text-sm text-muted-foreground mt-2">Monthly payments need a flight at least two months away.</p>}
              {f.payPlan === "monthly" && maxMonths >= 2 && (
                <label className="block text-sm font-bold mt-3">Over
                  <select className={`${input} mt-1 !w-auto`} value={f.months} onChange={(e) => setF({ ...f, months: Number(e.target.value) })}>
                    {Array.from({ length: maxMonths - 1 }, (_, i) => i + 2).map((n) => <option key={n} value={n}>{n} months</option>)}
                  </select>
                </label>
              )}
            </fieldset>
            {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
            <button type="button" onClick={send} className="kj-btn w-full sm:w-auto !py-3.5 !px-8">Get a price</button>
          </div>
        )}

        <section className="mt-12" aria-labelledby="h-asked">
          <h2 id="h-asked" className="font-display text-[26px] leading-tight mb-4">Your flight requests</h2>
          {list === null ? <p className="text-[15px] text-muted-foreground" role="status">Loading…</p> : list.length === 0 ? <p className="tv-soft px-5 py-4 text-[15px]">None yet. Ask about a flight above and the price comes back here.</p> : (
            <ul className="space-y-3">
              {list.map((r) => (
                <li key={r.id} className="tv-panel p-5">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-display text-xl leading-tight">{r.origin} to {r.destination}</p>
                    <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-bold ${r.status === "quoted" ? "bg-signal text-ink" : "bg-secondary"}`}>{r.status === "quoted" ? "Priced" : "Finding the fare"}</span>
                  </div>
                  <p className="text-sm text-muted-foreground">{fmt(r.departOn)}{r.returnOn ? ` to ${fmt(r.returnOn)}` : ", one way"} · {r.adults} traveller{r.adults === 1 ? "" : "s"} · {r.payPlan === "monthly" ? `monthly over ${r.months} months` : "pay in full"}</p>
                  <p className="text-[15px] mt-3">{r.status === "quoted" && r.quote ? <>Price: <b>{money(r.quote)}</b>{r.payPlan === "monthly" && r.months ? <> · about {money(Math.ceil(r.quote / r.months))} a month</> : null}{r.quoteNote ? ` · ${r.quoteNote}` : ""}</> : "We're finding the fare."}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}

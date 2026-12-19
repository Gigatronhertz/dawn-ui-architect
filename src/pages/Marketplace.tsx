/**
 * Trips by Karije Pro organisers: every verified agency's open trips in one
 * place, with each agency's rating from people who went.
 */
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Nav } from "@/components/Nav";
import { api, imageUrl, type AgencyListing } from "@/lib/api";
import { reviews } from "@/lib/together";
import { Stars } from "@/components/trip/ReviewsBlock";
import { GIGM_CITIES as CITIES } from "@/lib/cities";

const fmtNGN = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const fmt = (s: string | null) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString("en-NG", { day: "numeric", month: "short" }) : "Pick a date");

export default function Marketplace() {
  const [trips, setTrips] = useState<AgencyListing[] | null>(null);
  const [rated, setRated] = useState<Record<string, { avg: number; count: number }>>({});
  const [city, setCity] = useState("");
  const [sort, setSort] = useState<"soon" | "price">("soon");

  useEffect(() => { document.title = "Trips by organisers · Karije"; }, []);
  useEffect(() => {
    api.getListings(city || undefined).then((r) => {
      setTrips(r.agencyTrips);
      const ids = [...new Set(r.agencyTrips.map((t) => t.agentId).filter(Boolean) as string[])];
      if (ids.length) reviews.summary("agency", ids).then((s) => setRated(s.summary)).catch(() => {});
    }).catch(() => setTrips([]));
  }, [city]);

  const list = useMemo(() => [...(trips || [])].sort((a, b) =>
    sort === "price" ? a.perPerson - b.perPerson : (a.date || "9999").localeCompare(b.date || "9999")), [trips, sort]);

  return (
    <main className="min-h-screen bg-background pb-24">
      <Nav />
      <div className="mx-auto max-w-6xl px-5 pt-8">
        <h1 className="font-display text-3xl md:text-4xl">Trips by organisers</h1>
        <p className="text-muted-foreground mt-2 max-w-xl">Group trips run by verified travel organisers on Karije Pro. Join on your own or bring your squad, and pay in full or monthly where the organiser allows it.</p>
        <div className="flex flex-wrap gap-2 mt-6">
          <select aria-label="Where" className="rounded-xl bg-secondary px-3 py-2.5 text-sm" value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="">Everywhere</option>
            {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button type="button" aria-pressed={sort === "soon"} onClick={() => setSort("soon")} className={`kj-chip ${sort === "soon" ? "is-active" : ""}`}>Soonest</button>
          <button type="button" aria-pressed={sort === "price"} onClick={() => setSort("price")} className={`kj-chip ${sort === "price" ? "is-active" : ""}`}>Lowest price</button>
        </div>
        {trips === null ? <p className="mt-8 text-muted-foreground">Loading…</p> : list.length === 0 ? (
          <p className="mt-8 text-muted-foreground">No organiser trips {city ? `in ${city} ` : ""}right now. <Link to="/start" className="underline underline-offset-4">Build your own trip</Link> instead.</p>
        ) : (
          <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((t) => {
              const r = t.agentId ? rated[t.agentId] : undefined;
              const pic = t.imageId ? imageUrl(`/api/trip-image/${t.imageId}`) : null;
              return (
                <li key={t.id}>
                  <Link to={t.href} className="block group">
                    <div className="aspect-[4/3] rounded-2xl overflow-hidden" style={{ background: t.colorFallback }}>
                      {pic && <img src={pic} alt="" loading="lazy" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />}
                    </div>
                    <p className="font-display text-lg mt-3 leading-tight">{t.name}</p>
                    <p className="text-sm text-muted-foreground">{t.location} · {t.days} {t.days === 1 ? "day" : "days"} · {fmt(t.date)}</p>
                    <p className="text-sm mt-1 flex items-center gap-2 flex-wrap">
                      <b>{fmtNGN(t.perPerson)}</b> <span className="text-muted-foreground">per person · by {t.agency}</span>
                      {r && <span className="inline-flex items-center gap-1"><Stars value={r.avg} size={13} /> <span className="text-muted-foreground">({r.count})</span></span>}
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}

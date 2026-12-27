/**
 * /trips/organisers — trips run by verified organisers on Karije, with each
 * organiser's rating from people who went. Travellers pay for their own
 * place, in full or monthly where the organiser allows it.
 */
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Nav } from "@/components/Nav";
import { SiteFooter } from "@/components/home/SiteFooter";
import { OrganiserCredits } from "@/components/OrganiserCredits";
import { api, imageUrl, type AgencyListing } from "@/lib/api";
import { reviews } from "@/lib/together";
import { Stars } from "@/components/trip/ReviewsBlock";
import { GIGM_CITIES as CITIES } from "@/lib/cities";
import { useReveal } from "@/lib/reveal";
import { OBUDU_PHOTO } from "@/lib/photos";
import { CANOPY_WALK_PHOTO, HILLTOP_GROUP_PHOTO, OLUMO_ROCK_PHOTO, TARKWA_BAY_PHOTO } from "@/lib/organiserPhotos";

const fmtNGN = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const fmt = (s: string | null) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString("en-NG", { day: "numeric", month: "short" }) : "Dates to be set");

function TripTile({ t, rating, big }: { t: AgencyListing; rating?: { avg: number; count: number }; big?: boolean }) {
  const pic = t.imageId ? imageUrl(`/api/trip-image/${t.imageId}`) : null;
  return (
    <li className={`org-mk-trip${big ? " is-big" : ""}`}>
      <Link to={t.href} className="org-mk-trip-link">
        <div className="org-mk-trip-pic" style={{ background: t.colorFallback }}>
          <span className="org-mk-fallback" aria-hidden="true">{t.location.split(",")[0]}</span>
          {pic && <img src={pic} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
          <span className="org-mk-date">{fmt(t.date)}</span>
        </div>
        <div className="org-mk-trip-body">
          <h3>{t.name}</h3>
          <p className="org-mk-where">{t.location} · {t.days} {t.days === 1 ? "day" : "days"}{t.groupMax ? ` · up to ${t.groupMax} people` : ""}</p>
          {big && t.tagline && <p className="org-mk-tag">{t.tagline}</p>}
          <p className="org-mk-price"><b>{fmtNGN(t.perPerson)}</b> per person</p>
          <p className="org-mk-by">
            by {t.agency}
            {rating && <span className="inline-flex items-center gap-1"><Stars value={rating.avg} size={14} /> ({rating.count})</span>}
          </p>
        </div>
      </Link>
    </li>
  );
}

export default function Marketplace() {
  const [trips, setTrips] = useState<AgencyListing[] | null>(null);
  const [rated, setRated] = useState<Record<string, { avg: number; count: number }>>({});
  const [city, setCity] = useState("");
  const [sort, setSort] = useState<"soon" | "price">("soon");
  useReveal([trips === null, trips?.length ?? 0]);

  useEffect(() => { document.title = "Trips by organisers · Karije"; }, []);
  useEffect(() => {
    setTrips(null);
    api.getListings(city || undefined).then((r) => {
      setTrips(r.agencyTrips);
      const ids = [...new Set(r.agencyTrips.map((t) => t.agentId).filter(Boolean) as string[])];
      if (ids.length) reviews.summary("agency", ids).then((s) => setRated(s.summary)).catch(() => {});
    }).catch(() => setTrips([]));
  }, [city]);

  const list = useMemo(() => [...(trips || [])].sort((a, b) =>
    sort === "price" ? a.perPerson - b.perPerson : (a.date || "9999").localeCompare(b.date || "9999")), [trips, sort]);

  return (
    <main className="home bg-background text-foreground">
      <Nav />

      {/* First screen: what this is, beside three places organisers take people */}
      <section className="org-mk-hero" aria-labelledby="h-top">
        <div className="org-mk-hero-text">
          <h1 id="h-top" className="org-mk-h1 home-load">Trips by organisers</h1>
          <p className="home-lead home-load">Group trips run by verified organisers across Nigeria. Go on your own or bring your squad, and pay for your place in full, or monthly where the organiser allows it.</p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4 mt-8 home-load">
            <a href="#trips" className="home-btn">See the trips</a>
            <Link to="/start/explore?view=list&tab=trips" className="org-mk-link">Trips we run</Link>
          </div>
        </div>
        <div className="org-mk-mosaic home-load">
          <figure className="is-a"><img src={TARKWA_BAY_PHOTO} alt="Tarkwa Bay beach, Lagos" width={1600} height={900} /><figcaption>Tarkwa Bay, Lagos</figcaption></figure>
          <figure className="is-b"><img src={OLUMO_ROCK_PHOTO} alt="Visitors at Olumo Rock, Abeokuta" width={1600} height={1064} /><figcaption>Olumo Rock, Abeokuta</figcaption></figure>
          <figure className="is-c"><img src={CANOPY_WALK_PHOTO} alt="The canopy walk at the Lekki Conservation Centre" width={1600} height={1181} /><figcaption>Lekki canopy walk</figcaption></figure>
        </div>
      </section>

      {/* The trips */}
      <section id="trips" className="home-wrap org-mk-list" aria-labelledby="h-trips">
        <div className="org-mk-bar">
          <h2 data-rise id="h-trips" className="org-h2">{city ? `Open trips from ${city}` : "Open trips"}</h2>
          <div data-rise className="org-mk-filters">
            <select aria-label="Where from" className="org-mk-select" value={city} onChange={(e) => setCity(e.target.value)}>
              <option value="">Everywhere</option>
              {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <button type="button" aria-pressed={sort === "soon"} onClick={() => setSort("soon")} className={`kj-chip ${sort === "soon" ? "is-active" : ""}`}>Soonest</button>
            <button type="button" aria-pressed={sort === "price"} onClick={() => setSort("price")} className={`kj-chip ${sort === "price" ? "is-active" : ""}`}>Lowest price</button>
          </div>
        </div>

        {trips === null ? (
          <ul className="org-mk-grid" aria-busy="true" aria-label="Loading trips">
            {[0, 1, 2].map((i) => <li key={i} className="org-mk-skel" />)}
          </ul>
        ) : list.length === 0 ? (
          <div className="org-mk-empty">
            <img data-rise src={OBUDU_PHOTO} alt="The Obudu Mountains, Cross River" loading="lazy" />
            <div>
              <h3 data-rise>No organiser trips {city ? `from ${city} ` : ""}right now</h3>
              <p data-rise className="home-p">New trips go up here as organisers are verified. In the meantime, join a trip Karije runs itself, or build your own with your squad.</p>
              <div data-rise className="flex flex-wrap items-center gap-x-6 gap-y-3 mt-8">
                <Link to="/start/explore?view=list&tab=trips" className="home-btn">See trips we run</Link>
                {city ? <button type="button" className="home-link" onClick={() => setCity("")}>Look everywhere</button> : <Link to="/start" className="home-link">Build your own trip</Link>}
              </div>
            </div>
          </div>
        ) : (
          <ul className="org-mk-grid">
            {list.map((t, i) => <TripTile key={t.id} t={t} big={i === 0 && list.length > 2} rating={t.agentId ? rated[t.agentId] : undefined} />)}
          </ul>
        )}
      </section>

      {/* How paying works on an organiser's trip */}
      <section className="org-mk-pay" aria-labelledby="h-pay">
        <div className="home-wrap">
          <h2 data-rise id="h-pay" className="org-h2">Pay for your own place</h2>
          <ul className="org-mk-pay-list">
            <li data-rise><h3>In full or small small</h3><p>Monthly payments that finish before the trip, where the organiser allows it.</p></li>
            <li data-rise><h3>Held until the trip</h3><p>Karije holds your money until the trip and sends the reminders, so nobody has to chase anybody.</p></li>
            <li data-rise><h3>Nothing on top</h3><p>You pay the organiser's price. Joining a trip is free.</p></li>
          </ul>
        </div>
      </section>

      {/* For people who run trips */}
      <section className="home-wrap org-mk-run" aria-labelledby="h-run">
        <div>
          <h2 data-rise id="h-run" className="org-h2">Run trips? Sell them on Karije</h2>
          <p data-rise className="home-p">A page for your trip, people pay in full or small small, and you get paid to your bank. Free to list, 2% when you sell, never more than ₦30,000 a month.</p>
          <Link data-rise to="/pro" className="home-btn is-ink mt-8">Karije for organisers</Link>
        </div>
        <img data-rise src={HILLTOP_GROUP_PHOTO} alt="A group gathered on a hilltop in Nigeria, listening to their guide" loading="lazy" />
      </section>

      <OrganiserCredits srcs={[TARKWA_BAY_PHOTO, OLUMO_ROCK_PHOTO, CANOPY_WALK_PHOTO, HILLTOP_GROUP_PHOTO]} />
      <SiteFooter />
    </main>
  );
}

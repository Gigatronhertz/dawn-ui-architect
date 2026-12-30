/**
 * /trips/organisers — the organisers first, then everything they're running.
 *
 * Each organiser is a photograph of their most recent trip with their name
 * set large on it, like the name painted on the side of a bus; tap one and
 * you're on their profile (/o/:handle) with their trips, gallery and reviews.
 * Below, every open trip by an organiser, filterable by city.
 */
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { Nav } from "@/components/Nav";
import { SiteFooter } from "@/components/home/SiteFooter";
import { OrganiserCredits } from "@/components/OrganiserCredits";
import { Doodle, Stamp, CORAL, PAPER } from "@/components/home/Drawings";
import { api, imageUrl, organisersApi, type AgencyListing, type OrganiserCard } from "@/lib/api";
import { GIGM_CITIES as CITIES } from "@/lib/cities";
import { useReveal } from "@/lib/reveal";
import { organiserLine } from "@/lib/organiserLine";
import { HILLTOP_GROUP_PHOTO, IDANRE_SUMMIT_PHOTO } from "@/lib/organiserPhotos";
import "@/styles/organisers.css";

const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const fmtDay = (s: string | null) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" }) : "Date to come");

function OrganiserTile({ o, i }: { o: OrganiserCard; i: number }) {
  const pic = imageUrl(o.coverUrl);
  const logo = imageUrl(o.logoUrl);
  // A rhythm of sizes down the mosaic: a big one, two tall, then wides.
  const size = ["is-xl", "is-tall", "is-tall", "is-wide", "is-std", "is-std"][i % 6];
  return (
    <li className={`og-tile ${size}`} data-rise>
      <Link to={`/o/${o.handle}`} className="og-tile-link" aria-label={`${o.name}: ${organiserLine(o)}`}>
        <div className="og-tile-pic" style={{ background: o.color || "#15120f" }}>
          {pic ? <img src={pic} alt="" loading={i < 2 ? "eager" : "lazy"} /> : <span className="og-tile-blank" aria-hidden="true">{o.name}</span>}
        </div>
        <div className="og-tile-text">
          {logo && <img src={logo} alt="" className="og-tile-logo" />}
          <h3 className="og-tile-name">{o.name}</h3>
          <p className="og-tile-line">{organiserLine(o)}</p>
          {o.latestTripTitle && <p className="og-tile-latest">Latest: {o.latestTripTitle}</p>}
        </div>
        <span className="og-tile-go" aria-hidden="true"><ArrowUpRight /></span>
      </Link>
    </li>
  );
}

function TripRow({ t }: { t: AgencyListing }) {
  const pic = t.imageId ? imageUrl(`/api/trip-image/${t.imageId}`) : null;
  const monthly = t.monthly ? Math.ceil(t.perPerson / t.monthly.maxMonths) : null;
  return (
    <li className="og-row" data-rise>
      <Link to={t.href} className="og-row-pic" tabIndex={-1} aria-hidden="true" style={{ background: t.colorFallback }}>
        {pic ? <img src={pic} alt="" loading="lazy" /> : <span>{t.location.split(",")[0]}</span>}
      </Link>
      <div className="og-row-main">
        <h3 className="og-row-name"><Link to={t.href}>{t.name}</Link></h3>
        <p className="og-row-meta">
          {t.location} · {t.days} {t.days === 1 ? "day" : "days"}{t.groupMax ? ` · up to ${t.groupMax}` : ""}
        </p>
        <p className="og-row-by">
          by {t.organiserHandle ? <Link to={`/o/${t.organiserHandle}`}>{t.agency}</Link> : t.agency}
        </p>
      </div>
      <p className="og-row-when">{fmtDay(t.date)}</p>
      <p className="og-row-fare">
        <b>{naira(t.perPerson)}</b>
        <span>{monthly ? `or ${naira(monthly)} a month` : "a person"}</span>
      </p>
    </li>
  );
}

export default function Marketplace() {
  const [orgs, setOrgs] = useState<OrganiserCard[] | null>(null);
  const [trips, setTrips] = useState<AgencyListing[] | null>(null);
  const [city, setCity] = useState("");
  const [sort, setSort] = useState<"soon" | "price">("soon");
  useReveal([orgs?.length ?? -1, trips === null, trips?.length ?? 0, sort]);

  useEffect(() => { document.title = "Trips by organisers · Karije"; }, []);
  useEffect(() => { organisersApi.list().then((r) => setOrgs(r.organisers)).catch(() => setOrgs([])); }, []);
  useEffect(() => {
    setTrips(null);
    api.getListings(city || undefined).then((r) => setTrips(r.agencyTrips)).catch(() => setTrips([]));
  }, [city]);

  const list = useMemo(() => [...(trips || [])].sort((a, b) =>
    sort === "price" ? a.perPerson - b.perPerson : (a.date || "9999").localeCompare(b.date || "9999")), [trips, sort]);
  const running = (orgs || []).reduce((n, o) => n + o.tripCount, 0);

  return (
    <main className="home og bg-background text-foreground">
      <Nav />

      {/* ── The organisers ── */}
      <section className="og-top" aria-labelledby="h-top">
        <div className="og-wrap og-top-head">
          <h1 id="h-top" className="og-h1 home-load">Trips by organisers</h1>
          <div className="og-top-side home-load">
            <p className="og-lead">Verified people who run group trips across Nigeria. Pick an organiser to see where they've been, then book what they're running next.</p>
            <p className="og-top-count">
              {orgs === null ? "\u00a0" : orgs.length === 0 ? "New organisers are being verified." : `${orgs.length} ${orgs.length === 1 ? "organiser" : "organisers"} · ${running} ${running === 1 ? "trip" : "trips"} on sale`}
              {" "}<a href="#trips" className="og-link">See every trip</a>
            </p>
            <Link to="/pro/login?mode=signup" className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#0e0d0b] text-[#f6f3ee] px-5 py-3.5 font-bold text-[15px]">
              Run trips or events? Sell them on Karije <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div className="og-wrap">
          {orgs === null ? (
            <ul className="og-mosaic" aria-busy="true" aria-label="Loading organisers">
              {[0, 1, 2].map((i) => <li key={i} className={`og-tile og-skel ${["is-xl", "is-tall", "is-tall"][i]}`} />)}
            </ul>
          ) : orgs.length === 0 ? (
            <div className="og-none">
              <img src={IDANRE_SUMMIT_PHOTO} alt="The view from the top of Idanre Hills, Ondo" loading="lazy" />
              <div>
                <h2 className="og-h3">The first organisers are on their way</h2>
                <p className="og-p">Every organiser here is checked by Karije before they can sell a trip. Until the first ones are verified, join a trip Karije runs itself.</p>
                <div className="og-acts">
                  <Link to="/start/explore?view=list&tab=ours" className="og-btn">Trips we run</Link>
                  <Link to="/pro" className="og-link">Run trips? Join Karije</Link>
                </div>
              </div>
            </div>
          ) : (
            <ul className="og-mosaic">
              {orgs.map((o, i) => <OrganiserTile key={o.handle} o={o} i={i} />)}
            </ul>
          )}
        </div>
      </section>

      {/* ── Every open trip by an organiser ── */}
      <section id="trips" className="og-trips" aria-labelledby="h-trips">
        <div className="og-wrap">
          <div className="og-trips-bar">
            <h2 data-rise id="h-trips" className="og-h2">{city ? `Leaving from ${city}` : "Every open trip"}</h2>
            <div data-rise className="og-filters">
              <label className="sr-only" htmlFor="og-city">Where from</label>
              <select id="og-city" className="og-select" value={city} onChange={(e) => setCity(e.target.value)}>
                <option value="">Everywhere</option>
                {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <div className="og-seg" role="group" aria-label="Sort trips">
                <button type="button" aria-pressed={sort === "soon"} onClick={() => setSort("soon")}>Soonest</button>
                <button type="button" aria-pressed={sort === "price"} onClick={() => setSort("price")}>Lowest price</button>
              </div>
            </div>
          </div>

          {trips === null ? (
            <ul className="og-rows" aria-busy="true" aria-label="Loading trips">
              {[0, 1, 2].map((i) => <li key={i} className="og-row og-row-skel" />)}
            </ul>
          ) : list.length === 0 ? (
            <div className="og-trips-empty">
              <h3 className="og-h3">No organiser trips {city ? `from ${city} ` : ""}right now</h3>
              <p className="og-p">New trips go up here as organisers are verified. In the meantime, join a trip Karije runs itself, or build your own with your squad.</p>
              <div className="og-acts">
                <Link to="/start/explore?view=list&tab=trips" className="og-btn">See trips we run</Link>
                {city ? <button type="button" className="og-link" onClick={() => setCity("")}>Look everywhere</button> : <Link to="/start" className="og-link">Build your own trip</Link>}
              </div>
            </div>
          ) : (
            <ul className="og-rows">
              {list.map((t) => <TripRow key={t.id} t={t} />)}
            </ul>
          )}
        </div>
      </section>

      {/* ── How paying works on an organiser's trip ── */}
      <section className="og-pay" aria-labelledby="h-pay">
        <div className="og-wrap og-pay-grid">
          <h2 data-rise id="h-pay" className="og-h2">Pay for your own place</h2>
          <dl className="og-pay-list">
            <div data-rise><dt>In full or small small</dt><dd>Monthly payments that finish before the trip, where the organiser allows it.</dd></div>
            <div data-rise><dt>Held until the trip</dt><dd>Karije holds your money until the trip and sends the reminders, so nobody has to chase anybody.</dd></div>
            <div data-rise><dt>Nothing on top</dt><dd>You pay the organiser's price. Joining a trip is free.</dd></div>
          </dl>
          <Doodle name="coins" color={PAPER} className="og-pay-doodle" />
        </div>
      </section>

      {/* ── For people who run trips ── */}
      <section className="og-run" aria-labelledby="h-run">
        <div className="og-wrap og-run-grid">
          <div className="og-run-text">
            <h2 data-rise id="h-run" className="og-h2">Run trips? Get a page like these</h2>
            <p data-rise className="og-p">Your own profile with your trips and your photos, a page for every trip, and people pay in full or small small. Free to list. Karije keeps 2% when you're paid, never more than ₦30,000 a month.</p>
            <div data-rise className="og-acts"><Link to="/pro" className="og-btn">Karije for organisers</Link></div>
          </div>
          <figure className="og-run-fig" data-rise>
            <img src={HILLTOP_GROUP_PHOTO} alt="A group gathered on a hilltop in Nigeria, listening to their guide" loading="lazy" />
            <Stamp text="2%" sub="max ₦30k a month" color={CORAL} rotate={-9} className="og-run-stamp" />
          </figure>
        </div>
      </section>

      <OrganiserCredits srcs={orgs?.length === 0 ? [IDANRE_SUMMIT_PHOTO, HILLTOP_GROUP_PHOTO] : [HILLTOP_GROUP_PHOTO]} />
      <SiteFooter />
    </main>
  );
}

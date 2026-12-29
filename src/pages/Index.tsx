/**
 * The homepage: a ride on a danfo.
 *
 * "Where we dey go?" is split across the windscreen corners and holds while
 * the first stops slide past, then the page releases into the trip itself:
 * the trips Karije runs (each a full photograph with its fare card), the four
 * verbs of a trip, the departure board, planning together, the tickets (the
 * live thing: pick a trip and see your share, in full or small small; or, for
 * organisers, what you'd be paid), and one word to board.
 *
 * Pictures: Karije trip photos and Nigerian places from Wikimedia Commons
 * (credited in the footer), plus Karije's own drawings: the danfo (3D, with a
 * drawn fallback), the road, stamps and doodles.
 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Minus, Plus } from "lucide-react";
import { Nav } from "@/components/Nav";
import { useReveal } from "@/lib/reveal";
import { api, type AgencyListing } from "@/lib/api";
import { LAGOS_EXPERIENCES } from "@/data/experiences";
import type { Experience } from "@/lib/experienceTypes";
import { genderPrices, fromPrice } from "@/lib/experienceTypes";
import { PHOTO_CREDITS, OBUDU_PHOTO, CARNIVAL_PHOTO } from "@/lib/photos";
import { ORGANISER_PHOTO_CREDITS, OLUMO_ROCK_PHOTO, WATERFALL_GROUP_PHOTO, HILLTOP_GROUP_PHOTO, IDANRE_SUMMIT_PHOTO } from "@/lib/organiserPhotos";
import { DanfoDrawing, Doodle, RoadLine, Stamp } from "@/components/home/Drawings";
import { tripImageUrl } from "@/lib/tripImage";
import "@/styles/ride.css";

const Danfo3D = lazy(() => import("@/components/home/Danfo3D"));

const CITY = "Lagos";
const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const CATALOGUE = LAGOS_EXPERIENCES as unknown as Experience[];

/** Honest photos of Karije's own trips, kept in the project (credited in the footer). */
const TRIP_PHOTO: Record<string, string> = {
  "beach-camp": "/images/trips/tarkwa-bay-beach.jpg",
  "water-park": "/images/trips/water-park-slides.jpg",
  "upside-down": "/images/trips/upside-down-room.jpg",
  "sneaker-art": "/images/trips/lagos-mural-ojodu-berger.jpg",
  "lekki-conservation": "/images/trips/lekki-canopy-walk.jpg",
  "island-food": "/images/trips/balogun-market-lagos-island.jpg",
};
// The photo set in admin wins; the built-in photos only fill in when a trip has none.
const photoOf = (t: Experience) => tripImageUrl(t.imageId, 1600, 1200) || TRIP_PHOTO[t.id] || HILLTOP_GROUP_PHOTO;

const FEE_PCT = 2;
const FEE_CAP = 30000;

/** The stops the bus passes under the windscreen words. */
const STOPS = [
  { place: "Tarkwa Bay", line: "Boat from Falomo jetty, a night camping on the beach.", img: "/images/trips/tarkwa-bay-beach.jpg", ground: "is-yellow", alt: "Huts and sand at Tarkwa Bay beach, with Eko Atlantic towers across the water" },
  { place: "Olumo Rock", line: "A day up the rock at Abeokuta, ninety minutes from Lagos.", img: OLUMO_ROCK_PHOTO, ground: "is-sand", alt: "Visitors climbing Olumo Rock in Abeokuta" },
];

const VERBS = [
  { verb: "Pick", line: "A trip Karije runs, an organiser's trip, or your own, planned with AI.", img: "/images/lagos-elegushi-crowd.jpg", alt: "A crowd enjoying Elegushi Beach, Lagos" },
  { verb: "Share", line: "Send one link to the squad. Everyone sees the plan and their own share.", img: HILLTOP_GROUP_PHOTO, alt: "Friends sitting together on a hilltop" },
  { verb: "Pay", line: "Each person pays their own place, in full or small small before the trip.", img: "/images/trips/balogun-market-lagos-island.jpg", alt: "Balogun Market on Lagos Island from above" },
  { verb: "Go", line: "Karije chases the payments. You just pack and show up.", img: "/images/lagos-tarkwa-surf.jpg", alt: "Two people surfing at Tarkwa Bay" },
];

const TOGETHER = [
  { line: "Every trip gets a group chat", icon: "chat" as const, card: { t: "Tarkwa squad", b: "Ada: boat leaves 9am, don't be late" } },
  { line: "Vote on dates and places", icon: "vote" as const, card: { t: "Which Saturday?", b: "14 Feb: 5 votes · 21 Feb: 2" } },
  { line: "Split what you spend", icon: "split" as const, card: { t: "Suya and drinks", b: "₦24,000 · ₦4,000 each" } },
  { line: "Edit the plan together", icon: "pen" as const, card: { t: "Day 1", b: "10:00 Boat from Falomo" } },
  { line: "Bookings and papers in one place", icon: "bag" as const, card: { t: "Air Peace to Abuja", b: "Ref QX7P2L · 14 Feb" } },
  { line: "Opens with no signal", icon: "offline" as const, card: { t: "Saved on this phone", b: "Your trip, offline" } },
];

export default function Index() {
  const [trips, setTrips] = useState<Experience[]>(CATALOGUE);
  const [org, setOrg] = useState<AgencyListing[]>([]);
  useReveal([trips.length, org.length]);

  useEffect(() => {
    document.title = "Karije · Group trips in Lagos and beyond";
    api.getListings(CITY).then((d) => {
      const ex = (d.experiences ?? []).filter((e) => !e.state || e.state === CITY);
      if (ex.length) setTrips(ex);
      setOrg(d.agencyTrips ?? []);
    }).catch(() => {});
  }, []);

  // The road down the left edge draws itself as the page scrolls.
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = page.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { el.style.setProperty("--road", "1"); return; }
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const max = document.documentElement.scrollHeight - innerHeight;
        el.style.setProperty("--road", String(Math.min(1, Math.max(0, scrollY / Math.max(1, max)))));
      });
    };
    on();
    addEventListener("scroll", on, { passive: true });
    return () => { removeEventListener("scroll", on); cancelAnimationFrame(raf); };
  }, []);

  const showcase = trips.slice(0, 3);

  return (
    <main ref={page} className="home ride bg-background text-foreground">
      <Nav />
      <RoadLine className="kh-road" />

      {/* ── The windscreen: the title split to the corners, held over the first stops ── */}
      <section className="kh-wind" aria-labelledby="h-title">
        <div className="kh-pin-track">
          <div className="kh-pin">
            <h1 id="h-title" className="kh-title">
              <span className="kh-title-a">Where we</span>
              <span className="kh-title-b">dey go?</span>
            </h1>
          </div>
        </div>

        <div className="kh-panel kh-hero">
          <div className="kh-hero-paper">
            <div className="kh-hero-copy">
              <p className="kh-lead home-load">Group trips in Lagos and beyond. Everyone pays their own share, in full or small small.</p>
              <div className="kh-hero-acts home-load">
                <Link to="/start/explore?view=list&tab=ours" className="kh-btn">Find a trip</Link>
                <Link to="/pro" className="kh-link">Sell your trips <ArrowUpRight className="w-4 h-4" aria-hidden="true" /></Link>
              </div>
            </div>
            <nav className="kh-hero-links" aria-label="Quick links">
              <a href="#trips-we-run">Trips we run <Doodle name="palm" /></a>
              <Link to="/trips/organisers">Organiser trips <Doodle name="flag" /></Link>
              <a href="#ticket">What it costs <Doodle name="ticket" /></a>
            </nav>
            <div className="kh-hero-bus">
              <Suspense fallback={<div className="kh-danfo"><DanfoDrawing className="kh-danfo-fallback" /></div>}>
                <Danfo3D />
              </Suspense>
              <span className="kh-hero-road" aria-hidden="true" />
              <Stamp text="Lagos" sub="next stop: the beach" rotate={-10} className="kh-hero-stamp" />
            </div>
          </div>
          <figure className="kh-hero-photo">
            <img src="/images/lagos-elegushi-ride.jpg" alt="A horse ride along Elegushi Beach, Lagos" width={1600} height={1067} />
          </figure>
        </div>

        {STOPS.map((s) => (
          <div key={s.place} className={`kh-panel kh-stop ${s.ground}`}>
            <figure className="kh-stop-fig" data-rise>
              <img src={s.img} alt={s.alt} loading="lazy" width={1200} height={1500} />
              <figcaption><b>{s.place}.</b> {s.line}</figcaption>
            </figure>
          </div>
        ))}
      </section>

      {/* ── Trips we run: each a full photograph with its fare card, moving a column each time ── */}
      <section id="trips-we-run" className="kh-show" aria-labelledby="h-run">
        {showcase.map((t, i) => (
          <article key={t.id} className="kh-show-frame" style={{ ["--col" as string]: String(i + 1) }}>
            <img src={photoOf(t)} alt={`${t.name}, ${t.location}`} loading="lazy" className="kh-show-img" />
            <div className="kh-card" data-rise>
              {i === 0 ? <h2 id="h-run" className="kh-card-head">Trips we run</h2> : null}
              <h3 className="kh-card-trip">{t.name}</h3>
              <p className="kh-card-sub">{t.location}</p>
              {genderPrices(t)
                ? <p className="kh-card-price">Men <b>{naira(genderPrices(t)!.male)}</b> · Women <b>{naira(genderPrices(t)!.female)}</b></p>
                : <p className="kh-card-price"><b>{naira(t.pricePerPersonPerDay)}</b> a person, or {naira(Math.ceil(t.pricePerPersonPerDay / 3))} a month</p>}
              <img src={photoOf(t)} alt="" aria-hidden="true" loading="lazy" className="kh-card-thumb" />
              <Link to="/start/explore?view=list&tab=ours" className="kh-card-act">See the trip</Link>
            </div>
          </article>
        ))}
        <div className="kh-show-more">
          <p>Picked, priced and run by Karije: {trips.length} trips in Lagos, on a Saturday you choose.</p>
          <Link to="/start/explore?view=list&tab=ours" className="kh-link">All trips we run <ArrowUpRight className="w-4 h-4" aria-hidden="true" /></Link>
        </div>
      </section>

      {/* ── The four verbs of a trip ── */}
      <section className="kh-verbs" aria-label="How a trip works: pick, share, pay, go">
        {VERBS.map((v) => (
          <div key={v.verb} className="kh-verb">
            <img src={v.img} alt={v.alt} loading="lazy" className="kh-verb-img" />
            <div className="kh-verb-word"><h2>{v.verb}</h2></div>
            <p className="kh-verb-line" data-rise>{v.line}</p>
          </div>
        ))}
      </section>

      <Board trips={trips} org={org} />
      <Together />
      <Tickets trips={trips} />

      {/* ── One word to board ── */}
      <Link to="/start/explore?view=list&tab=ours" className="kh-board" aria-label="Board: find a trip and pay your own share">
        <span className="kh-board-say">Find your trip and pay your own share, in full or small small.</span>
        <svg className="kh-board-arrow" viewBox="0 0 48 48" aria-hidden="true"><path d="M12 36L36 12M16 12h20v20" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span className="kh-board-word" aria-hidden="true">Board</span>
      </Link>

      <Foot />
    </main>
  );
}

/* ── Departure board: Karije's trips and organisers' trips, one size of type ── */
type Row = { key: string; name: string; who: string; where: string; when: string; price: number; href: string };
function Board({ trips, org }: { trips: Experience[]; org: AgencyListing[] }) {
  const orgRows: Row[] = org.slice(0, 8).map((t) => ({
    key: t.id, name: t.name, who: t.agency, where: t.location,
    when: t.date ? new Date(`${t.date}T12:00:00`).toLocaleDateString("en-NG", { day: "numeric", month: "short" }) : "Date to come",
    price: t.perPerson, href: t.href,
  }));
  const ourRows: Row[] = trips.slice(0, 6).map((t) => ({
    key: t.id, name: t.name, who: "Karije", where: t.location.split(",")[0].split("(")[0].trim(), when: "Any Saturday", price: fromPrice(t), href: "/start/explore?view=list&tab=ours",
  }));
  return (
    <section className="kh-board-sec" aria-labelledby="h-board">
      <div className="kh-wrap">
        <div className="kh-board-head">
          <h2 id="h-board" className="kh-h2" data-rise>Departures</h2>
          <p className="kh-sub" data-rise>Every trip on Karije, like the board at the motor park. Tap one to see it.</p>
        </div>
        <div className="kh-table" role="table" aria-label="Trips leaving">
          <div className="kh-tr kh-th" role="row">
            <span role="columnheader">Trip</span><span role="columnheader">Run by</span><span role="columnheader">Where</span><span role="columnheader">When</span><span role="columnheader">Fare</span>
          </div>
          {orgRows.length > 0 && <p className="kh-tday">By organisers</p>}
          {orgRows.map((r) => <BoardRow key={r.key} {...r} />)}
          <p className="kh-tday">By Karije</p>
          {ourRows.map((r) => <BoardRow key={r.key} {...r} />)}
        </div>
        <div className="kh-board-foot">
          <Link to="/trips/organisers" className="kh-link">All organiser trips <ArrowUpRight className="w-4 h-4" aria-hidden="true" /></Link>
          <Link to="/start" className="kh-link">Or build your own with AI <ArrowUpRight className="w-4 h-4" aria-hidden="true" /></Link>
        </div>
      </div>
    </section>
  );
}
function BoardRow({ name, who, where, when, price, href }: Omit<Row, "key">) {
  return (
    <Link to={href} className="kh-tr" role="row" data-rise>
      <span role="cell" className="kh-td-name">{name}</span>
      <span role="cell" className="kh-td-who">{who}</span>
      <span role="cell" className="kh-td-where">{where}</span>
      <span role="cell" className="kh-td-when">{when}</span>
      <span role="cell" className="kh-td-fare">{naira(price)}</span>
    </Link>
  );
}

/* ── Planning together: a held photograph, statements stepping, small app pieces arriving ── */
function Together() {
  const [on, setOn] = useState(0);
  const marks = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) setOn(Number((e.target as HTMLElement).dataset.i));
    }, { rootMargin: "-45% 0px -45% 0px" });
    marks.current.forEach((m) => m && io.observe(m));
    return () => io.disconnect();
  }, []);
  return (
    <section className="kh-tog" aria-labelledby="h-tog">
      <div className="kh-tog-stage">
        <img src={WATERFALL_GROUP_PHOTO} alt="A group of friends under the Erin-Ijesha waterfall, Osun" loading="lazy" className="kh-tog-img" />
        <div className="kh-tog-scrim" aria-hidden="true" />
        <div className="kh-tog-text">
          <h2 id="h-tog" className="kh-tog-h">Plan it together</h2>
          <ul className="kh-tog-lines">
            {TOGETHER.map((s, i) => <li key={s.line} className={i === on ? "is-on" : ""}>{s.line}</li>)}
          </ul>
        </div>
        {TOGETHER.map((s, i) => (
          <div key={s.line} className={`kh-tog-pop ${i % 2 ? "is-right" : "is-left"} ${i === on ? "is-on" : ""}`} data-ui aria-hidden={i !== on}>
            <Doodle name={s.icon} className="kh-tog-ico" />
            <b>{s.card.t}</b>
            <span>{s.card.b}</span>
          </div>
        ))}
      </div>
      <div className="kh-tog-marks" aria-hidden="true">
        {TOGETHER.map((s, i) => <div key={s.line} ref={(el) => { marks.current[i] = el; }} data-i={i} className="kh-tog-mark" />)}
      </div>
    </section>
  );
}

/* ── The tickets: pick a trip and see your share; or, for organisers, what you'd be paid ── */
function Tickets({ trips }: { trips: Experience[] }) {
  const options = trips.slice(0, 6);
  const [pick, setPick] = useState(options[0]?.id);
  const [months, setMonths] = useState(3);
  const trip = options.find((t) => t.id === pick) || options[0];
  const price = trip ? fromPrice(trip) : 0;
  const monthly = Math.ceil(price / months);

  const [orgPrice, setOrgPrice] = useState(150000);
  const [people, setPeople] = useState(10);
  const sold = orgPrice * people;
  const fee = Math.min(Math.round(sold * FEE_PCT / 100), FEE_CAP);
  const yours = sold - fee;

  return (
    <section id="ticket" className="kh-tix" aria-labelledby="h-tix">
      <div className="kh-wrap">
        <div className="kh-tix-head">
          <h2 id="h-tix" className="kh-h2">Your ticket</h2>
          <p className="kh-sub">Pick a trip and how you'll pay. The fare is the trip's price, nothing added on top.</p>
        </div>
        <div className="kh-tix-controls">
          <div role="radiogroup" aria-label="Trip" className="kh-chips">
            {options.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={t.id === trip?.id} onClick={() => setPick(t.id)} className={`kh-chip ${t.id === trip?.id ? "is-on" : ""}`}>{t.name}</button>
            ))}
          </div>
          <div role="radiogroup" aria-label="How you'll pay" className="kh-chips">
            {[1, 2, 3].map((m) => (
              <button key={m} type="button" role="radio" aria-checked={months === m} onClick={() => setMonths(m)} className={`kh-chip ${months === m ? "is-on" : ""}`}>{m === 1 ? "In full" : `${m} months`}</button>
            ))}
          </div>
        </div>

        {trip && (
          <div className="kh-ticket" data-ui aria-live="polite">
            <div className="kh-ticket-main">
              <p className="kh-ticket-what">Lagos to {trip.location.split(",")[0].split("(")[0].trim()}</p>
              <p className="kh-ticket-trip">{trip.name}</p>
              <ul className="kh-ticket-lines">
                <li>A Saturday you choose</li>
                <li>Each person pays their own place</li>
                <li>{months === 1 ? "Paid in full today" : `${months} monthly payments, done before the trip`}</li>
                <li>Karije sends the reminders</li>
              </ul>
              <Stamp text={months === 1 ? "Paid" : "Small small"} sub={months === 1 ? "in full" : `${months} months`} rotate={-12} className="kh-ticket-stamp" />
            </div>
            <div className="kh-ticket-stub">
              <p className="kh-ticket-price">{naira(months === 1 ? price : monthly)}</p>
              <p className="kh-ticket-per">{months === 1 ? "a person" : `a month for ${months} months`}</p>
              <Link to="/start/explore?view=list&tab=ours" className="kh-ticket-act">Book this trip</Link>
            </div>
          </div>
        )}

        <div className="kh-tix-head is-org">
          <h3 className="kh-h3">Running a trip? Here's yours</h3>
          <p className="kh-sub">Free to list. Karije keeps 2% when it pays you out, never more than {naira(FEE_CAP)} in a month.</p>
        </div>
        <div className="kh-ticket is-org" data-ui aria-live="polite">
          <div className="kh-ticket-main">
            <p className="kh-ticket-what">Your trip on Karije</p>
            <div className="kh-org-inputs">
              <div className="kh-step-row">
                <span>Price per person</span>
                <span className="kh-step">
                  <button type="button" aria-label="Lower the price" onClick={() => setOrgPrice((p) => Math.max(10000, p - 10000))}><Minus className="w-4 h-4" /></button>
                  <output>{naira(orgPrice)}</output>
                  <button type="button" aria-label="Raise the price" onClick={() => setOrgPrice((p) => Math.min(1000000, p + 10000))}><Plus className="w-4 h-4" /></button>
                </span>
              </div>
              <div className="kh-step-row">
                <span>People</span>
                <span className="kh-step">
                  <button type="button" aria-label="Fewer people" onClick={() => setPeople((n) => Math.max(2, n - 1))}><Minus className="w-4 h-4" /></button>
                  <output>{people}</output>
                  <button type="button" aria-label="More people" onClick={() => setPeople((n) => Math.min(200, n + 1))}><Plus className="w-4 h-4" /></button>
                </span>
              </div>
            </div>
            <ul className="kh-ticket-lines">
              <li>Collected: {naira(sold)}</li>
              <li>Karije keeps {naira(fee)}{fee === FEE_CAP ? ", the monthly cap" : ", 2%"}</li>
            </ul>
          </div>
          <div className="kh-ticket-stub">
            <p className="kh-ticket-price">{naira(yours)}</p>
            <p className="kh-ticket-per">paid to your bank</p>
            <Link to="/pro" className="kh-ticket-act">List your trip free</Link>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── Footer: a photograph half, the menu half ── */
function Foot() {
  const credits = [...PHOTO_CREDITS, ...ORGANISER_PHOTO_CREDITS.filter((o) => !PHOTO_CREDITS.some((p) => p.page === o.page))];
  return (
    <footer className="kh-foot">
      <figure className="kh-foot-fig">
        <img src={CARNIVAL_PHOTO} alt="Dancers at the Calabar Carnival, Cross River" loading="lazy" />
      </figure>
      <div className="kh-foot-menu">
        <p className="kh-foot-mark">Karije</p>
        <nav aria-label="Footer menu" className="kh-foot-nav" data-rise>
          <a href="#trips-we-run">Trips we run</a>
          <Link to="/trips/organisers">Organiser trips</Link>
          <Link to="/start">Build your own</Link>
          <Link to="/pro">For organisers</Link>
          <Link to="/pricing">Pricing</Link>
          <Link to="/my-plans">My plans</Link>
        </nav>
        <div className="kh-foot-blocks">
          <p>Further than Lagos too: <img src={OBUDU_PHOTO} alt="" aria-hidden="true" className="kh-foot-mini" /> Obudu, <img src={IDANRE_SUMMIT_PHOTO} alt="" aria-hidden="true" className="kh-foot-mini" /> Idanre and more.</p>
          <p><Link to="/privacy">Privacy</Link> · <Link to="/terms">Terms</Link></p>
        </div>
        <p className="kh-foot-legal">© {new Date().getFullYear()} Karije, Lagos.</p>
        <p className="kh-foot-credits">
          Photos:{" "}
          {credits.map((c, i) => (
            <span key={c.page}>{i > 0 ? "; " : ""}<a href={c.page} target="_blank" rel="noopener noreferrer">{c.title}</a> by {c.artist}, {c.license}</span>
          ))}
          .
        </p>
      </div>
    </footer>
  );
}

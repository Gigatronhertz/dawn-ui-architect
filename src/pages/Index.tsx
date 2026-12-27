import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Nav } from "@/components/Nav";
import { Face } from "@/components/city/Face";
import { CREW, WalkthroughRow } from "@/components/home/Explainers";
import { SiteFooter } from "@/components/home/SiteFooter";
import { useReveal } from "@/lib/reveal";
import { api } from "@/lib/api";
import { art } from "@/lib/community";
import { LAGOS_EXPERIENCES } from "@/data/experiences";
import type { Experience, EventItem } from "@/lib/experienceTypes";
import {
  BALOGUN_PHOTO, BEACH_CROWD_PHOTO, CARNIVAL_PHOTO, FREEDOM_PARK_PHOTO, HERO_PHOTO, LAGOS_BEACH_PHOTO, LAGOS_BRIDGE_PHOTO,
  LAGOS_SKYLINE_PHOTO, NIKE_GALLERY_PHOTO, OBUDU_PHOTO, ELEGUSHI_RIDE_PHOTO, SURF_PHOTO,
} from "@/lib/photos";

/**
 * The homepage sells two things, in this order: going on a trip (the ones
 * Karije runs, the ones organisers sell on Karije, or one you build with AI),
 * and, for organisers, selling trips on Karije. Each promise is acted out in
 * a short story that ends on its payoff. Everything here reads complete with
 * no API data: the trips fall back to Karije's own catalogue.
 */

/** Places to put in a day out, with honest photos of each. */
const PLACES = [
  { name: "Freedom Park", note: "Live music and food on weekends", img: FREEDOM_PARK_PHOTO, alt: "Palm trees in Freedom Park, Lagos Island" },
  { name: "Nike Art Gallery", note: "Four floors of Nigerian art, free to visit", img: NIKE_GALLERY_PHOTO, alt: "A metal horse sculpture at Nike Art Gallery, Lekki" },
  { name: "Balogun Market", note: "Fabric, shoes and everything else", img: BALOGUN_PHOTO, alt: "Stalls and shoppers at Balogun Market, Lagos Island" },
  { name: "Elegushi Beach", note: "Cabanas, music and the Atlantic", img: LAGOS_BEACH_PHOTO, alt: "Elegushi Beach, Lagos, at sunset" },
  { name: "Third Mainland Bridge", note: "The city across the lagoon", img: LAGOS_BRIDGE_PHOTO, alt: "Third Mainland Bridge over the Lagos lagoon" },
];

const CITY = "Lagos";
const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const day = (d: string | null) =>
  d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" }) : "";

/** Karije's own trips until the live list arrives (and if it never does). */
const CATALOGUE = LAGOS_EXPERIENCES as unknown as Experience[];
/** A trip with no photo gets a field in one of the brand's colours, by name. */
const FIELDS = ["is-sun", "is-coral", "is-wine", "is-bone"];
const fieldOf = (name: string) => FIELDS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % FIELDS.length];

const STORIES: { id: string; title: string; text: string; cta: string; to: string; layout: "left" | "right" | "wide" }[] = [
  { id: "ai", title: "Plan a trip with AI", cta: "Plan a trip", to: "/start", layout: "left",
    text: "One sentence in, a whole weekend out, with real places, real prices and each person's share." },
  { id: "pay", title: "Everyone pays their own share", cta: "How paying works", to: "/pricing", layout: "wide",
    text: "Nobody fronts the money for the group. Each person pays for their own place, in full or monthly." },
  { id: "sell", title: "Sell your trips on Karije", cta: "Sell your trips", to: "/pro", layout: "right",
    text: "For travel clubs, hiking groups, promoters and agencies: your trip page, payments and reminders in one link." },
];

export default function Index() {
  const [trips, setTrips] = useState<Experience[]>(CATALOGUE);
  const [events, setEvents] = useState<EventItem[]>([]);
  useReveal([trips.length, events.length]);

  useEffect(() => {
    document.title = "Karije · Group trips in Lagos, paid your way";
    api.getListings(CITY).then((d) => {
      const live = (d.experiences ?? []).filter((e) => !e.state || e.state === CITY);
      if (live.length) setTrips(live);
    }).catch(() => {});
    api.getEvents(CITY).then((r) => setEvents(r.events ?? [])).catch(() => {});
  }, []);

  return (
    <main className="home bg-background text-foreground">
      <Nav />

      {/* First screen: a full Lagos beach, what Karije is, and a trip as it looks on Karije */}
      <section className="ih" aria-labelledby="h-top">
        <img src={BEACH_CROWD_PHOTO} alt="A crowded Sunday at Elegushi Beach, Lagos, with horses on the sand" className="ih-bg" fetchPriority="high" />
        <div className="ih-in">
          <div className="ih-text">
            <h1 id="h-top" className="home-h1 home-load">Where we dey go?</h1>
            <p className="home-lead home-load">Join a trip Karije runs, book one from an organiser, or build your own with AI. Everyone pays their own share, in full or small small.</p>
            <div className="flex flex-wrap items-center gap-3 mt-8 home-load">
              <Link to="/start/explore?view=list&tab=ours" className="home-btn">Find a trip</Link>
              <Link to="/pro" className="home-btn is-light">Sell your trips</Link>
            </div>
          </div>
          <div className="ih-trip home-load" data-ui aria-hidden="true">
            <img src={SURF_PHOTO} alt="" />
            <div className="ih-trip-body">
              <b>Tarkwa Bay weekend</b>
              <span>{naira(45000)} each, or {naira(15000)} a month</span>
              <span className="ih-trip-who">
                <span className="st-faces">{CREW.slice(0, 5).map((p) => <Face key={p.name} face={p.face} size={30} />)}</span>
                9 of 12 places paid
              </span>
              <span className="ih-trip-bar"><i /></span>
            </div>
          </div>
        </div>
      </section>

      {/* Two ways in: go on a trip, or sell yours. Building one with AI sits under them. */}
      <section className="home-wrap paths" aria-labelledby="h-ways">
        <h2 data-rise id="h-ways" className="home-h2">Go on a trip, or run one</h2>
        <div className="paths-grid">
          <article data-rise className="path-go" aria-labelledby="h-path-go">
            <img src={ELEGUSHI_RIDE_PHOTO} alt="A horse rider under a palm tree at Elegushi Beach, Lagos" loading="lazy" />
            <div className="path-go-text">
              <h3 id="h-path-go" className="path-name">Go on a trip</h3>
              <p>Trips Karije runs and trips by organisers: beaches, hills, festivals. Pay in full or monthly, finished before you go.</p>
              <div className="flex flex-wrap gap-3">
                <Link to="/start/explore?view=list&tab=ours" className="home-btn">Trips we run</Link>
                <Link to="/trips/organisers" className="home-btn is-light">Trips by organisers</Link>
              </div>
            </div>
          </article>
          <article data-rise className="path-sell" aria-labelledby="h-path-sell">
            <h3 id="h-path-sell" className="path-name">Run trips? Sell them on Karije</h3>
            <p className="path-fee"><b>2%</b><span>when you sell, never more than ₦30,000 a month. Free to list.</span></p>
            <ul className="path-list">
              <li>Your trip page and one link to share</li>
              <li>Your travellers pay small small</li>
              <li>Karije sends the reminders</li>
              <li>Paid out to your bank after the trip</li>
            </ul>
            <Link to="/pro" className="home-btn is-ink">Sell your trips</Link>
          </article>
          <Link data-rise to="/start" className="path-ai">
            <img src={HERO_PHOTO} alt="The view over Idanre Hills, Ondo" loading="lazy" />
            <span><b>Or build your own with AI</b>Say where, who and what each can spend. Your first plan is free.</span>
            <i>Plan a trip</i>
          </Link>
        </div>
      </section>

      {/* Trips Karije runs, as reels */}
      <section id="trips" className="hr kj-dark" aria-labelledby="h-trips">
        <img src={LAGOS_SKYLINE_PHOTO} alt="Lagos Island skyline across the marina" className="hr-sky" width={1920} height={512} loading="lazy" />
        <div className="home-wrap relative hr-head">
          <div>
            <h2 data-rise id="h-trips" className="home-h2">Trips we run</h2>
            <p data-rise className="home-p !text-white/85">Picked, priced and run by Karije. Bring your squad; each person pays for their own place.</p>
          </div>
          <Link data-rise to="/trips/organisers" className="home-link hr-more">Trips by organisers</Link>
        </div>
        <div className="home-wrap"><div className="hr-rail" aria-label="Trips">
          {trips.slice(0, 10).map((t) => {
            const src = art(t.imageId, 440, 780);
            return (
              <Link key={t.id} to={`/start/explore?view=list&trip=${encodeURIComponent(t.id)}`} className={`hr-tile ${fieldOf(t.name)}${src ? "" : " no-pic"}`}>
                <span className="hr-fallback" aria-hidden="true"><b>{t.name}</b></span>
                {src && <img src={src} alt="" loading="lazy" onError={(e) => { e.currentTarget.parentElement?.classList.add("no-pic"); e.currentTarget.style.display = "none"; }} />}
                <span className="hr-cap"><b>{t.name}</b><span>{naira(t.pricePerPersonPerDay)} a day · {t.location}</span></span>
              </Link>
            );
          })}
        </div></div>
      </section>

      {/* Each promise, acted out to its payoff */}
      <section className="home-wrap hw" aria-labelledby="h-how">
        <h2 data-rise id="h-how" className="home-h2 hw-title">How Karije works</h2>
        {STORIES.map((f) => <WalkthroughRow key={f.id} id={f.id} title={f.title} text={f.text} cta={f.cta} to={f.to} layout={f.layout} />)}
      </section>

      {/* Places to put in a day */}
      <section className="home-wrap pl" aria-labelledby="h-places">
        <div className="pl-head">
          <h2 data-rise id="h-places" className="home-h2">Put these in your day</h2>
          <Link data-rise to="/start/explore?tab=own" className="home-link">Build a day out</Link>
        </div>
        <ul className="pl-row">
          {PLACES.map((pl) => (
            <li key={pl.name} data-rise>
              <Link to="/start/explore?tab=own" className="pl-card">
                <img src={pl.img} alt={pl.alt} loading="lazy" />
                <span><b>{pl.name}</b>{pl.note}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Planning together: what the group gets once a trip has people on it */}
      <section className="home-wrap tg" aria-labelledby="h-together">
        <div className="tg-text">
          <h2 data-rise id="h-together" className="home-h2">Plan it together</h2>
          <p data-rise className="home-p">Everyone who joins your trip gets its group chat. The rest you decide together, on the trip's own page.</p>
          <dl data-rise className="tg-list">
            <div><dt>Vote on it</dt><dd>Dates, places, hotels, what to do. Close the poll and the date is set.</dd></div>
            <div><dt>Split what you spend</dt><dd>Fuel, suya, tickets on the day. Karije keeps the count and says who pays whom.</dd></div>
            <div><dt>Edit the plan together</dt><dd>Let friends change it, or keep them view-only. Everyone sees the latest.</dd></div>
            <div><dt>Bookings in one place</dt><dd>Tickets and stays on your phone, even with no signal.</dd></div>
          </dl>
          <Link data-rise to="/start" className="home-btn">Start a trip</Link>
        </div>
        <img data-rise src={CARNIVAL_PHOTO} alt="Dancers at the Calabar Carnival, Cross River" loading="lazy" className="tg-pic" />
      </section>

      {events.length > 0 && (
        <section className="home-wrap home-sec" aria-labelledby="h-events">
          <h2 data-rise id="h-events" className="home-h2">What's on in Lagos</h2>
          <ul data-rise className="home-events" data-ui>
            {events.slice(0, 4).map((e) => (
              <li key={e.id}>
                <Link to={`/events/${e.id}`} className="home-event">
                  {art(e.imageId, 240, 240) ? <img src={art(e.imageId, 240, 240)!} alt="" loading="lazy" className="home-event-pic" onError={(ev) => { ev.currentTarget.style.visibility = "hidden"; }} /> : null}
                  <span className="home-event-date">{day(e.eventDate)}</span>
                  <span className="min-w-0"><span className="home-menu-name">{e.name}</span><span className="home-menu-note">{e.location}</span></span>
                  <span className="home-link">Make a plan</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* What it costs: two fields, each with what you get */}
      <section className="home-plans2" aria-labelledby="h-pricing">
        <h2 id="h-pricing" className="sr-only">What it costs</h2>
        <div className="home-field home-field-squad">
          <h3 data-rise className="home-field-name">For travellers</h3>
          <p data-rise className="home-field-price">Free</p>
          <p data-rise className="home-field-per">to join a trip and pay your share. You pay for the trip, not for Karije.</p>
          <ul data-rise className="home-field-list">
            <li><b>Pay in full or monthly</b>Instalments finish before the trip, by card, transfer or USSD.</li>
            <li><b>Your own share only</b>Nobody fronts the money for the group.</li>
            <li><b>The group chat, polls and split costs</b>On every trip you join.</li>
            <li><b>Plan with AI</b>Your first trip free, then {naira(500)} for three.</li>
          </ul>
          <Link data-rise to="/start/explore?view=list&tab=ours" className="home-btn">Find a trip</Link>
        </div>
        <div className="home-field home-field-pro kj-dark">
          <h3 data-rise className="home-field-name">For organisers</h3>
          <p data-rise className="home-field-price">2%</p>
          <p data-rise className="home-field-per">of each booking, kept when we pay you out. Free to list, no monthly fee.</p>
          <ul data-rise className="home-field-list">
            <li><b>A trip page and link</b>With your name on it, ready for WhatsApp and Instagram.</li>
            <li><b>Pay small small for your travellers</b>Monthly plans that finish before the trip.</li>
            <li><b>Reminders sent for you</b>You never chase a payment.</li>
            <li><b>Payouts and the books</b>Paid to your bank after the trip, every payment recorded.</li>
          </ul>
          <Link data-rise to="/pro" className="home-btn">Sell your trips</Link>
        </div>
      </section>

      <section className="home-wrap home-cta" aria-labelledby="h-cta">
        <div>
          <h2 data-rise id="h-cta" className="home-h2">Further than Lagos</h2>
          <p data-rise className="home-p">Tell us where the squad wants to go, from Calabar for the carnival to Obudu or Idanre, and we'll build the trip around it, hotels and buses included.</p>
          <Link data-rise to="/start" className="home-btn mt-6">Plan a trip</Link>
        </div>
        <img data-rise src={OBUDU_PHOTO} alt="The Obudu Mountains, Cross River" className="home-pic home-cta-pic" loading="lazy" />
      </section>

      <SiteFooter />
    </main>
  );
}

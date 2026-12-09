import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Nav } from "@/components/Nav";
import { api } from "@/lib/api";
import { community, when, type FeedItem, type Plan, type WallStatus } from "@/lib/community";
import type { Experience, EventItem } from "@/lib/experienceTypes";
import {
  LAGOS_BEACH_PHOTO, LAGOS_BRIDGE_PHOTO, LAGOS_SKYLINE_PHOTO, CARNIVAL_PHOTO, BADAGRY_CLIP, BADAGRY_POSTER, PHOTO_CREDITS,
} from "@/lib/photos";
import type { StageLayer } from "@/components/home/HomeStage";

/**
 * The homepage is a split stage: on one side the live 3D map of Lagos never
 * moves; on the other the reading column goes through what Karije is — trips
 * we run, plans to join, who's free, building your own day, paying your own
 * share, what's on — and the map changes to show each chapter as it arrives.
 */
const HomeStage = lazy(() => import("@/components/home/HomeStage"));

const CITY = "Lagos";
const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const day = (d: string | null) =>
  d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" }) : "";

const LABEL: Record<StageLayer, string> = {
  all: "Live in Lagos",
  trips: "Trips we run, on the map",
  plans: "Open plans right now",
  people: "Who's free, by area",
  events: "What's on",
};

/** Parts of each section rise in as it arrives (once), heading first. */
function useReveal() {
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>("[data-rise]");
    if (!("IntersectionObserver" in window)) { els.forEach((e) => e.classList.add("is-in")); return; }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
    }, { rootMargin: "0px 0px 12% 0px" });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  });
}

export default function Index() {
  const [layer, setLayer] = useState<StageLayer>("all");
  const [trips, setTrips] = useState<Experience[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [free, setFree] = useState<WallStatus[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const sections = useRef<HTMLElement[]>([]);
  // The clip plays only while it's on screen (and never for reduced motion).
  const clip = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = clip.current;
    if (!v || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) v.play().catch(() => {}); else v.pause(); }, { threshold: 0.25 });
    io.observe(v);
    return () => io.disconnect();
  }, []);
  useReveal();

  useEffect(() => {
    document.title = "Karije · Group trips and plans in Lagos";
    api.getListings(CITY).then((d) => setTrips((d.experiences ?? []).filter((e) => !e.state || e.state === CITY))).catch(() => {});
    community.feed(CITY).then((r) => setPlans(r.items.filter((i): i is FeedItem & Plan => i.kind === "plan"))).catch(() => {});
    community.wall(CITY).then((r) => setFree(r.statuses)).catch(() => {});
    api.getEvents(CITY).then((r) => setEvents(r.events ?? [])).catch(() => {});
  }, []);

  // The map follows the chapter being read.
  useEffect(() => {
    const io = new IntersectionObserver((entries) => {
      const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (seen) setLayer((seen.target as HTMLElement).dataset.layer as StageLayer);
    }, { threshold: [0.3, 0.6] });
    sections.current.forEach((s) => s && io.observe(s));
    return () => io.disconnect();
  }, []);
  const chapter = (i: number) => (el: HTMLElement | null) => { if (el) sections.current[i] = el; };

  return (
    <main className="home bg-background text-foreground">
      <Nav />
      <div aria-hidden="true" className="h-[70px]" />

      <div className="home-split">
        {/* The stage: the live map of the city, always in view on a wide screen */}
        <div className="home-stage kj-dark" aria-label="Live map of Lagos" data-ui>
          <img src={LAGOS_BRIDGE_PHOTO} alt="Third Mainland Bridge, Lagos, at night" className="absolute inset-0 w-full h-full object-cover" width={1920} height={1323} />
          <Suspense fallback={null}>
            <HomeStage city={CITY} layer={layer} label={LABEL[layer]} />
          </Suspense>
        </div>

        {/* The opening, then the reading column */}
        <section ref={chapter(0)} data-layer="all" className="home-first">
          <h1 className="home-h1 home-load">Where we dey go?</h1>
          <p className="home-lead home-load">
            Karije is Lagos on one map: trips we run, plans you can join and who's free tonight. Everyone pays their own share.
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 mt-8 home-load">
            <Link to="/start/explore" className="home-btn">Open the map</Link>
            <Link to="/start" className="home-link">Plan a trip with AI</Link>
          </div>
          <p className="home-live home-load">
            Right now in Lagos: <strong>{plans.length}</strong> open plan{plans.length === 1 ? "" : "s"},{" "}
            <strong>{free.length}</strong> {free.length === 1 ? "person" : "people"} free and <strong>{trips.length}</strong> trips you can book.
          </p>
        </section>
        <div className="home-read">


          <section ref={chapter(1)} data-layer="trips" className="home-sec" aria-labelledby="h-trips">
            <h2 data-rise id="h-trips" className="home-h2">Trips we run</h2>
            <p data-rise className="home-p">Picked, priced and run by Karije. Bring your squad; each person pays for their own place, in full or monthly.</p>
            <ul data-rise className="home-menu">
              {trips.slice(0, 8).map((t) => (
                <li key={t.id}>
                  <Link to={`/start/explore?view=list&trip=${encodeURIComponent(t.id)}`} className="home-menu-row">
                    <span className="min-w-0">
                      <span className="home-menu-name">{t.name}</span>
                      <span className="home-menu-note">{t.location}{t.maxDays > 1 ? ` · up to ${t.maxDays} days` : " · a day out"}</span>
                    </span>
                    <span className="home-menu-price">{naira(t.pricePerPersonPerDay)}<span className="home-menu-per"> a day</span></span>
                  </Link>
                </li>
              ))}
            </ul>
            <Link data-rise to="/start/explore?view=list" className="home-link mt-6 inline-block">All trips in Lagos</Link>
          </section>

          <section ref={chapter(2)} data-layer="plans" className="home-sec" aria-labelledby="h-plans">
            <h2 data-rise id="h-plans" className="home-h2">Join a plan</h2>
            <p data-rise className="home-p">Karaoke on Friday, brunch on Sunday, a +1 for a gig. Ask to join with a line about you; the host chooses who comes, and you get the plan's chat.</p>
            <img data-rise src={LAGOS_BRIDGE_PHOTO} alt="Third Mainland Bridge lit up at night" className="home-pic" width={1920} height={1323} loading="lazy" />
            <ul data-rise className="home-plans">
              {plans.slice(0, 4).map((p) => (
                <li key={p.id}>
                  <Link to={`/city/plans/${p.id}`} className="home-plan">
                    <span className="home-plan-title">{p.title}</span>
                    <span className="home-plan-meta">{p.host.name} is hosting · {when(p.startsAt)}{p.area ? ` · ${p.area}` : ""}</span>
                    <span className="home-plan-act">{p.spotsLeft > 0 ? `${p.spotsLeft} spot${p.spotsLeft === 1 ? "" : "s"} left · ask to join` : "Full"}</span>
                  </Link>
                </li>
              ))}
              {plans.length === 0 && <li className="home-p">No open plans this minute. Post the first one: it takes thirty seconds.</li>}
            </ul>
            <Link data-rise to="/start/explore?compose=plan" className="home-btn mt-6">Post a plan</Link>
          </section>

          <section ref={chapter(3)} data-layer="people" className="home-sec" aria-labelledby="h-free">
            <h2 data-rise id="h-free" className="home-h2">See who's free</h2>
            <p data-rise className="home-p">Put a line on the Lagos wall for 24 hours — "free now", "need a +1" — with your area, never your location. Strangers can only send a request; you choose who to answer.</p>
            <ul data-rise className="home-wall">
              {free.slice(0, 6).map((s) => (
                <li key={s.person.id}><strong>{s.person.name}</strong> “{s.text}”<span>{s.area || CITY}</span></li>
              ))}
            </ul>
            <img data-rise src={LAGOS_BEACH_PHOTO} alt="Elegushi Beach, Lagos, late afternoon" className="home-pic" width={1920} height={887} loading="lazy" />
            <Link data-rise to="/start/explore?compose=status" className="home-btn mt-6">Put me on the wall</Link>
          </section>
        </div>
      </div>

      {/* The one full-width break: the city itself */}
      <section className="home-band kj-dark" aria-labelledby="h-build">
        <img src={LAGOS_SKYLINE_PHOTO} alt="Lagos Island skyline across the marina" className="home-band-pic" width={1920} height={512} loading="lazy" />
        <div className="home-band-text">
          <h2 id="h-build" className="home-h2 text-white">Build your own day out</h2>
          <p className="home-p text-white">Tap places on the 3D map and add them to Day 1, Day 2, Day 3. We add up what it costs each person, then you share one link and collect everyone's share.</p>
          <Link to="/start/explore?tab=own" className="home-btn mt-6">Build on the map</Link>
        </div>

      </section>

      <div className="home-wrap">
        <section className="home-sec home-pay" aria-labelledby="h-pay">
          <h2 data-rise id="h-pay" className="home-h2">Everyone pays their own share</h2>
          <div className="home-runin">
            <p data-rise><strong>To begin,</strong> share one link in the group chat. Each person opens it, says they're in and pays for their own place by card, transfer or USSD. Nobody fronts the money.</p>
            <p data-rise><strong>If it's a big trip,</strong> they can pay monthly instead. A ₦300,000 trip over three months is ₦100,000 a month, charged to their card if they choose auto-pay.</p>
            <p data-rise><strong>From then on,</strong> Karije chases. Reminders go out by email before places are released, so the trip actually happens.</p>
          </div>
          <figure data-rise className="home-figure" data-ui>
            <div className="home-figure-row"><span>Ada</span><span>Paid in full</span><span>₦300,000</span></div>
            <div className="home-figure-row"><span>Bola</span><span>Paying monthly · 1 of 3</span><span>₦100,000</span></div>
            <div className="home-figure-row"><span>Chidi</span><span>Place reserved · pay by Fri</span><span>₦0</span></div>
            <figcaption>How a squad's page shows who's paid: ₦400,000 of ₦900,000 in, two places confirmed.</figcaption>
          </figure>
        </section>

        {events.length > 0 && (
          <section className="home-sec" aria-labelledby="h-events" ref={chapter(4)} data-layer="events">
            <h2 data-rise id="h-events" className="home-h2">What's on in Lagos</h2>
            <div className="home-events-grid">
            <ul data-rise className="home-events">
              {events.slice(0, 4).map((e) => (
                <li key={e.id}>
                  <Link to={`/events/${e.id}`} className="home-event">
                    <span className="home-event-date">{day(e.eventDate)}</span>
                    <span className="min-w-0"><span className="home-menu-name">{e.name}</span><span className="home-menu-note">{e.location}</span></span>
                    <span className="home-link">Make a plan</span>
                  </Link>
                </li>
              ))}
            </ul>
            <figure data-rise className="home-clip">
              <video ref={clip} src={BADAGRY_CLIP} poster={BADAGRY_POSTER} muted loop playsInline preload="none" width={1280} height={768}
                aria-label="The First Storey Building in Badagry" />
              <figcaption>The First Storey Building, Badagry: an hour from the city, and on the map for a day out.</figcaption>
            </figure>
            </div>
          </section>
        )}
      </div>

      {/* Two plans, two fields */}
      <section className="home-plans2" aria-labelledby="h-pricing">
        <h2 id="h-pricing" className="sr-only">What it costs</h2>
        <div className="home-field home-field-squad">
          <h3 data-rise className="home-field-name">For your squad</h3>
          <p data-rise className="home-field-who">Join trips, post plans, chat and pay your share. Planning with AI is free for your first trip, then ₦500 for three.</p>
          <p data-rise className="home-field-price">Free</p>
          <p data-rise className="home-field-per">to join, plan and pay your share</p>
          <Link data-rise to="/start/explore" className="home-btn">Open the map</Link>
        </div>
        <div className="home-field home-field-pro kj-dark">
          <h3 data-rise className="home-field-name">For agencies</h3>
          <p data-rise className="home-field-who">Your trips on the Lagos map, monthly payment plans for travellers, reminders and bookkeeping. We pay you after each trip.</p>
          <p data-rise className="home-field-price">₦10,000</p>
          <p data-rise className="home-field-per">a month, cancel any time</p>
          <Link data-rise to="/pro" className="home-btn">See Karije Pro</Link>
        </div>
      </section>

      <section className="home-wrap home-cta" aria-labelledby="h-cta">
        <div>
          <h2 data-rise id="h-cta" className="home-h2">Further than Lagos</h2>
          <p data-rise className="home-p">Tell us where the squad wants to go — Calabar for the carnival, Obudu, Idanre — and we'll build the trip around it, hotels and buses included.</p>
          <Link data-rise to="/start" className="home-btn mt-6">Plan a trip</Link>
        </div>
        <img data-rise src={CARNIVAL_PHOTO} alt="Dancers at the Calabar Carnival, Cross River" className="home-pic home-cta-pic" width={1600} height={1067} loading="lazy" />
      </section>

      <footer className="home-wrap home-foot">
        <p>Karije, group trips and plans in Lagos.</p>
        <nav aria-label="Footer" className="home-foot-links">
          <Link to="/start/explore">Explore</Link><Link to="/pricing">Pricing</Link><Link to="/pro">For agencies</Link>
          <Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link>
        </nav>
        <p>© {new Date().getFullYear()} Karije</p>
        <p className="home-credits">
          Photos:{" "}
          {PHOTO_CREDITS.map((c, i) => (
            <span key={c.page}>{i > 0 ? "; " : ""}<a href={c.page} target="_blank" rel="noopener noreferrer">{c.title}</a> by {c.artist}, {c.license}</span>
          ))}
          ; all via Wikimedia Commons.
        </p>
      </footer>
    </main>
  );
}

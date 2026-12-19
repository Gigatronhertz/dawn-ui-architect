import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Nav } from "@/components/Nav";
import { Avatar } from "@/components/city/bits";
import { WalkthroughRow } from "@/components/home/Explainers";
import { SiteFooter } from "@/components/home/SiteFooter";
import { useReveal } from "@/lib/reveal";
import { api } from "@/lib/api";
import { art, community, pic, when, type FeedItem, type Plan, type WallStatus } from "@/lib/community";
import type { Experience, EventItem } from "@/lib/experienceTypes";
import {
  BADAGRY_CLIP, BADAGRY_POSTER, BALOGUN_PHOTO, CARNIVAL_PHOTO, FREEDOM_PARK_PHOTO, HERO_PHOTO, LAGOS_BEACH_PHOTO,
  LAGOS_BRIDGE_PHOTO, LAGOS_SKYLINE_PHOTO, NIKE_GALLERY_PHOTO, OBUDU_PHOTO,
} from "@/lib/photos";

/**
 * The homepage, led by pictures and by the service: build your own trip,
 * explore Lagos, join a trip we run. The map is one small extra, not the
 * first screen. Each "how it works" loop is acted out on a phone with real
 * photos of the places in it; trips are reels; Connect has one section.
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

/** A video that plays only while it's on screen (and never for reduced motion). */
function useInViewPlay() {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) v.play().catch(() => {}); else v.pause(); }, { threshold: 0.4 });
    io.observe(v);
    return () => io.disconnect();
  }, []);
  return ref;
}

const FEATURES: { id: string; title: string; text: string; cta: string; to: string }[] = [
  { id: "free", title: "See who's free", cta: "Put me on the wall", to: "/start/explore?map=connect&compose=status",
    text: "Bored on a Friday? So is someone in your area. Say you're free and see who else is." },
  { id: "plan", title: "Join a plan", cta: "See open plans", to: "/connect?tab=plans",
    text: "Karaoke on Friday, brunch on Sunday, a +1 for a gig. Strangers become a crew, with the host choosing who comes." },
  { id: "ai", title: "Plan a trip with AI", cta: "Plan a trip", to: "/start",
    text: "One sentence in, a whole trip out, with real places and real prices." },
  { id: "pay", title: "Everyone pays their own share", cta: "How paying works", to: "/pricing",
    text: "Nobody fronts the money for the group. Each person pays for their own place, in full or monthly." },
  { id: "build", title: "Build your own day out", cta: "Build your day", to: "/start/explore?tab=own",
    text: "Pick the places yourself and see what the day costs each person." },
];

export default function Index() {
  const [trips, setTrips] = useState<Experience[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [free, setFree] = useState<WallStatus[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const reel = useInViewPlay();
  useReveal([trips.length, plans.length, events.length]);

  useEffect(() => {
    document.title = "Karije · Group trips and plans in Lagos";
    api.getListings(CITY).then((d) => setTrips((d.experiences ?? []).filter((e) => !e.state || e.state === CITY))).catch(() => {});
    community.feed(CITY).then((r) => setPlans(r.items.filter((i): i is FeedItem & Plan => i.kind === "plan"))).catch(() => {});
    community.wall(CITY).then((r) => setFree(r.statuses)).catch(() => {});
    api.getEvents(CITY).then((r) => setEvents(r.events ?? [])).catch(() => {});
  }, []);

  return (
    <main className="home bg-background text-foreground">
      <Nav />

      {/* First screen: a Lagos photograph, what Karije does, and two ways in */}
      <section className="ih" aria-labelledby="h-top">
        <img src={LAGOS_BEACH_PHOTO} alt="Elegushi Beach, Lagos, at sunset" className="ih-bg" fetchPriority="high" />
        <div className="ih-in">
          <div className="ih-text">
            <h1 id="h-top" className="home-h1 home-load">Where we dey go?</h1>
            <p className="home-lead home-load">Build your own trip or join one of ours, from a day out in Lagos to a weekend in Obudu. Everyone pays their own share, in full or monthly.</p>
            <div className="flex flex-wrap items-center gap-3 mt-8 home-load">
              <Link to="/start" className="home-btn">Build your trip</Link>
              <Link to="/start/explore" className="home-btn is-light">Explore Lagos</Link>
            </div>
          </div>
          <ul className="ih-cards" aria-label="Places people go">
            <li className="home-load"><img src={FREEDOM_PARK_PHOTO} alt="" /><span><b>Freedom Park</b>Live music on weekends</span></li>
            <li className="home-load"><img src={NIKE_GALLERY_PHOTO} alt="" /><span><b>Nike Art Gallery</b>Free to visit</span></li>
            <li className="home-load"><img src={OBUDU_PHOTO} alt="" /><span><b>Obudu Mountains</b>A weekend away</span></li>
          </ul>
        </div>
      </section>

      {/* The service: three ways to go, each carried by its picture */}
      <section className="home-wrap doors" aria-labelledby="h-ways">
        <h2 data-rise id="h-ways" className="home-h2">Three ways to go</h2>
        <div className="doors-grid">
          <Link data-rise to="/start" className="door is-big">
            <img src={HERO_PHOTO} alt="The view over Idanre Hills, Ondo" loading="lazy" />
            <span className="door-text"><b>Build your own trip</b><span>Say where, how many and what each person can spend. Karije plans the days and the prices, Lagos or anywhere in Nigeria.</span><i>Build your trip</i></span>
          </Link>
          <Link data-rise to="/start/explore" className="door">
            <img src={BALOGUN_PHOTO} alt="Balogun Market, Lagos Island" loading="lazy" />
            <span className="door-text"><b>Explore Lagos</b><span>Beaches, galleries, markets and nights out, picked and priced.</span><i>Explore Lagos</i></span>
          </Link>
          <Link data-rise to="/start/explore?view=list&tab=ours" className="door">
            <video ref={reel} src={BADAGRY_CLIP} poster={BADAGRY_POSTER} muted loop playsInline preload="none" aria-label="The First Storey Building in Badagry" />
            <span className="door-text"><b>Join a trip we run</b><span>Badagry, Tarkwa Bay and more. Bring your squad.</span><i>See the trips</i></span>
          </Link>
          <Link data-rise to="/start/explore?view=map" className="door-map">
            <span><b>Prefer a map?</b> See Lagos on the map</span><span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>

      {/* Each feature, acted out */}
      <section className="home-wrap hw" aria-labelledby="h-how">
        <h2 data-rise id="h-how" className="home-h2 hw-title">How Karije works</h2>
        {FEATURES.filter((f) => f.id === "ai" || f.id === "pay" || f.id === "build").map((f, i) => <WalkthroughRow key={f.id} id={f.id} title={f.title} text={f.text} cta={f.cta} to={f.to} flip={i % 2 === 1} />)}
      </section>

      {/* Trips, as reels */}
      <section className="hr kj-dark" aria-labelledby="h-trips">
        <img src={LAGOS_SKYLINE_PHOTO} alt="Lagos Island skyline across the marina" className="hr-sky" width={1920} height={512} loading="lazy" />
        <div className="home-wrap relative">
          <h2 data-rise id="h-trips" className="home-h2">Trips we run</h2>
          <p data-rise className="home-p !text-white/85">Picked, priced and run by Karije. Bring your squad; each person pays for their own place.</p>
        </div>
        <div className="home-wrap"><div className="hr-rail" aria-label="Trips">
          {trips.slice(0, 10).map((t) => (
            <Link key={t.id} to={`/start/explore?view=list&trip=${encodeURIComponent(t.id)}`} className="hr-tile">
              <span className="hr-fallback" aria-hidden="true">{t.name[0]}</span>
              {art(t.imageId, 440, 780) && <img src={art(t.imageId, 440, 780)!} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
              <span className="hr-cap"><b>{t.name}</b><span>{naira(t.pricePerPersonPerDay)} a day · {t.location}</span></span>
            </Link>
          ))}
        </div></div>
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

      {/* Karije Connect: the people side, mentioned once */}
      <section className="home-wrap hp" aria-labelledby="h-connect">
        <div className="hp-head">
          <div>
            <h2 data-rise id="h-connect" className="home-h2">Karije Connect</h2>
            <p data-rise className="home-p">Early access in Lagos. Everyone on a trip you book is in its group chat, and you can tag along on open plans or see who's free tonight.</p>
          </div>
          <Link data-rise to="/connect" className="home-btn">Open Karije Connect</Link>
        </div>
        {free.length > 0 && (
          <Link data-rise to="/connect?tab=free" className="hx-free hc-free" aria-label={`${free.length} free in Lagos right now`}>
            <span className="hx-faces">
              {free.slice(0, 5).map((s) => <span key={s.person.id} className="hx-face"><Avatar person={s.person} size={44} /></span>)}
            </span>
            <span><strong>{free.length} free</strong> in Lagos right now</span>
          </Link>
        )}
        {FEATURES.filter((f) => f.id === "plan").map((f) => <WalkthroughRow key={f.id} id={f.id} title={f.title} text={f.text} cta={f.cta} to={f.to} flip={false} />)}
        {plans.length === 0 ? (
          <p data-rise className="home-p">No open plans this minute. Post the first one: it takes thirty seconds.</p>
        ) : (
          <ul className="hp-grid">
            {plans.slice(0, 3).map((p) => (
              <li key={p.id} data-rise>
                <Link to={`/city/plans/${p.id}`} className="hp-post" data-ui>
                  <span className="hp-post-head"><Avatar person={p.host} size={32} ring /><span><b>{p.host.name.split(" ")[0]}</b> is hosting</span></span>
                  {p.image ? <img src={pic(p.image)!} alt="" loading="lazy" className="hp-post-pic" />
                    : <span className="hp-post-pic hp-post-type">{p.title}</span>}
                  <span className="hp-post-body">
                    {p.image && <b>{p.title}</b>}
                    <span>{when(p.startsAt)}{p.area ? ` · ${p.area}` : ""}</span>
                    <span className="hp-post-act">{p.spotsLeft > 0 ? `${p.spotsLeft} spot${p.spotsLeft === 1 ? "" : "s"} left · Ask to join` : "Full"}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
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

      {/* Two plans, two fields */}
      <section className="home-plans2" aria-labelledby="h-pricing">
        <h2 id="h-pricing" className="sr-only">What it costs</h2>
        <div className="home-field home-field-squad">
          <h3 data-rise className="home-field-name">For your squad</h3>
          <p data-rise className="home-field-who">Join trips, post plans, chat and pay your share. Planning with AI is free for your first trip, then ₦500 for three.</p>
          <p data-rise className="home-field-price">Free</p>
          <p data-rise className="home-field-per">to join, plan and pay your share</p>
          <Link data-rise to="/start" className="home-btn">Build your trip</Link>
        </div>
        <div className="home-field home-field-pro kj-dark">
          <h3 data-rise className="home-field-name">For agencies</h3>
          <p data-rise className="home-field-who">Your trips on Karije, monthly payment plans for travellers, reminders and bookkeeping. We pay you after each trip.</p>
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

      <SiteFooter />
    </main>
  );
}

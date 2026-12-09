import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Nav } from "@/components/Nav";
import { Avatar } from "@/components/city/bits";
import { useLoop, WALKTHROUGHS } from "@/components/home/Explainers";
import { Pause, Play } from "lucide-react";
import { api } from "@/lib/api";
import { art, community, pic, when, type FeedItem, type Plan, type WallStatus } from "@/lib/community";
import type { Experience, EventItem } from "@/lib/experienceTypes";
import { CARNIVAL_PHOTO, BADAGRY_CLIP, BADAGRY_POSTER, LAGOS_SKYLINE_PHOTO, PHOTO_CREDITS } from "@/lib/photos";

/**
 * The homepage, made like the apps people already live in: a bright first
 * screen with the live map of Lagos on a phone and the faces of who's free
 * right now, then each feature acted out in a short loop, trips as reels and
 * open plans as posts.
 */
const HomeStage = lazy(() => import("@/components/home/HomeStage"));

const CITY = "Lagos";
const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const day = (d: string | null) =>
  d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" }) : "";

/** Parts of each section rise in as it arrives (once), heading first. */
function useReveal(deps: unknown[]) {
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>("[data-rise]:not(.is-in)");
    if (!("IntersectionObserver" in window)) { els.forEach((e) => e.classList.add("is-in")); return; }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
    }, { rootMargin: "0px 0px 40% 0px" });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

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
  { id: "free", title: "See who's free", cta: "Put me on the wall", to: "/start/explore?compose=status",
    text: "Bored on a Friday? So is someone in your area. Say you're free and see who else is." },
  { id: "plan", title: "Join a plan", cta: "See open plans", to: "/start/explore?view=list&tab=plans",
    text: "Karaoke on Friday, brunch on Sunday, a +1 for a gig. Strangers become a crew, with the host choosing who comes." },
  { id: "ai", title: "Plan a trip with AI", cta: "Plan a trip", to: "/start",
    text: "One sentence in, a whole trip out, with real places and real prices." },
  { id: "pay", title: "Everyone pays their own share", cta: "How paying works", to: "/pricing",
    text: "Nobody fronts the money for the group. Each person pays for their own place, in full or monthly." },
  { id: "build", title: "Build your own day out", cta: "Build on the map", to: "/start/explore?tab=own",
    text: "Pick the places yourself on the map and see the cost per person add up." },
];

/**
 * One feature: its phone acting it out, and the steps in words beside it.
 * The step being shown lights up and fills; tap any step to see it.
 */
function FeatureRow({ f, flip }: { f: (typeof FEATURES)[number]; flip: boolean }) {
  const w = WALKTHROUGHS[f.id];
  const { ref, step, still, paused, setPaused, jump, playing } = useLoop(w.times);
  const now = w.steps.reduce((k, s, i) => (step >= s.at ? i : k), 0);
  const holdOf = (i: number) => {
    const from = w.steps[i].at, to = w.steps[i + 1]?.at ?? w.times.length + 1;
    let ms = 0; for (let k = from; k < to; k++) ms += k < w.times.length ? w.times[k] : 3200;
    return ms;
  };
  const Demo = w.Demo;
  return (
    <article ref={ref as React.RefObject<HTMLElement>} className={`hw-row${flip ? " is-flip" : ""}`} aria-labelledby={`h-${f.id}`}>
      <div className="hw-demo"><Demo step={step} /></div>
      <div className="hw-text">
        <h3 data-rise id={`h-${f.id}`} className="home-h2">{f.title}</h3>
        <p data-rise className="home-p">{f.text}</p>
        <ol className="hw-steps" aria-label={`How ${f.title.toLowerCase()} works`}>
          {w.steps.map((s, i) => (
            <li key={s.at}>
              <button type="button" onClick={() => jump(s.at)} aria-current={i === now ? "step" : undefined}
                className={`hw-step${i === now ? " is-now" : ""}${i < now ? " is-done" : ""}`}>
                <span className="hw-step-bar" aria-hidden="true">
                  {i === now && !still && <i key={now} style={{ animationDuration: `${holdOf(i)}ms`, animationPlayState: playing ? "running" : "paused" }} />}
                </span>
                <span>{s.text}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 mt-6">
          <Link to={f.to} className="home-link">{f.cta}</Link>
          {!still && (
            <button type="button" onClick={() => setPaused(!paused)} className="hw-pause" aria-pressed={paused}>
              {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}{paused ? "Play" : "Pause"}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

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

      {/* First screen: bright, the live city on a phone, and the faces of who's free */}
      <section className="hx" aria-labelledby="h-top">
        <div className="hx-text">
          <h1 id="h-top" className="home-h1 home-load">Where we dey go?</h1>
          <p className="home-lead home-load">Lagos on one map: trips we run, plans you can join and who's free tonight. Everyone pays their own share.</p>
          <div className="flex flex-wrap items-center gap-3 mt-8 home-load">
            <Link to="/start/explore" className="home-btn is-ink">Open the map</Link>
            <Link to="/start" className="home-btn is-light">Plan a trip with AI</Link>
          </div>
          {free.length > 0 && (
            <Link to="/start/explore" className="hx-free home-load" aria-label={`${free.length} free in Lagos right now`}>
              <span className="hx-faces">
                {free.slice(0, 5).map((s) => <span key={s.person.id} className="hx-face"><Avatar person={s.person} size={44} /></span>)}
              </span>
              <span><strong>{free.length} free</strong> in Lagos right now</span>
            </Link>
          )}
        </div>
        <div className="hx-phone kj-dark" data-ui aria-label="The live map of Lagos">
          <div className="hx-screen">
            <Suspense fallback={null}><HomeStage city={CITY} layer="all" label="Live in Lagos" /></Suspense>
          </div>
        </div>
      </section>

      {/* Each feature, acted out */}
      <section className="home-wrap hw" aria-labelledby="h-how">
        <h2 data-rise id="h-how" className="home-h2 hw-title">How Karije works</h2>
        {FEATURES.map((f, i) => <FeatureRow key={f.id} f={f} flip={i % 2 === 1} />)}
      </section>

      {/* Trips, as reels */}
      <section className="hr kj-dark" aria-labelledby="h-trips">
        <img src={LAGOS_SKYLINE_PHOTO} alt="Lagos Island skyline across the marina" className="hr-sky" width={1920} height={512} loading="lazy" />
        <div className="home-wrap relative">
          <h2 data-rise id="h-trips" className="home-h2">Trips we run</h2>
          <p data-rise className="home-p !text-white/85">Picked, priced and run by Karije. Bring your squad; each person pays for their own place.</p>
        </div>
        <div className="home-wrap"><div className="hr-rail" aria-label="Trips">
          <figure className="hr-tile">
            <video ref={reel} src={BADAGRY_CLIP} poster={BADAGRY_POSTER} muted loop playsInline preload="none" aria-label="The First Storey Building in Badagry" />
            <figcaption className="hr-cap"><b>Badagry</b><span>An hour from the city, a day out</span></figcaption>
          </figure>
          {trips.slice(0, 10).map((t) => (
            <Link key={t.id} to={`/start/explore?view=list&trip=${encodeURIComponent(t.id)}`} className="hr-tile">
              <span className="hr-fallback" aria-hidden="true">{t.name[0]}</span>
              {art(t.imageId, 440, 780) && <img src={art(t.imageId, 440, 780)!} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
              <span className="hr-cap"><b>{t.name}</b><span>{naira(t.pricePerPersonPerDay)} a day · {t.location}</span></span>
            </Link>
          ))}
        </div></div>
      </section>

      {/* Open plans, as posts */}
      <section className="home-wrap hp" aria-labelledby="h-plans">
        <div className="hp-head">
          <h2 data-rise id="h-plans" className="home-h2">Open plans right now</h2>
          <Link data-rise to="/start/explore?compose=plan" className="home-btn">Post a plan</Link>
        </div>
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
          Photos and video:{" "}
          {PHOTO_CREDITS.map((c, i) => (
            <span key={c.page}>{i > 0 ? "; " : ""}<a href={c.page} target="_blank" rel="noopener noreferrer">{c.title}</a> by {c.artist}, {c.license}</span>
          ))}
          ; all via Wikimedia Commons.
        </p>
      </footer>
    </main>
  );
}

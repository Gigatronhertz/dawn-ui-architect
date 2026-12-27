/**
 * /o/:handle — an organiser's public profile.
 *
 * Their most recent trip, full-bleed, with their name painted across it the
 * way a name goes on the side of a bus. Then what they have on sale now, the
 * photographs of where they've taken people (tap one to see it large), the
 * trips they've already run, and what people who went said.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useParams } from "react-router-dom";
import { ArrowUpRight, ChevronLeft, ChevronRight, Instagram, MessageCircle, X } from "lucide-react";
import { Nav } from "@/components/Nav";
import { SiteFooter } from "@/components/home/SiteFooter";
import { DanfoDrawing, Doodle, Stamp, CORAL, YELLOW } from "@/components/home/Drawings";
import { ApiError, imageUrl, organisersApi, type AgencyListing, type OrganiserProfileData } from "@/lib/api";
import { useReveal } from "@/lib/reveal";
import { organiserLine } from "@/lib/organiserLine";
import "@/styles/organisers.css";

const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const fmtDay = (s: string | null) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" }) : "Date to come");
const fmtMonthYear = (s: string | null) => (s ? new Date(`${s.slice(0, 10)}T12:00:00`).toLocaleDateString("en-NG", { month: "short", year: "numeric" }) : null);
const waLink = (n: string) => `https://wa.me/${n.replace(/[^\d]/g, "").replace(/^0/, "234")}`;

type Photo = OrganiserProfileData["gallery"][number];

export default function OrganiserProfile() {
  const { handle = "" } = useParams();
  const [data, setData] = useState<OrganiserProfileData | null>(null);
  const [missing, setMissing] = useState<"none" | "404" | "error">("none");
  const [open, setOpen] = useState<number | null>(null);
  useReveal([data?.organiser.handle ?? "", missing]);

  useEffect(() => {
    setData(null); setMissing("none");
    organisersApi.profile(handle)
      .then((d) => { setData(d); document.title = `${d.organiser.name} · Trips on Karije`; })
      .catch((e) => { setMissing(e instanceof ApiError && e.status === 404 ? "404" : "error"); document.title = "Organiser · Karije"; });
  }, [handle]);

  if (missing !== "none") {
    return (
      <main className="home og bg-background text-foreground">
        <Nav />
        <section className="og-lost" aria-labelledby="h-lost">
          <div className="og-wrap og-lost-grid">
            <div>
              <h1 id="h-lost" className="og-h1">{missing === "404" ? "No organiser here" : "Could not load"}</h1>
              <p className="og-lead">{missing === "404"
                ? "This link doesn't match a verified organiser on Karije. They may have changed their link name."
                : "Something went wrong loading this organiser. Check your connection and try again."}</p>
              <div className="og-acts">
                <Link to="/trips/organisers" className="og-btn">See all organisers</Link>
                {missing === "error" && <button type="button" className="og-link" onClick={() => location.reload()}>Try again</button>}
              </div>
            </div>
            <DanfoDrawing className="og-lost-bus" />
          </div>
        </section>
        <SiteFooter />
      </main>
    );
  }

  if (!data) {
    return (
      <main className="home og bg-background text-foreground">
        <Nav />
        <section className="og-hero is-loading" aria-busy="true" aria-label="Loading organiser"><div className="og-hero-pic" /></section>
      </main>
    );
  }

  const o = data.organiser;
  const cover = imageUrl(o.coverUrl);
  const logo = imageUrl(o.logoUrl);
  const since = o.memberSince ? new Date(o.memberSince * 1000).getFullYear() : null;
  const first = data.openTrips[0];

  return (
    <main className="home og bg-background text-foreground">
      <Nav />

      {/* ── Their latest trip, full-bleed, with their name across it ── */}
      <section className="og-hero" aria-labelledby="h-name">
        <div className="og-hero-pic" style={{ background: o.color || "#15120f" }}>
          {cover && <img src={cover} alt={o.latestTripTitle ? `From ${o.name}'s trip: ${o.latestTripTitle}` : `A trip by ${o.name}`} />}
        </div>
        <div className="og-wrap og-hero-text">
          <h1 id="h-name" className="og-hero-name home-load" style={{ ["--len" as string]: String(Math.max(8, o.name.length)) }}>{o.name}</h1>
          {o.tagline && <p className="og-hero-tag home-load">{o.tagline}</p>}
          <div className="og-hero-who home-load">
            {logo && <img src={logo} alt={`${o.name} logo`} className="og-hero-logo" />}
            <p className="og-hero-line">{organiserLine(o)}</p>
          </div>
          <div className="og-hero-acts home-load">
            {first && <a href="#on-sale" className="og-btn is-yellow">See trips on sale</a>}
            {o.waNumber && <a href={waLink(o.waNumber)} target="_blank" rel="noreferrer" className="og-pill"><MessageCircle aria-hidden="true" /> WhatsApp</a>}
            {o.instagram && <a href={`https://instagram.com/${o.instagram}`} target="_blank" rel="noreferrer" className="og-pill"><Instagram aria-hidden="true" /> @{o.instagram}</a>}
          </div>
        </div>
        <Stamp text="Verified" sub="by Karije" color={YELLOW} rotate={8} className="og-hero-stamp" />
      </section>

      {/* ── Who they are, and the numbers that are true ── */}
      <section className="og-about" aria-labelledby="h-about">
        <div className="og-wrap og-about-grid">
          <div>
            <h2 data-rise id="h-about" className="og-h2">About {o.name}</h2>
            <p data-rise className={`og-statement${(o.bio || "").length > 170 ? " is-long" : ""}`}>{o.bio || o.tagline || `${o.name} runs group trips on Karije. Every organiser here is checked by Karije before they can sell a trip.`}</p>
          </div>
          <ul className="og-facts" data-rise>
            <li><span>On sale now</span> <b>{data.openTrips.length}</b></li>
            <li><span>{data.pastTrips.length === 1 ? "Trip" : "Trips"} run</span> <b>{data.pastTrips.length}</b></li>
            <li><span>{o.rating.count ? `Rating, from ${o.rating.count}` : "No reviews yet"}</span> <b>{o.rating.count && o.rating.avg != null ? o.rating.avg.toFixed(1) : "New"}</b></li>
            {since && <li><span>On Karije since</span> <b>{since}</b></li>}
          </ul>
        </div>
      </section>

      {/* ── On sale now ── */}
      <section id="on-sale" className="og-sale" aria-labelledby="h-sale">
        <div className="og-wrap">
          <div className="og-sec-head">
            <h2 data-rise id="h-sale" className="og-h2">On sale now</h2>
            <Doodle name="ticket" className="og-sec-doodle" />
          </div>
          {data.openTrips.length === 0 ? (
            <div className="og-sale-none" data-rise>
              <p className="og-statement">Nothing on sale right now. {o.waNumber ? "Ask them on WhatsApp what's next, or" : "Have a look at"} trips other organisers are running.</p>
              <div className="og-acts"><Link to="/trips/organisers#trips" className="og-btn">Other organisers' trips</Link></div>
            </div>
          ) : (
            <ul className="og-sale-list">
              {data.openTrips.map((t, i) => <SaleCard key={t.id} t={t} big={i === 0 && data.openTrips.length % 2 === 1} />)}
            </ul>
          )}
        </div>
      </section>

      {/* ── Where they've been ── */}
      {data.gallery.length > 0 && (
        <section className="og-gallery" aria-labelledby="h-gal">
          <div className="og-wrap">
            <div className="og-sec-head">
              <h2 data-rise id="h-gal" className="og-h2">Where they've been</h2>
              <p data-rise className="og-sec-sub">{data.gallery.length} {data.gallery.length === 1 ? "photo" : "photos"} from {o.name}'s trips. Tap one to see it large.</p>
            </div>
            <ul className="og-masonry">
              {data.gallery.map((g, i) => (
                <li key={g.id} data-rise>
                  <button type="button" className="og-shot" onClick={() => setOpen(i)} aria-label={`View photo ${i + 1} of ${data.gallery.length}${g.caption ? `: ${g.caption}` : ""}`}>
                    <img src={imageUrl(g.url) || ""} alt={g.caption || (g.tripTitle ? `On ${g.tripTitle}` : `A trip by ${o.name}`)} loading="lazy" />
                  </button>
                  {(g.caption || g.tripTitle) && (
                    <p className="og-shot-cap">
                      {g.caption}{g.caption && g.tripTitle ? " · " : ""}{g.tripTitle && <span>{g.tripTitle}</span>}
                      {g.takenOn && <span className="og-shot-date"> {fmtMonthYear(g.takenOn)}</span>}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* ── Trips they've run ── */}
      {data.pastTrips.length > 0 && (
        <section className="og-past" aria-labelledby="h-past">
          <div className="og-wrap og-past-grid">
            <div className="og-past-head">
              <h2 data-rise id="h-past" className="og-h2">Trips they've run</h2>
              <Stamp text="Been" sub="and back" color={CORAL} rotate={-7} className="og-past-stamp" />
            </div>
            <ol className="og-past-list" reversed>
              {data.pastTrips.map((t) => (
                <li key={t.id} data-rise>
                  <span className="og-past-pic">{t.coverUrl ? <img src={imageUrl(t.coverUrl) || ""} alt="" loading="lazy" /> : <Doodle name="pin" />}</span>
                  <span className="og-past-name">{t.title}</span>
                  <span className="og-past-where">{t.destination}</span>
                  <span className="og-past-when">{fmtMonthYear(t.date)}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      {/* ── What people who went said ── */}
      <section className="og-reviews" aria-labelledby="h-rev">
        <div className="og-wrap">
          <div className="og-sec-head">
            <h2 data-rise id="h-rev" className="og-h2">From people who went</h2>
            {o.rating.count > 0 && o.rating.avg != null && (
              <p data-rise className="og-rev-score"><b>{o.rating.avg.toFixed(1)}</b> <StarRow value={o.rating.avg} /><span className="sr-only">out of 5</span> from {o.rating.count} {o.rating.count === 1 ? "review" : "reviews"}</p>
            )}
          </div>
          {data.reviews.length === 0 ? (
            <p data-rise className="og-statement og-rev-none">No reviews yet. Only people who paid for a trip and went on it can review {o.name}, once the trip has happened.</p>
          ) : (
            <ul className="og-rev-list">
              {data.reviews.map((r, i) => (
                <li key={i} data-rise className={i === 0 ? "is-lead" : ""}>
                  <blockquote>
                    <p className="og-rev-stars"><span className="sr-only">{r.rating} out of 5</span><StarRow value={r.rating} /></p>
                    {r.body && <p className="og-rev-body">{r.body}</p>}
                    <footer>{r.name}, {new Date(r.at * 1000).toLocaleDateString("en-NG", { month: "long", year: "numeric" })}</footer>
                  </blockquote>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* ── The close ── */}
      <section className="og-close" aria-labelledby="h-close">
        <div className="og-wrap og-close-grid">
          <div>
            <h2 data-rise id="h-close" className="og-close-word" style={{ ["--len" as string]: String(Math.max(10, (first ? `Ride with ${o.name}` : "See who else is going").length)) }}>{first ? `Ride with ${o.name}` : "See who else is going"}</h2>
            <p data-rise className="og-p">{first ? `${first.name}, ${fmtDay(first.date)}. Pay for your own place in full${first.monthly ? " or monthly" : ""}.` : "Other organisers on Karije have trips on sale now."}</p>
            <div data-rise className="og-acts">
              <Link to={first ? first.href : "/trips/organisers"} className="og-btn">{first ? "Book your place" : "All organisers"}</Link>
              <Link to="/trips/organisers" className="og-link">More organisers <ArrowUpRight aria-hidden="true" /></Link>
            </div>
          </div>
          <DanfoDrawing className="og-close-bus" />
        </div>
      </section>

      <SiteFooter />

      {open !== null && createPortal(
        <div className="og og-lb-root"><Lightbox photos={data.gallery} index={open} onIndex={setOpen} onClose={() => setOpen(null)} /></div>,
        document.body,
      )}
    </main>
  );
}

function SaleCard({ t, big }: { t: AgencyListing; big: boolean }) {
  const pic = t.imageId ? imageUrl(`/api/trip-image/${t.imageId}`) : null;
  const monthly = t.monthly ? Math.ceil(t.perPerson / t.monthly.maxMonths) : null;
  return (
    <li className={`og-sale-card${big ? " is-big" : ""}`} data-rise>
      <Link to={t.href} className="og-sale-link">
        <div className="og-sale-pic" style={{ background: t.colorFallback }}>
          {pic ? <img src={pic} alt="" loading="lazy" /> : <span aria-hidden="true">{t.location.split(",")[0]}</span>}
          <span className="og-sale-date">{fmtDay(t.date)}</span>
        </div>
        <div className="og-sale-text">
          <h3 className="og-sale-name">{t.name}</h3>
          {big && t.tagline && <p className="og-sale-tag">{t.tagline}</p>}
          <p className="og-sale-price"><b>{naira(t.perPerson)}</b> a person</p>
          <p className="og-sale-monthly">{monthly && t.monthly ? `Or about ${naira(monthly)} a month over ${t.monthly.maxMonths} months` : "Pay in full to book"}</p>
          <p className="og-sale-meta">{t.location} · {t.days} {t.days === 1 ? "day" : "days"}{t.groupMax ? ` · up to ${t.groupMax} people` : ""}</p>
          <span className="og-sale-go">See the trip <ArrowUpRight aria-hidden="true" /></span>
        </div>
      </Link>
    </li>
  );
}

/** A photo large: arrows and Escape on a keyboard, swipe on a phone, focus kept inside. */
function Lightbox({ photos, index, onIndex, onClose }: { photos: Photo[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const touch = useRef<number | null>(null);
  const n = photos.length;
  const go = useCallback((d: number) => onIndex((index + d + n) % n), [index, n, onIndex]);
  const p = photos[index];

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prevOverflow; back?.focus?.(); };
  }, []);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "Tab" && box.current) {
        const f = box.current.querySelectorAll<HTMLElement>("button");
        if (!f.length) return;
        const a = f[0], z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      }
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [go, onClose]);

  return (
    <div
      ref={box}
      className="og-lb"
      role="dialog"
      aria-modal="true"
      aria-label={`Photo ${index + 1} of ${n}`}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (touch.current === null) return;
        const dx = e.changedTouches[0].clientX - touch.current;
        touch.current = null;
        if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
      }}
    >
      <button ref={closeBtn} type="button" className="og-lb-close" onClick={onClose} aria-label="Close"><X /></button>
      <figure className="og-lb-fig">
        <img key={p.id} src={imageUrl(p.url) || ""} alt={p.caption || p.tripTitle || "Trip photo"} />
        <figcaption>
          <span>{p.caption || p.tripTitle || "\u00a0"}{p.caption && p.tripTitle ? ` · ${p.tripTitle}` : ""}</span>
          <span className="og-lb-count">{index + 1} / {n}</span>
        </figcaption>
      </figure>
      {n > 1 && (
        <>
          <button type="button" className="og-lb-nav is-prev" onClick={() => go(-1)} aria-label="Previous photo"><ChevronLeft /></button>
          <button type="button" className="og-lb-nav is-next" onClick={() => go(1)} aria-label="Next photo"><ChevronRight /></button>
        </>
      )}
      <span className="sr-only" aria-live="polite">{p.caption || ""}</span>
    </div>
  );
}

/** Five drawn stars, filled up to the rating. Decorative: the number is said in words beside it. */
function StarRow({ value }: { value: number }) {
  const n = Math.round(value);
  return (
    <span className="og-stars" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((i) => (
        <svg key={i} viewBox="0 0 24 24" className={i <= n ? "is-on" : ""}>
          <path d="M12 2.8l2.7 5.9 6.4.7-4.8 4.3 1.4 6.3L12 16.8 6.3 20l1.4-6.3L2.9 9.4l6.4-.7z" strokeLinejoin="round" strokeWidth="1.8" />
        </svg>
      ))}
    </span>
  );
}

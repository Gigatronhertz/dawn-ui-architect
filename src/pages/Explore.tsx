import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { MapPin, Check, ArrowLeft, ArrowRight, CalendarDays, Users, X } from "lucide-react";
import { Nav } from "@/components/Nav";
import { BrandIcon, CATEGORY_ICON_PATHS } from "@/lib/brandIcons";
import { LAGOS_EXPERIENCES, type Experience, type DaySchedule } from "@/data/experiences";
import type { AgencyListing, MyTrip } from "@/lib/api";
import { api, imageUrl, session } from "@/lib/api";
import { lazy, Suspense } from "react";
import type { Layer } from "@/components/city/ExploreMapView";
import { NewPlanSheet, ProfileSetup, StatusSheet, useCommunityMe } from "@/components/city/forms";
import { PeopleWall, PlansFeed } from "@/components/city/sections";
import { Img } from "@/components/city/photos";
import { community, type CityInfo, type MapPin as CityPin } from "@/lib/community";
// The 3D map is a large library: load it only when a map is on screen.
const BuildMap = lazy(() => import("@/components/city/BuildMap").then((m) => ({ default: m.BuildMap })));
const ExploreMapView = lazy(() => import("@/components/city/ExploreMapView"));
const mapLoading = <div className="kj-dark fixed inset-0 md:top-[70px] bg-ink grid place-items-center"><div className="w-8 h-8 rounded-full border-2 border-signal border-t-transparent animate-spin" /></div>;
import { useAuth } from "@/contexts/AuthContext";
import BookNow from "@/components/trip/BookNow";
import { tripImageUrl } from "@/lib/tripImage";
import { toVenue, VENUE_VIBES, VIBE_EMOJI, type VenueItem } from "@/lib/attractions";
import type { NightlifeVenue, EventItem } from "@/lib/experienceTypes";
import { genderPrices, fromPrice, genderPriceText } from "@/lib/experienceTypes";
import { TRIP_CATEGORIES } from "@/lib/categories";
import { Premium } from "@/lib/premium";
import { inviteMessage } from "@/lib/shareMessage";

// ── Types ─────────────────────────────────────────────────────────────────────
type ExploreStep = "browse" | "detail" | "share";
type ExploreTab = "ours" | "nightlife" | "events" | "own" | "plans" | "people";
const tabToLayer = (t: ExploreTab): Layer => (t === "ours" || t === "own" ? "all" : t);
const layerToTab = (l: Layer): ExploreTab => (l === "all" || l === "trips" ? "ours" : l);

/** Vibe chips — `value` matches the `category` column on a curated trip. */
const VIBE_FILTERS = TRIP_CATEGORIES;

// ── Helpers ───────────────────────────────────────────────────────────────────
function formatNGN(amount: number): string {
  return `₦${amount.toLocaleString("en-NG")}`;
}

const cdnImg = tripImageUrl;

/** A Google Maps search link for a place name/address — no API key needed,
 *  works for any location string. */
function mapsSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * Generic nightlife photos for fallback venues — drawn from the real
 * attractions price table, which carries no photo of its own. Verified,
 * on-theme Unsplash photos, cycled by index so a grid of them isn't the
 * exact same picture repeated.
 */
const FALLBACK_NIGHTLIFE_IMAGES = [
  "1470225620780-dba8ba36b745", // DJ mixer, club lights
  "1566737236500-c8ac43014a67", // nightclub interior, crowd
  "1470337458703-46ad1756a187", // cocktail being poured
  "1543007630-9710e4a00a20",    // bar interior, warm lighting
];

function getScheduleForDays(exp: Experience, days: number): DaySchedule[][] {
  const result: DaySchedule[][] = [];
  for (let d = 0; d < days; d++) {
    const override = exp.scheduleOverrides?.[d];
    result.push(override ?? exp.schedule);
  }
  return result;
}

// ── Category metadata ─────────────────────────────────────────────────────────
const CAT_LABEL: Record<string, string> = {
  adventure: "Adventure",
  culture:   "Culture",
  nature:    "Nature",
  leisure:   "Chill",
  food:      "Food & Culture",
  nightlife: "Nightlife",
};

const CAT_COLOR: Record<string, string> = {
  adventure: "bg-ink text-signal",
  culture:   "bg-primary text-ink",
  nature:    "bg-sage text-parchment",
  leisure:   "bg-warm-grey text-white",
  food:      "bg-primary/90 text-white",
  nightlife: "bg-foreground text-background",
};

// ── Sub-components ────────────────────────────────────────────────────────────

function PageHeader({ onBack }: { onBack?: () => void }) {
  return (
    <>
      <Nav />
      {/* Clears the fixed nav bar */}
      <div aria-hidden="true" className="h-[77px]" />
      {onBack && (
        <div className="mx-auto max-w-[1280px] px-5 md:px-8 pt-6">
          <button onClick={onBack} className="kj-label text-xs text-muted-foreground hover:text-signal transition-colors">
            ← Back
          </button>
        </div>
      )}
    </>
  );
}

/**
 * A trip an agency listed. It links straight to the public plan page, which is
 * the same page its share link points at — one destination, one behaviour.
 */
function AgencyTripCard({ trip, mine }: { trip: AgencyListing; mine?: MyTrip }) {
  const navigate = useNavigate();
  const when = trip.date ? new Date(`${trip.date}T12:00:00`).toLocaleDateString("en-NG", { day: "numeric", month: "short" }) : null;
  return (
    <TileCard
      image={trip.imageId ? cdnImg(trip.imageId, 600, 800) : null}
      fallbackColor={trip.colorFallback}
      tag={trip.agency}
      corner={mine ? placeLabel(mine) : [when, trip.days === 1 ? "1 day" : `${trip.days} days`].filter(Boolean).join(" · ")}
      title={trip.name}
      sub={trip.location}
      price={trip.perPerson > 0 ? `${formatNGN(trip.perPerson)} each` : null}
      onSelect={() => navigate(trip.href)}
    />
  );
}

/**
 * The one card Explore uses for trips, nightlife and events: a tall photo
 * tile, like a reel. The name and price sit on a dark fade at the foot of the
 * picture; what kind of thing it is and how long sit in small chips on top.
 */
function TileCard({ image, fallbackColor, tag, corner, title, sub, price, onSelect }: {
  image?: string | null; fallbackColor?: string; tag?: React.ReactNode; corner?: React.ReactNode;
  title: string; sub?: string | null; price?: string | null; onSelect: () => void;
}) {
  return (
    <button type="button" onClick={onSelect} className="group relative block w-full aspect-[3/4] overflow-hidden rounded-3xl text-left text-white min-w-0 focus-visible:ring-4 focus-visible:ring-signal"
      style={{ backgroundColor: fallbackColor || "#1B1A17" }}>
      <span className="absolute inset-0 grid place-items-center font-display text-5xl md:text-7xl text-white/25" aria-hidden="true">{title.trim()[0]}</span>
      {image && (
        <Img src={image} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />
      )}
      <span className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/85 via-black/45 to-transparent" aria-hidden="true" />
      <span className="absolute top-2.5 left-2.5 right-2.5 flex flex-wrap gap-1.5">
        {tag && <span className="rounded-full bg-signal text-ink text-xs font-bold px-2.5 py-1 max-w-full truncate">{tag}</span>}
        {corner && <span className="rounded-full bg-black/60 text-white text-xs font-bold px-2.5 py-1 max-w-full truncate">{corner}</span>}
      </span>
      <span className="absolute inset-x-0 bottom-0 p-3 md:p-4 flex flex-col gap-0.5">
        <span className="font-display text-lg md:text-2xl leading-[1.1] line-clamp-2">{title}</span>
        {sub && <span className="text-xs md:text-sm text-white/80 truncate">{sub}</span>}
        {price && <span className="text-sm md:text-base font-extrabold mt-1">{price}</span>}
      </span>
    </button>
  );
}

function CuratedNightlifeCard({ v, onSelect }: { v: NightlifeVenue; onSelect: () => void }) {
  return (
    <TileCard
      image={v.imageId ? cdnImg(v.imageId, 600, 800) : null}
      fallbackColor={v.colorFallback}
      tag={v.vibe}
      title={v.name}
      sub={v.location}
      price={genderPriceText(v) || v.feeNote || (v.feeMax > 0 ? `₦${v.feeMin.toLocaleString()}–₦${v.feeMax.toLocaleString()}` : "Free entry")}
      onSelect={onSelect}
    />
  );
}

/** Fallback nightlife card — drawn from the real per-city attractions table
 *  when no admin-curated venue has been added for this city yet. Most of
 *  these venues now carry a real photo from the places import; the rest
 *  wear a generic on-theme nightlife photo (cycled by position) rather than
 *  a bare colour block. */
function FallbackNightlifeCard({ v, index, onSelect }: { v: VenueItem; index: number; onSelect: () => void }) {
  const realPhoto = imageUrl(v.imageUrl);
  const image = realPhoto || cdnImg(FALLBACK_NIGHTLIFE_IMAGES[index % FALLBACK_NIGHTLIFE_IMAGES.length], 600, 800);
  return (
    <TileCard image={image} tag="Nightlife" title={v.name} sub={v.address ?? null} price={v.feeNote} onSelect={onSelect} />
  );
}

/**
 * Nightlife in this city. Admin-curated venues (with a photo and a tagline)
 * take priority; where none have been added yet, falls back to the real
 * 272-venue attractions table filtered to the Nightlife vibe, so the section
 * still has something real to show rather than sitting empty.
 */
function NightlifeSection({
  city, curated, fallback, loading, onSelectVenue, onSelectFallback,
}: {
  city: string; curated: NightlifeVenue[]; fallback: VenueItem[]; loading: boolean;
  onSelectVenue: (v: NightlifeVenue) => void;
  onSelectFallback: (v: VenueItem) => void;
}) {
  if (loading) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 md:gap-5">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="aspect-[3/4] rounded-3xl bg-secondary animate-pulse" />
        ))}
      </div>
    );
  }

  if (curated.length === 0 && fallback.length === 0) {
    return (
      <div className="rounded-3xl bg-card p-10 text-center">
        <h2 className="font-marcellus text-2xl text-foreground mb-3">
          Nightlife in {city} is coming soon
        </h2>
        <p className="font-jost font-light text-sm text-muted-foreground leading-relaxed max-w-md mx-auto">
          We're still picking out the best bars, clubs and lounges here.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 md:gap-5">
      {curated.length > 0
        ? curated.map(v => <CuratedNightlifeCard key={v.id} v={v} onSelect={() => onSelectVenue(v)} />)
        : fallback.map((v, i) => <FallbackNightlifeCard key={v.id} v={v} index={i} onSelect={() => onSelectFallback(v)} />)}
    </div>
  );
}

function EventCard({ ev, onSelect }: { ev: EventItem; onSelect: () => void }) {
  const dateLabel = ev.eventDate
    ? new Date(ev.eventDate).toLocaleDateString(undefined, { day: "numeric", month: "short" })
    : "Date TBA";
  return (
    <TileCard
      image={ev.imageId ? cdnImg(ev.imageId, 600, 800) : null}
      fallbackColor={ev.colorFallback}
      tag={ev.category ? ev.category[0].toUpperCase() + ev.category.slice(1) : null}
      corner={dateLabel}
      title={ev.name}
      sub={ev.location}
      price={genderPriceText(ev) || ev.priceNote || (ev.priceMax > 0 ? `₦${ev.priceMin.toLocaleString()}–₦${ev.priceMax.toLocaleString()}` : "Free")}
      onSelect={onSelect}
    />
  );
}

/**
 * What's on in this city. Shows admin-curated events when any exist; falls
 * back to an honest "coming soon" rather than inventing listings — matching
 * the empty states used elsewhere on this page.
 */
function EventsSection({
  city, events, loading, onSelectEvent,
}: {
  city: string; events: EventItem[]; loading: boolean; onSelectEvent: (ev: EventItem) => void;
}) {
  if (loading) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 md:gap-5">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="aspect-[3/4] rounded-3xl bg-secondary animate-pulse" />
        ))}
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <div className="rounded-3xl bg-card p-10 text-center">
        <h2 className="font-marcellus text-2xl text-foreground mb-3">
          Events in {city} are coming soon
        </h2>
        <p className="font-jost font-light text-sm text-muted-foreground leading-relaxed max-w-md mx-auto">
          We're building out concerts, festivals and pop-ups your squad can plan a trip around.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 md:gap-5">
      {events.map(ev => <EventCard key={ev.id} ev={ev} onSelect={() => onSelectEvent(ev)} />)}
    </div>
  );
}

/**
 * A pair of actions for getting a place into whatever maps app someone
 * actually uses: a direct Google Maps link (zero-step, opens right there),
 * and a copy button for pasting into Apple Maps, Waze, or anything else.
 */
function MapsActions({ location }: { location: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-4 mt-2">
      <a
        href={mapsSearchUrl(location)}
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs font-jost font-medium text-signal hover:underline"
      >
        Open in Maps →
      </a>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(location)
            .then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); })
            .catch(() => {});
        }}
        className={`inline-flex items-center gap-1 border px-3 py-1.5 text-xs font-jost font-medium transition-colors ${
 copied
 ? "border-line text-foreground"
 : "border-border text-foreground hover:border-signal hover:text-signal"
 }`}
      >
        {copied ? (<><Check className="w-3 h-3" /> Copied</>) : "Copy location"}
      </button>
    </div>
  );
}

/** Shared overlay shell for the three detail views below — a bottom sheet on
 *  a phone, a centred card on a wider screen. */
function DetailOverlay({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <button
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
      />
      <div className="relative bg-card w-full sm:max-w-lg sm:mx-4 max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-none border border-border">
        {children}
      </div>
    </div>
  );
}

/** Full detail for an admin-curated nightlife venue — location, entry fee,
 *  and what's on which night, if the admin has set one up. */
function NightlifeVenueDetail({ venue, onClose }: { venue: NightlifeVenue; onClose: () => void }) {
  return (
    <DetailOverlay onClose={onClose}>
      <div className="relative h-48" style={{ backgroundColor: venue.colorFallback }}>
        {venue.imageId && (
          <img
            src={cdnImg(venue.imageId, 800, 480)}
            alt={venue.name}
            className="absolute inset-0 w-full h-full object-cover"
            onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-3 right-3 w-8 h-8 grid place-items-center bg-black/50 text-white hover:bg-black/70 transition"
        ><X className="w-4 h-4" aria-hidden="true" /></button>
        <div className="absolute bottom-4 left-5 right-5 text-white">
          <span className="text-xs font-jost font-medium px-2 py-1 bg-white/20 backdrop-blur-sm mb-2 inline-block">
            {venue.vibe}
          </span>
          <h2 className="font-marcellus text-2xl leading-snug">{venue.name}</h2>
        </div>
      </div>

      <div className="p-6 space-y-6">
        {venue.tagline && (
          <p className="font-jost font-light text-sm text-foreground leading-relaxed">{venue.tagline}</p>
        )}

        <div className="flex items-start justify-between gap-4 border-y border-border py-4">
          <div>
            <div className="kj-label text-xs text-muted-foreground mb-1">Location</div>
            <div className="flex items-center gap-1.5 font-jost text-sm text-foreground"><MapPin className="w-4 h-4 shrink-0" /> {venue.location}</div>
            <MapsActions location={venue.location} />
          </div>
          <div className="text-right shrink-0">
            <div className="kj-label text-xs text-muted-foreground mb-1">Entry</div>
            <div className="font-marcellus text-base text-foreground">
              {genderPriceText(venue) || venue.feeNote || (venue.feeMax > 0 ? `₦${venue.feeMin.toLocaleString()}–₦${venue.feeMax.toLocaleString()}` : "Free entry")}
            </div>
          </div>
        </div>

        {venue.weeklyProgram.length > 0 && (
          <div>
            <div className="flex items-center gap-4 mb-3">
              <span aria-hidden="true" className="kj-mark" />
              <span className="kj-eyebrow">
                What's on
              </span>
            </div>
            <ul className="space-y-2">
              {venue.weeklyProgram.map((entry, i) => (
                <li key={i} className="flex items-center justify-between gap-4 py-2 border-b border-border last:border-0">
                  <span className="font-jost font-medium text-sm text-foreground">{entry.day}</span>
                  <span className="font-jost font-light text-sm text-muted-foreground text-right">{entry.activity}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </DetailOverlay>
  );
}

/** Lighter detail for a fallback venue drawn from the attractions table —
 *  most now carry a real photo and address from the places import; a venue
 *  still missing either just shows what's actually known. */
function FallbackVenueDetail({ venue, onClose }: { venue: VenueItem; onClose: () => void }) {
  const photo = imageUrl(venue.imageUrl);
  return (
    <DetailOverlay onClose={onClose}>
      {photo ? (
        <div className="relative h-40">
          <img
            src={photo}
            alt=""
            className="absolute inset-0 w-full h-full object-cover"
            onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
          <button
            onClick={onClose}
            aria-label="Close"
            className="absolute top-3 right-3 w-8 h-8 grid place-items-center bg-black/50 text-white hover:bg-black/70 transition"
          ><X className="w-4 h-4" aria-hidden="true" /></button>
          <div className="absolute bottom-3 left-5 right-5 text-white">
            <h2 className="font-marcellus text-xl leading-snug">{venue.name}</h2>
          </div>
        </div>
      ) : (
        <div className="p-6 pb-0 flex items-start justify-between">
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 grid place-items-center bg-secondary text-muted-foreground hover:text-foreground transition"
          ><X className="w-4 h-4" aria-hidden="true" /></button>
        </div>
      )}
      <div className="p-6 space-y-5">
        {!photo && (
          <h2 className="font-marcellus text-2xl text-foreground leading-snug -mt-2">{venue.name}</h2>
        )}
        <div>
          <p className="text-xs font-jost font-light text-muted-foreground">{venue.vibe}</p>
          {venue.address && (
            <p className="flex items-center gap-1.5 text-sm font-jost font-light text-foreground mt-2"><MapPin className="w-3.5 h-3.5 shrink-0" /> {venue.address}</p>
          )}
          {venue.phone && (
            <a
              href={`tel:${venue.phone.replace(/[^\d+]/g, "")}`}
              className="block text-sm font-jost font-light text-foreground mt-1 hover:text-signal"
            >
              {venue.phone}
            </a>
          )}
          <MapsActions location={venue.address || venue.name} />
        </div>
        <div className="border-t border-border pt-4">
          <div className="kj-label text-xs text-muted-foreground mb-1">Entry</div>
          <div className="font-marcellus text-base text-foreground">{venue.feeNote}</div>
        </div>
        {!venue.address && (
          <p className="text-xs font-jost font-light text-muted-foreground leading-relaxed">
            We don't have a full write-up for this one yet — it's listed from our venue price table.
          </p>
        )}
      </div>
    </DetailOverlay>
  );
}

/** Full detail for a curated event — location, description and, if the
 *  admin added one, the ticket link telling the squad where to buy. */
function EventDetail({ event, onClose }: { event: EventItem; onClose: () => void }) {
  const dateLabel = event.eventDate
    ? new Date(event.eventDate).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : "Date to be announced";
  return (
    <DetailOverlay onClose={onClose}>
      <div className="relative h-48" style={{ backgroundColor: event.colorFallback }}>
        {event.imageId && (
          <img
            src={cdnImg(event.imageId, 800, 480)}
            alt={event.name}
            className="absolute inset-0 w-full h-full object-cover"
            onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-3 right-3 w-8 h-8 grid place-items-center bg-black/50 text-white hover:bg-black/70 transition"
        ><X className="w-4 h-4" aria-hidden="true" /></button>
        <div className="absolute bottom-4 left-5 right-5 text-white">
          <span className="text-xs font-jost font-medium px-2 py-1 bg-signal text-ink capitalize mb-2 inline-block">
            {event.category}
          </span>
          <h2 className="font-marcellus text-2xl leading-snug">{event.name}</h2>
        </div>
      </div>

      <div className="p-6 space-y-6">
        {event.description && (
          <p className="font-jost font-light text-sm text-foreground leading-relaxed">{event.description}</p>
        )}

        <div className="grid grid-cols-2 gap-4 border-y border-border py-4">
          <div>
            <div className="kj-label text-xs text-muted-foreground mb-1">Date</div>
            <div className="font-jost text-sm text-foreground">{dateLabel}</div>
          </div>
          <div>
            <div className="kj-label text-xs text-muted-foreground mb-1">Location</div>
            <div className="flex items-center gap-1.5 font-jost text-sm text-foreground"><MapPin className="w-4 h-4 shrink-0" /> {event.location}</div>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <div className="kj-label text-xs text-muted-foreground mb-1">Price</div>
            <div className="font-marcellus text-lg text-foreground">
              {genderPriceText(event) || event.priceNote || (event.priceMax > 0 ? `₦${event.priceMin.toLocaleString()}–₦${event.priceMax.toLocaleString()}` : "Free")}
            </div>
          </div>
          {event.ticketUrl && (
            <a
              href={event.ticketUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 bg-signal text-ink px-6 py-3 text-sm font-jost font-medium hover:opacity-90 transition-opacity"
            >
              Get tickets →
            </a>
          )}
        </div>
        {!event.ticketUrl && (
          <p className="text-xs font-jost font-light text-muted-foreground leading-relaxed">
            No ticket link yet — check back closer to the date, or ask around at the venue.
          </p>
        )}
      </div>
    </DetailOverlay>
  );
}

/** What a card says about a trip you're on. */
const placeLabel = (t: MyTrip) => t.status === "paid" ? "Paid" : t.paidAmount > 0 ? "Paying" : "You're in";

function ExperienceCard({ exp, onSelect, mine }: { exp: Experience; onSelect: () => void; mine?: MyTrip }) {
  return (
    <TileCard
      image={cdnImg(exp.imageId, 600, 800)}
      fallbackColor={exp.colorFallback}
      tag={CAT_LABEL[exp.category]}
      corner={mine ? placeLabel(mine) : exp.maxDays === 1 ? "1 day" : `Up to ${exp.maxDays} days`}
      title={exp.name}
      sub={exp.location}
      price={genderPrices(exp) ? `Men ${formatNGN(genderPrices(exp)!.male)} · Women ${formatNGN(genderPrices(exp)!.female)}` : `${formatNGN(exp.pricePerPersonPerDay)} a day each`}
      onSelect={onSelect}
    />
  );
}

function RangeSlider({
  label,
  value,
  min,
  max,
  onChange,
  format = (v: number) => String(v),
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  return (
    <div>
      <div className="flex items-end justify-between gap-4 mb-3">
        <span className="text-lg font-bold">{label}</span>
        <span className="font-semibold rounded-[0.65rem] text-xl leading-none bg-signal text-ink px-3 py-1.5 ">{format(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="kj-range"
        style={{ ["--pct" as string]: `${max > min ? ((value - min) / (max - min)) * 100 : 0}%` }}
      />
      <div className="flex justify-between mt-1.5 text-[13px] font-bold text-muted-foreground">
        <span>{format(min)}</span>
        <span>{format(max)}</span>
      </div>
    </div>
  );
}

// ── Build-your-own planner ────────────────────────────────────────────────────

type BuiltStop = { id: string; time: string; title: string; cost: number; emoji: string };

/**
 * The squad plans their own day out from the venue database.
 *
 * Deliberately starts empty: they search and add, and the cost follows what
 * they picked. Nothing is generated for them — this is the "you're the planner"
 * half of Explore.
 */
/**
 * The day/stop builder: pick a city, stack stops from the venue library, and
 * the per-person cost falls out of the stops themselves.
 *
 * Shared by the squad flow in Explore and the agency flow in ProTripBuilder.
 * With no overrides it behaves exactly as it always has — saves a custom trip
 * and jumps to the plan page. Pass `onSave` to own the save yourself.
 */
export function BuildYourOwn({
  city,
  onSave,
  saveLabel,
  extraFields,
  requireSignIn = true,
  allowCustomPlaces = false,
  seed = null,
  presetVenueName,
  agencyPrice,
  withMap = false,
}: {
  /** Show the city's venues on the 3D map to pick from. */
  withMap?: boolean;
  city: string;
  /** Take over saving. Receives the built days and headcount. */
  onSave?: (payload: { city: string; squadSize: number; days: { activities: { time: string; title: string; cost_per_person: number }[] }[] }) => Promise<void>;
  /** Label for the save button when there is something to save. */
  saveLabel?: string;
  /** Rendered just above the total, for fields the host page needs. */
  extraFields?: React.ReactNode;
  /** Agency pages are already behind auth, so they skip the sign-in prompt. */
  requireSignIn?: boolean;
  /**
   * Let the planner add a place that isn't in our library. Pro only: agencies
   * are verified before they get here, and they routinely run trips around
   * venues we have never listed — or in cities we have not seeded at all.
   */
  allowCustomPlaces?: boolean;
  /**
   * Prefill the days from a saved template. Pass a NEW object each time you
   * want it applied — the effect keys off identity, so picking the same
   * template twice still reloads it.
   */
  seed?: { days: { activities: { time: string; title: string; cost_per_person: number }[] }[]; squadSize?: number } | null;
  /**
   * A place picked from the Hero search bar (see HeroSearch.tsx) — added to
   * Day 1 as soon as this city's venue library has loaded. Matched by name
   * since that's what the search box carries across the navigate() call.
   */
  presetVenueName?: string;
  /**
   * Agency trips are sold at a price the agency sets. When given, the panel
   * shows that price, and the stop costs become the agency's own running cost
   * beside it instead of being the price.
   */
  agencyPrice?: number;
}) {
  const { user, getIdToken } = useAuth();
  const navigate = useNavigate();
  const presetAddedRef = useRef(false);

  const [venues, setVenues]   = useState<VenueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch]   = useState("");
  const [vibe, setVibe]       = useState<string>("All");
  const [squadSize, setSquad] = useState(6);
  const [dayCount, setDayCount] = useState(1);
  const [stops, setStops]     = useState<Record<number, BuiltStop[]>>({ 0: [] });
  const [saving, setSaving]   = useState(false);
  const [err, setErr]         = useState("");
  const [ideas, setIdeas]     = useState<(VenueItem & { reason: string | null })[]>([]);
  const [thinking, setThinking] = useState(false);
  // On a phone the library becomes a sheet rather than stacking below the days.
  const [libOpen, setLibOpen] = useState(false);
  // A place the planner is typing in themselves.
  const [ownName, setOwnName] = useState("");
  const [ownCost, setOwnCost] = useState("");
  const [ownDay,  setOwnDay]  = useState(0);

  useEffect(() => {
    let live = true;
    setLoading(true);
    // Swapping city swaps the venue library, so library-picked stops no longer
    // belong. A planner who can add their own places is different: their stops
    // are their own work and are not ours to throw away when they fix a typo
    // in the city name.
    if (!allowCustomPlaces) setStops({ 0: [] });
    api.getAttractions(city)
      .then(d => { if (live) setVenues((d.attractions ?? []).map(toVenue)); })
      .catch(() => { if (live) setVenues([]); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [city]);

  /**
   * Load a template into the builder. Stored titles carry their emoji inline
   * (that is how they were saved), so split it back off — otherwise re-saving
   * would stack a second emoji on every stop.
   */
  useEffect(() => {
    if (!seed) return;
    const next: Record<number, BuiltStop[]> = {};
    seed.days.forEach((d, i) => {
      next[i] = (d.activities ?? []).map((a, k) => {
        const m = /^(\p{Extended_Pictographic}\uFE0F?)\s+(.*)$/u.exec(a.title || "");
        return {
          id:    `seed-${i}-${k}-${Date.now()}`,
          time:  a.time === "—:—" ? "" : (a.time || ""),
          title: m ? m[2] : (a.title || ""),
          cost:  Math.max(0, Number(a.cost_per_person) || 0),
          emoji: m ? m[1] : "📍",
        };
      });
    });
    setStops(next);
    setDayCount(Math.max(1, seed.days.length));
    if (seed.squadSize) setSquad(Math.max(1, seed.squadSize));
  }, [seed]);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return venues.filter(v =>
      (vibe === "All" || v.vibe === vibe) &&
      (!q || v.name.toLowerCase().includes(q) || v.vibe.toLowerCase().includes(q))
    );
  }, [venues, search, vibe]);

  const days = Array.from({ length: dayCount }, (_, i) => i);
  const perPerson = days.reduce(
    (sum, d) => sum + (stops[d] ?? []).reduce((s, x) => s + x.cost, 0), 0
  );
  const totalStops = days.reduce((n, d) => n + (stops[d] ?? []).length, 0);

  /**
   * Ask for a few places that fit what's already picked. Additive only — the
   * squad's plan is never replaced, just offered more.
   */
  async function getIdeas() {
    setThinking(true);
    try {
      const added = days.flatMap(d => (stops[d] ?? []).map(s => s.title));
      const res = await api.suggestVenues({ city, added, vibe: vibe === "All" ? null : vibe });
      setIdeas(res.suggestions.map(s => ({ ...toVenue(s), reason: s.reason })));
    } catch {
      setIdeas([]);
    } finally {
      setThinking(false);
    }
  }

  /** `costOverride` is what the spend slider below hands in — the amount the
   *  planner actually dragged to, rather than the fee range's midpoint. */
  function addStop(day: number, v: VenueItem, costOverride?: number) {
    setStops(prev => ({
      ...prev,
      [day]: [...(prev[day] ?? []), { id: `${v.id}-${Date.now()}`, time: "", title: v.name, cost: costOverride ?? v.cost, emoji: v.emoji }],
    }));
  }

  // A place picked from the Hero search — add it to Day 1 once this city's
  // venues have loaded. Guarded by a ref, not state, so it fires exactly
  // once even though `venues` changes reference on every city load.
  useEffect(() => {
    if (!presetVenueName || presetAddedRef.current || venues.length === 0) return;
    const needle = presetVenueName.toLowerCase();
    const match = venues.find(v => v.name.toLowerCase() === needle)
      || venues.find(v => v.name.toLowerCase().includes(needle));
    if (match) {
      addStop(0, match);
      presetAddedRef.current = true;
    }
  }, [venues, presetVenueName]);

  /** Whether a venue's fee is a real range worth a slider — a fixed price or
   *  a free entry both collapse feeMin/feeMax to the same number (or 0), and
   *  a slider with nothing to slide between is just friction. */
  function hasFeeRange(v: VenueItem): boolean {
    return v.feeMax > v.feeMin;
  }

  /** The one row, across both the venue library and the ideas list, that's
   *  mid-way through picking a spend amount before it gets added. Namespaced
   *  by which list it came from — a venue is theoretically listed in both,
   *  and confirming an idea also needs to pop it out of the ideas list. */
  const [pendingAdd, setPendingAdd] = useState<{ key: string; v: VenueItem; day: number; cost: number; source: "ideas" | "matches" } | null>(null);

  function openSpendPicker(key: string, v: VenueItem, source: "ideas" | "matches") {
    setPendingAdd({ key, v, day: 0, cost: v.cost, source });
  }
  function confirmSpendPicker() {
    if (!pendingAdd) return;
    addStop(pendingAdd.day, pendingAdd.v, pendingAdd.cost);
    if (pendingAdd.source === "ideas") {
      setIdeas(prev => prev.filter(x => x.id !== pendingAdd.v.id));
    }
    setPendingAdd(null);
  }

  /** The expanded panel a range-priced venue opens into, in place of the
   *  plain day-select — shown once, wherever `pendingAdd` currently points. */
  function SpendPickerPanel() {
    if (!pendingAdd) return null;
    const { v, day, cost } = pendingAdd;
    // Round the step to something that doesn't feel like it's crawling on a
    // ₦50,000 range or jumping in ₦1 increments on a ₦500 one.
    const step = Math.max(100, Math.round((v.feeMax - v.feeMin) / 20 / 100) * 100);
    return (
      <div className="mt-2 p-3 bg-secondary/50 border border-border space-y-2.5">
        <div className="flex items-center justify-between text-xs font-jost">
          <span className="text-muted-foreground">How much will you spend here?</span>
          <span className="font-medium tabular-nums">{formatNGN(cost)}</span>
        </div>
        <input
          type="range"
          min={v.feeMin}
          max={v.feeMax}
          step={step}
          value={cost}
          onChange={e => setPendingAdd(p => p && { ...p, cost: Number(e.target.value) })}
          className="w-full accent-signal"
          aria-label={`Spend at ${v.name}`}
        />
        <div className="flex items-center justify-between text-xs font-jost text-muted-foreground/70 tabular-nums">
          <span>{formatNGN(v.feeMin)}</span>
          <span>{formatNGN(v.feeMax)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <select
            value={day}
            onChange={e => setPendingAdd(p => p && { ...p, day: Number(e.target.value) })}
            aria-label="Which day"
            className="border border-border bg-background px-1.5 py-1.5 text-xs font-jost shrink-0"
          >
            {days.map(d => <option key={d} value={d}>Day {d + 1}</option>)}
          </select>
          <button
            type="button"
            onClick={confirmSpendPicker}
            className="flex-1 bg-signal text-ink py-1.5 text-xs font-jost font-medium hover:bg-ink hover:text-signal transition-colors"
          >
            Add to Day {day + 1}
          </button>
          <button
            type="button"
            onClick={() => setPendingAdd(null)}
            aria-label="Cancel"
            className="text-muted-foreground hover:text-red-500 text-xs px-1.5 shrink-0"
          ><X className="w-4 h-4" aria-hidden="true" /></button>
        </div>
      </div>
    );
  }

  /**
   * Add a place the planner typed in. It behaves exactly like a library venue
   * once added — same shape, same cost maths — it just never came from us.
   */
  function addOwnPlace() {
    const name = ownName.trim();
    if (!name) return;
    const cost = Math.max(0, Math.round(Number(ownCost) || 0));
    const day = Math.min(ownDay, dayCount - 1);
    addStop(day, {
      id:      `own-${Date.now()}`,
      name,
      emoji:   "📍",
      vibe:    "Custom",
      cost,
      feeNote: cost > 0 ? `₦${cost.toLocaleString()}` : "Free",
      // A typed-in place has one number, not a range — feeMin === feeMax is
      // exactly the signal the picker uses to skip the slider entirely.
      feeMin:  cost,
      feeMax:  cost,
    });
    setOwnName("");
    setOwnCost("");
  }

  function removeStop(day: number, id: string) {
    setStops(prev => ({ ...prev, [day]: (prev[day] ?? []).filter(s => s.id !== id) }));
  }
  function setStopTime(day: number, id: string, time: string) {
    setStops(prev => ({
      ...prev,
      [day]: (prev[day] ?? []).map(s => s.id === id ? { ...s, time } : s),
    }));
  }

  /** The stops as the API wants them — the same shape for both callers. */
  function buildPayload() {
    return {
      city,
      squadSize,
      days: days.map(d => ({
        activities: (stops[d] ?? []).map(s => ({
          time: s.time || "—:—",
          title: s.title,
          cost_per_person: s.cost,
        })),
      })),
    };
  }

  async function handleSave() {
    setSaving(true);
    setErr("");
    try {
      if (onSave) {
        await onSave(buildPayload());
        return;
      }
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in first.");
      const res = await api.saveCustomTrip(buildPayload(), token);
      navigate(`/plan/${res.tripId}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save your trip.");
    } finally {
      setSaving(false);
    }
  }

  // Venues already in the plan, by library id (stop ids start with the venue id).
  const addedIds = new Set(days.flatMap(d => (stops[d] ?? []).map(s => s.id.replace(/-\d+$/, ""))));
  // The places list does the work; the map is there for anyone who wants it.
  const [showMap, setShowMap] = useState(false);

  return (
    <>
    {withMap && (
      <button type="button" onClick={() => setShowMap((v) => !v)} aria-expanded={showMap}
        className="mb-5 inline-flex items-center gap-1.5 rounded-full border border-line-strong px-3.5 py-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
        <MapPin className="w-4 h-4" /> {showMap ? "Hide the map" : "Show places on the map"}
      </button>
    )}
    {withMap && showMap && (
      <Suspense fallback={<div className="h-[56vh] min-h-[360px] md:h-[480px] rounded-2xl bg-ink mb-6" />}>
        <BuildMap city={city} venues={venues} days={dayCount} addedIds={addedIds} onAdd={(d, v) => addStop(d, v)} />
      </Suspense>
    )}
    <div className="grid lg:grid-cols-[1fr,340px] gap-8 items-start">
      {/* ── Left: the days being built ── */}
      <div className="space-y-5 min-w-0">
        <div className="flex items-center gap-3 flex-wrap">
          <label className="kj-label text-muted-foreground">Days</label>
          <div className="flex gap-1.5">
            {[1, 2, 3, 4, 5].map(n => (
              <button
                key={n}
                onClick={() => setDayCount(n)}
                aria-pressed={dayCount === n}
                className={`w-10 h-10 !rounded-full text-sm font-semibold border transition-colors ${
 dayCount === n
 ? "bg-ink text-white border-ink"
 : "border-line-strong text-foreground hover:border-foreground/50"
 }`}
              >
                {n}
              </button>
            ))}
          </div>
          <label className="kj-label text-muted-foreground ml-2">{agencyPrice !== undefined ? "Seats" : "Squad"}</label>
          <div className="flex items-stretch rounded-full border border-line-strong overflow-hidden">
            <button
              type="button"
              onClick={() => setSquad(s => Math.max(1, s - 1))}
              aria-label="Fewer people"
              className="w-10 h-10 !rounded-none grid place-items-center text-foreground text-xl hover:bg-secondary transition-colors"
            >
              −
            </button>
            <input
              type="number" min={1} max={60}
              // Empty string while they're mid-edit, not forced back to "1" —
              // the old version re-clamped on every keystroke, so selecting
              // the number and typing a replacement fought its own state and
              // never actually let you type a new value.
              value={squadSize === 0 ? "" : squadSize}
              onChange={e => {
                const raw = e.target.value;
                if (raw === "") { setSquad(0); return; }
                const n = Number(raw);
                if (!Number.isNaN(n)) setSquad(Math.min(60, Math.max(0, Math.round(n))));
              }}
              onBlur={() => setSquad(s => Math.max(1, s))}
              className="w-12 border-0 bg-transparent px-1 py-1.5 font-display text-lg text-center tabular-nums focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setSquad(s => Math.min(60, s + 1))}
              aria-label="More people"
              className="w-10 h-10 !rounded-none grid place-items-center text-foreground text-xl hover:bg-secondary transition-colors"
            >
              +
            </button>
          </div>
        </div>

        {days.map(d => (
          <div key={d} className="kj-card">
            <div className="px-5 py-4 border-b border-line flex items-center justify-between">
              <span className="font-display text-xl">Day {d + 1}</span>
              <span className="text-sm text-muted-foreground">
                {(stops[d] ?? []).length} stop{(stops[d] ?? []).length === 1 ? "" : "s"}
              </span>
            </div>

            {(stops[d] ?? []).length === 0 ? (
              <p className="px-5 py-8 text-[17px] text-faint text-center">
                Nothing here yet. Add a place from the list.
              </p>
            ) : (
              <ul>
                {(stops[d] ?? []).map(s => (
                  <li key={s.id} className="flex items-center gap-3 px-5 py-3.5 border-b border-line last:border-0">
                    <input
                      type="text" value={s.time}
                      onChange={e => setStopTime(d, s.id, e.target.value)}
                      placeholder="09:00"
                      className="w-16 shrink-0 border border-border bg-background px-2 py-1 text-xs font-jost text-center tabular-nums focus:outline-none focus:ring-1 focus:ring-primary/30 placeholder:text-muted-foreground/50"
                    />
                    <span className="flex-1 min-w-0 text-base font-semibold truncate">{s.title}</span>
                    <span className="text-xs font-jost tabular-nums text-muted-foreground shrink-0">
                      {s.cost > 0 ? formatNGN(s.cost) : "Free"}
                    </span>
                    <button
                      onClick={() => removeStop(d, s.id)}
                      aria-label={`Remove ${s.title}`}
                      className="text-muted-foreground hover:text-red-500 text-xs shrink-0"
                    ><X className="w-4 h-4" aria-hidden="true" /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}

        {/* Total + save */}
        {extraFields && <div className="kj-card p-5 space-y-3 text-sm">{extraFields}</div>}

        <div className="bg-signal text-ink p-6 space-y-4 kj-cut-panel">
          {agencyPrice !== undefined ? (
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="text-xs font-bold ">Price per person</div>
                <div className="font-display text-3xl md:text-[52px] leading-none">{agencyPrice > 0 ? formatNGN(agencyPrice) : "—"}</div>
              </div>
              <div className="text-right">
                <div className="text-xs font-bold ">Your costs</div>
                <div className="font-display text-2xl md:text-[30px] leading-none">{formatNGN(perPerson)}</div>
                {agencyPrice > 0 && perPerson > 0 && (
                  <div className="text-xs font-semibold mt-1">
                    {agencyPrice >= perPerson ? `${formatNGN(agencyPrice - perPerson)} margin` : `${formatNGN(perPerson - agencyPrice)} under cost`}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex items-end justify-between">
              <div>
                <div className="text-xs font-bold ">Per person</div>
                <div className="font-display text-3xl md:text-[52px] leading-none">{formatNGN(perPerson)}</div>
              </div>
              <div className="text-right">
                <div className="text-xs font-bold ">Squad total</div>
                <div className="font-display text-2xl md:text-[30px] leading-none">{formatNGN(perPerson * squadSize)}</div>
              </div>
            </div>
          )}

          {user || !requireSignIn ? (
            <button
              onClick={handleSave}
              disabled={saving || totalStops === 0}
              className="w-full kj-btn-ink text-lg py-4 disabled:opacity-50"
            >
              {saving ? "Saving…" : totalStops === 0 ? "Add a stop to continue" : (saveLabel ?? "Share with the squad →")}
            </button>
          ) : (
            <Link
              to="/login?redirect=/start/explore"
              className="w-full kj-btn-ink text-lg py-4"
            >
              Sign in to share with the squad
            </Link>
          )}

          {err && <p className="text-sm font-semibold text-red-700">{err}</p>}
          <p className="text-[13px] font-medium leading-relaxed">
            {agencyPrice !== undefined
              ? "Your costs come from the stops and are only for you — travellers see the price and what's included."
              : "Entry fees only — food, transport between stops and anything you book yourself aren't included. You can edit all of this before sharing."}
          </p>
        </div>

        {/* Clearance for the fixed add-a-place bar on phones */}
        <div className="lg:hidden h-44 md:h-24" aria-hidden="true" />
      </div>

      {/* Dimmer behind the mobile sheet */}
      {libOpen && (
        <button
          aria-label="Close places"
          onClick={() => setLibOpen(false)}
          className="lg:hidden fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]"
        />
      )}

      {/* ── The venue library ────────────────────────────────────────────────
          Beside the days on a wide screen, a bottom sheet on a phone. Stacking
          it underneath would mean scrolling past the whole plan to add one
          place, which is the thing people do most. */}
      <div
        className={`kj-card p-5 space-y-3 lg:block lg:sticky lg:top-24 lg:max-h-none lg:overflow-visible lg:z-auto ${
 libOpen
 ? "fixed inset-x-0 bottom-0 z-50 max-h-[85vh] overflow-y-auto rounded-t-2xl"
 : "hidden"
 }`}
      >
        <div className="lg:hidden flex items-center justify-between mb-1">
          <span className="font-jost font-medium text-sm">Add a place</span>
          <button
            onClick={() => setLibOpen(false)}
            aria-label="Close"
            className="w-8 h-8 grid place-items-center bg-secondary text-muted-foreground"
          ><X className="w-4 h-4" aria-hidden="true" /></button>
        </div>

        <div className="kj-label text-signal">
          Places in {city}
          {venues.length > 0 && <span> · {venues.length}</span>}
        </div>

        <input
          type="text" value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={`Search ${city}…`}
          className="w-full border border-line-strong bg-ink px-3.5 py-2.5 text-[15px] focus:outline-none focus:border-signal"
        />

        {allowCustomPlaces && (
          <div className="border border-border p-3 space-y-2">
            <div className="kj-eyebrow">
              Add your own place
            </div>
            <input
              type="text"
              value={ownName}
              onChange={e => setOwnName(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addOwnPlace(); } }}
              placeholder="Name of the place or activity"
              maxLength={120}
              className="w-full border border-border bg-background px-3 py-2 text-sm font-jost focus:outline-none focus:ring-2 focus:ring-primary/30 placeholder:text-muted-foreground/60"
            />
            <div className="flex gap-2">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={ownCost}
                onChange={e => setOwnCost(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addOwnPlace(); } }}
                placeholder="₦ per person"
                className="flex-1 min-w-0 border border-border bg-background px-3 py-2 text-sm font-jost focus:outline-none focus:ring-2 focus:ring-primary/30 placeholder:text-muted-foreground/60"
              />
              <select
                value={ownDay}
                onChange={e => setOwnDay(Number(e.target.value))}
                aria-label="Which day"
                className="border border-border bg-background px-2 py-2 text-xs font-jost shrink-0"
              >
                {days.map(d => <option key={d} value={d}>Day {d + 1}</option>)}
              </select>
            </div>
            <button
              type="button"
              onClick={addOwnPlace}
              disabled={!ownName.trim()}
              className="w-full bg-signal text-ink py-2 text-xs font-jost font-medium hover:bg-ink hover:text-signal transition-colors disabled:opacity-40"
            >
              + Add to Day {Math.min(ownDay, dayCount - 1) + 1}
            </button>
            <p className="text-xs font-jost font-light text-muted-foreground leading-relaxed">
              Anywhere you run trips — it doesn't have to be a place we already list.
            </p>
          </div>
        )}

        <div className="flex gap-1.5 flex-wrap">
          {VENUE_VIBES.map(v => (
            <button
              key={v}
              onClick={() => setVibe(v)}
              className={`kj-label text-xs px-2.5 py-1.5 border-2 transition-colors ${
 vibe === v
 ? "border-signal bg-signal text-ink"
 : "border-line-strong text-paper hover:border-signal"
 }`}
            >
              {v}
            </button>
          ))}
        </div>

        {/* Ideas — additive suggestions, never a replacement for their picks */}
        {venues.length > 0 && (
          <div className="border-t border-border pt-3">
            <Premium>
              <button
                onClick={getIdeas}
                disabled={thinking}
                className="w-full kj-btn-outline py-2.5 disabled:opacity-50"
              >
                {thinking ? "Thinking…" : totalStops === 0 ? "What should we do?" : "What else goes with this?"}
              </button>
            </Premium>

            {ideas.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {ideas.map(v => {
                  const rowKey = `ideas-${v.id}`;
                  const isPending = pendingAdd?.key === rowKey;
                  return (
                    <li key={v.id} className="bg-secondary/40 p-2">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-jost font-medium truncate">{v.name}</div>
                          <div className="text-xs font-jost font-light text-muted-foreground truncate">
                            {v.reason || `${v.vibe} · ${v.feeNote}`}
                          </div>
                        </div>
                        {hasFeeRange(v) ? (
                          <button
                            type="button"
                            onClick={() => isPending ? setPendingAdd(null) : openSpendPicker(rowKey, v, "ideas")}
                            aria-expanded={isPending}
                            className={`text-xs font-jost border px-1.5 py-1 shrink-0 transition-colors ${
 isPending ? "border-signal bg-signal/10 text-signal font-medium" : "border-border hover:border-signal"
 }`}
                          >
                            {isPending ? "Close" : "+ Add"}
                          </button>
                        ) : (
                          <select
                            value=""
                            onChange={e => {
                              if (e.target.value !== "") {
                                addStop(Number(e.target.value), v);
                                setIdeas(prev => prev.filter(x => x.id !== v.id));
                              }
                            }}
                            aria-label={`Add ${v.name} to a day`}
                            className="text-xs font-jost border border-border bg-background px-1.5 py-1 shrink-0 cursor-pointer hover:border-signal focus:outline-none focus:ring-1 focus:ring-primary/30"
                          >
                            <option value="">+ Add</option>
                            {days.map(d => <option key={d} value={d}>Day {d + 1}</option>)}
                          </select>
                        )}
                      </div>
                      {isPending && <SpendPickerPanel />}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {loading ? (
          <p className="text-xs font-jost font-light text-muted-foreground py-6 text-center">Loading places…</p>
        ) : matches.length === 0 ? (
          <p className="text-xs font-jost font-light text-muted-foreground py-6 text-center">
            {venues.length === 0
              ? allowCustomPlaces
                ? `We have no places listed for ${city} — add your own above.`
                : `No places listed for ${city} yet.`
              : `Nothing matching that in ${city}.`}
          </p>
        ) : (
          <ul className="max-h-[26rem] overflow-y-auto -mx-1 px-1">
            {matches.map(v => {
              const rowKey = `matches-${v.id}`;
              const isPending = pendingAdd?.key === rowKey;
              return (
                <li key={v.id} className="py-3.5 border-t border-line first:border-t-0">
                  <div className="flex items-center gap-3.5">
                    {imageUrl(v.imageUrl) ? (
                      <img
                        src={imageUrl(v.imageUrl)!}
                        alt=""
                        className="w-12 h-12 object-cover shrink-0"
                        loading="lazy"
                        onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                      />
                    ) : (
                      <span className="w-12 h-12 grid place-items-center rounded-xl text-lg font-display bg-[#1A1A1A] text-signal shrink-0 leading-none">{v.name.trim()[0]}</span>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-[15px] font-bold truncate">{v.name}</div>
                      <div className="text-[13px] text-muted-foreground truncate">
                        <span>{v.vibe}</span> · {v.feeNote}
                      </div>
                      {(v.address || v.phone) && (
                        <div className="flex items-center gap-2 mt-0.5">
                          {v.address && (
                            <a
                              href={mapsSearchUrl(v.address)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={e => e.stopPropagation()}
                              className="text-xs font-jost font-medium text-signal hover:underline shrink-0"
                            >
                              <MapPin className="w-3 h-3 inline -mt-0.5 mr-0.5" /> Maps
                            </a>
                          )}
                          {v.phone && (
                            <a
                              href={`tel:${v.phone.replace(/[^\d+]/g, "")}`}
                              onClick={e => e.stopPropagation()}
                              className="text-xs font-jost font-light text-muted-foreground hover:text-foreground truncate"
                            >
                              {v.phone}
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                    {hasFeeRange(v) ? (
                      <button
                        type="button"
                        onClick={() => isPending ? setPendingAdd(null) : openSpendPicker(rowKey, v, "matches")}
                        aria-expanded={isPending}
                        className={`kj-label text-xs border-2 border-signal px-3 py-2 shrink-0 transition-colors ${
 isPending ? "bg-signal text-ink" : "text-signal hover:bg-signal/10"
 }`}
                      >
                        {isPending ? "Close" : "+ Add"}
                      </button>
                    ) : (
                      <select
                        value=""
                        onChange={e => { if (e.target.value !== "") addStop(Number(e.target.value), v); }}
                        aria-label={`Add ${v.name} to a day`}
                        className="kj-label text-xs border-2 border-signal text-signal bg-transparent px-2 py-2 shrink-0 cursor-pointer hover:bg-signal/10 focus:outline-none"
                      >
                        <option value="">+ Add</option>
                        {days.map(d => <option key={d} value={d}>Day {d + 1}</option>)}
                      </select>
                    )}
                  </div>
                  {isPending && <SpendPickerPanel />}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Phone-only bar — the library is one tap away, not a scroll away */}
      {!libOpen && (
        <div className="lg:hidden fixed inset-x-0 bottom-0 kj-above-nav z-30 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 bg-background/95 backdrop-blur border-t border-border">
          <div className="flex items-center gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold">{agencyPrice !== undefined ? "Price per person" : "Per person"}</div>
              <div className="font-marcellus text-lg text-foreground tabular-nums truncate">{formatNGN(agencyPrice !== undefined ? agencyPrice : perPerson)}</div>
            </div>
            <button
              onClick={() => setLibOpen(true)}
              className="flex-1 bg-signal text-ink py-3 font-semibold rounded-[0.65rem] text-base active:opacity-90 transition"
            >
              ＋ Add a place
            </button>
          </div>
        </div>
      )}
    </div>
    </>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
const ALL_EXPLORE_CITIES = [
  "Lagos", "Abuja", "Port Harcourt", "Ibadan", "Enugu",
  "Calabar", "Benin City", "Kano", "Kaduna", "Jos",
  "Abeokuta", "Ilorin", "Akure", "Owerri", "Warri",
];

export default function Explore() {
  const navigate            = useNavigate();
  const location             = useLocation();
  const presetVenueName      = (location.state as { presetPlaceName?: string } | null)?.presetPlaceName;
  const [searchParams]      = useSearchParams();
  const [step, setStep]     = useState<ExploreStep>("browse");
  const [selected, setSelected] = useState<Experience | null>(null);
  const [days, setDays]     = useState(1);
  const [squadSize, setSquadSize] = useState(6);
  const [city, setCity]     = useState("Lagos");

  // Curated trips for this city, from the API. LAGOS_EXPERIENCES is only an
  // offline fallback so the page still renders if the backend is unreachable.
  const [experiences, setExperiences] = useState<Experience[]>(LAGOS_EXPERIENCES);
  // Trips an agency built and chose to list. They sit in the same catalog as
  // Karije's own, but say who is running them.
  const [agencyTrips, setAgencyTrips] = useState<AgencyListing[]>([]);
  // Trips this account is already on, so their cards say so.
  const [myTrips, setMyTrips] = useState<Record<string, MyTrip>>({});
  // The same, keyed by the Karije experience a trip was made from. Upcoming
  // places only; the latest one wins.
  const myCurated: Record<string, MyTrip> = {};
  for (const t of Object.values(myTrips)) {
    if (t.curatedId && !t.past && !myCurated[t.curatedId]) myCurated[t.curatedId] = t;
  }
  useEffect(() => {
    const token = session.get();
    if (!token) return;
    api.getMyTrips(token)
      .then(({ trips }) => setMyTrips(Object.fromEntries(trips.filter(t => t.status !== "released").map(t => [t.tripId, t]))))
      .catch(() => { /* signed out, or offline */ });
  }, []);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  // Pre-select a category chip when arriving from a landing-page link like
  // /start/explore?category=food — falls back to "all" for anything unknown.
  // "ours" = trips Karije picked and runs. "nightlife"/"events" = curated
  // after-dark content for the city. "own" = build your own day out.
  // Pre-selected via ?tab= (or ?category=nightlife, which has its own tab).
  // Explore opens on the list; ?view=map opens the map.
  const fromLink = (params: URLSearchParams) => {
    const cat = params.get("category");
    const t = params.get("tab");
    const tab: ExploreTab =
      t === "nightlife" || t === "events" || t === "own" || t === "plans" || t === "people" ? t : cat === "nightlife" ? "nightlife" : "ours";
    const vibe = cat !== "nightlife" && TRIP_CATEGORIES.some(c => c.value === cat) ? cat! : "all";
    // The service comes first: Explore opens on the list of trips and places.
    // The map is an extra, opened with ?view=map (or Karije Connect's ?map=connect).
    const view: "map" | "list" = tab !== "own" && (params.get("view") === "map" || params.get("map") === "connect") ? "map" : "list";
    return { tab, vibe, view };
  };
  const [vibe, setVibe] = useState(() => fromLink(searchParams).vibe);
  const [tab, setTab] = useState<ExploreTab>(() => fromLink(searchParams).tab);
  const [view, setView] = useState<"map" | "list">(() => fromLink(searchParams).view);
  const [layer, setLayer] = useState<Layer>(() => tabToLayer(fromLink(searchParams).tab));
  // ?map=connect is Karije Connect's map (plans and who's free); the rest of
  // the people side lives on /connect, so its old list tabs forward there.
  const connectMap = searchParams.get("map") === "connect";
  useEffect(() => {
    if (tab === "plans") navigate("/connect?tab=plans", { replace: true });
    else if (tab === "people") navigate("/connect?tab=free", { replace: true });
  }, [tab, navigate]);
  // Follow a new link while already on this page (e.g. Nav → Events).
  const linkKey = searchParams.toString();
  const firstLink = useRef(true);
  useEffect(() => {
    if (firstLink.current) { firstLink.current = false; return; }
    const next = fromLink(new URLSearchParams(linkKey));
    setTab(next.tab);
    setVibe(next.vibe);
    setView(next.view);
    setLayer(tabToLayer(next.tab));
    setStep("browse");
    setSelected(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkKey]);

  // Real venues for this city, from the same 272-venue table the "Build your
  // own" planner uses — powers the Nightlife section regardless of which tab
  // is active.
  const [cityVenues, setCityVenues] = useState<VenueItem[]>([]);
  const [venuesLoading, setVenuesLoading] = useState(true);

  useEffect(() => {
    let live = true;
    setLoading(true);
    api.getListings(city)
      .then(d => {
        if (!live) return;
        setExperiences(d.experiences ?? []);
        // A link straight to one trip (?trip=<id>, e.g. from the homepage): open it.
        const want = new URLSearchParams(window.location.search).get("trip");
        const hit = want ? (d.experiences ?? []).find((e: Experience) => e.id === want) : null;
        if (hit) handleSelect(hit);
        setAgencyTrips(d.agencyTrips ?? []);
      })
      .catch(() => {/* keep whatever is on screen */})
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [city]);

  useEffect(() => {
    let live = true;
    setVenuesLoading(true);
    api.getAttractions(city)
      .then(d => { if (live) setCityVenues((d.attractions ?? []).map(toVenue)); })
      .catch(() => { if (live) setCityVenues([]); })
      .finally(() => { if (live) setVenuesLoading(false); });
    return () => { live = false; };
  }, [city]);

  const nightlifeFallback = useMemo(
    () => cityVenues.filter(v => v.vibe === "Nightlife").slice(0, 10),
    [cityVenues]
  );

  // Admin-curated nightlife venues and events for this city — added from
  // /admin → Nightlife / Events, the same way trips are.
  const [nightlifeCurated, setNightlifeCurated] = useState<NightlifeVenue[]>([]);
  const [curatedLoading, setCuratedLoading] = useState(true);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);

  // Which card is open in a detail overlay, if any — one of the three, never
  // more than one at once.
  const [openVenue, setOpenVenue] = useState<NightlifeVenue | null>(null);
  const [openFallbackVenue, setOpenFallbackVenue] = useState<VenueItem | null>(null);
  const [openEvent, setOpenEvent] = useState<EventItem | null>(null);

  useEffect(() => {
    let live = true;
    setCuratedLoading(true);
    api.getNightlifeVenues(city)
      .then(d => { if (live) setNightlifeCurated(d.venues ?? []); })
      .catch(() => { if (live) setNightlifeCurated([]); })
      .finally(() => { if (live) setCuratedLoading(false); });
    return () => { live = false; };
  }, [city]);

  useEffect(() => {
    let live = true;
    setEventsLoading(true);
    api.getEvents(city)
      .then(d => { if (live) setEvents(d.events ?? []); })
      .catch(() => { if (live) setEvents([]); })
      .finally(() => { if (live) setEventsLoading(false); });
    return () => { live = false; };
  }, [city]);

  // Reset to browse when the city changes — not on first load, or it would
  // undo the category the visitor arrived with.
  const lastCity = useRef(city);
  useEffect(() => {
    if (lastCity.current === city) return;
    lastCity.current = city;
    setStep("browse");
    setSelected(null);
    setVibe("all");
  }, [city]);

  useEffect(() => {
    const titles: Record<ExploreStep, string> = {
      browse: `Explore ${city} · Karije`,
      detail: selected ? `${selected.name} · Karije` : `Explore ${city} · Karije`,
      share:  "Trip ready · Karije",
    };
    document.title = titles[step];
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step, selected, city]);

  // ── Save to the signed-in user's plans ──────────────────────────────────────
  const { user, getIdToken } = useAuth();
  const [saving, setSaving]   = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState("");

  /**
   * A squad can't join a trip that doesn't exist yet, so the share step makes
   * one first and puts its link in the message. Reuses the saved trip when
   * there is one, so saving and then sharing doesn't create two.
   */
  const [shareTripId, setShareTripId] = useState<string | null>(null);
  const [sharePrep, setSharePrep]     = useState(false);
  const shareId = savedId || shareTripId;
  // A share link holds the group size and days it was made with: change either
  // and the next share makes a fresh one, so it never goes out with old numbers.
  useEffect(() => { setShareTripId(null); }, [days, squadSize, selected?.id]);

  async function openShare() {
    setStep("share");
    if (!selected || shareId) return;
    setSharePrep(true);
    try {
      // Signed in: the trip is theirs from the start, so they're its organiser
      // without having to press "Save" as well.
      const token = user ? await getIdToken() : null;
      const res = await api.createShareTrip(selected.id, { days, squadSize }, token);
      setShareTripId(res.tripId);
      if (res.owned) setSavedId(res.tripId);
    } catch {
      // Leave the link out rather than blocking the share — the summary is
      // still worth sending, and they can retry from the plan page.
    } finally {
      setSharePrep(false);
    }
  }

  /**
   * Sign in without losing the trip.
   *
   * The trip is created first, then sign-in returns to it with ?claim=1 so it
   * gets adopted on arrival. Sending someone to /login and hoping they find
   * their way back is how a half-built plan disappears — and an ownerless trip
   * is exactly what we're trying to stop producing.
   */
  async function signInToSave() {
    let id = shareId;
    if (!id && selected) {
      setSharePrep(true);
      try {
        const res = await api.createShareTrip(selected.id, { days, squadSize });
        id = res.tripId;
        setShareTripId(res.tripId);
      } catch {
        // Couldn't reserve one — still let them sign in rather than dead-end.
      } finally {
        setSharePrep(false);
      }
    }
    const back = id ? `/plan/${id}?claim=1` : "/start/explore";
    navigate(`/login?next=${encodeURIComponent(back)}`);
  }

  async function handleAddToPlan() {
    if (!selected) return;
    setSaving(true);
    setSaveErr("");
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in first.");
      const res = await api.addCuratedToPlan(selected.id, { days, squadSize }, token);
      setSavedId(res.tripId);
    } catch (err) {
      setSaveErr(err instanceof Error ? err.message : "Could not save. Try again.");
    } finally {
      setSaving(false);
    }
  }

  // The search box narrows whatever the vibe chips already chose.
  const q = query.trim().toLowerCase();
  const matches = (...fields: (string | null | undefined)[]) => !q || fields.some(f => f?.toLowerCase().includes(q));
  const shown = (vibe === "all" ? experiences : experiences.filter(e => e.category === vibe))
    .filter(e => matches(e.name, e.tagline, e.location));
  const shownAgencyTrips = agencyTrips.filter(t => matches(t.name, t.tagline, t.location, t.agency));

  // Only offer a vibe chip when something in this city actually carries it.
  const availableVibes = VIBE_FILTERS.filter(
    v => v.value === "all" || experiences.some(e => e.category === v.value)
  );

  function handleSelect(exp: Experience) {
    setSelected(exp);
    setDays(1);
    setSquadSize(Math.max(6, exp.groupMin));
    setStep("detail");
  }

  // ── The map and the community side ──────────────────────────────────────
  const { me: cityMe, loaded: cityMeLoaded, refresh: refreshCityMe } = useCommunityMe();
  const [cityInfo, setCityInfo] = useState<CityInfo[]>([]);
  useEffect(() => { community.areas().then(r => setCityInfo(r.cities)).catch(() => {}); }, []);
  const [setupOpen, setSetupOpen] = useState(false);
  const [composing, setComposing] = useState<"plan" | "status" | null>(null);
  const [myStatus, setMyStatus] = useState<{ text: string; area: string | null } | null>(null);
  const [cityReload, setCityReload] = useState(0);
  const needProfile = (go: () => void) => { if (cityMe?.ready) go(); else setSetupOpen(true); };
  // The + menu's "Post a plan" / "Set my status" land here as ?compose=.
  const composeParam = searchParams.get("compose");
  useEffect(() => {
    // Wait for the profile to load, or setup flashes open for people who already have one.
    if (!cityMeLoaded) return;
    if (cityMe?.ready) setSetupOpen(false);
    if (composeParam === "plan" || composeParam === "status") needProfile(() => setComposing(composeParam));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composeParam, cityMe?.ready, cityMeLoaded]);
  const communitySheets = (
    <>
      <ProfileSetup open={setupOpen} onClose={() => setSetupOpen(false)} onReady={refreshCityMe} me={cityMe} />
      <NewPlanSheet open={composing === "plan"} onClose={() => setComposing(null)} city={city} cities={cityInfo}
        onCreated={(id) => navigate(`/city/plans/${id}`)} />
      <StatusSheet open={composing === "status"} onClose={() => setComposing(null)} city={city} cities={cityInfo} current={myStatus}
        onSaved={() => { setCityReload(n => n + 1); if (view !== "map") setTab("people"); }} />
    </>
  );
  /** A pin on the map: open the same thing its card in the list opens. */
  function openPin(p: CityPin) {
    if (p.kind === "trip") { const exp = experiences.find(e => e.id === p.id); if (exp) handleSelect(exp); return; }
    if (p.kind === "agency") { navigate(`/plan/${p.id}`); return; }
    if (p.kind === "event") { const ev = events.find(e => e.id === p.id); if (ev) setOpenEvent(ev); else navigate(`/events/${p.id}`); return; }
    if (p.kind === "nightlife") { const v = nightlifeCurated.find(x => x.id === p.id); if (v) setOpenVenue(v); return; }
    if (p.kind === "plan") { navigate(`/city/plans/${p.id}`); return; }
    if (p.kind === "people") navigate("/connect?tab=free");
  }

  // A trip with men's and women's prices: the squad total is an estimate at
  // the lower price; each traveller pays their own price when they join.
  const selGender       = selected ? genderPrices(selected) : null;
  const totalCost       = selected ? fromPrice(selected) * days * squadSize : 0;
  const perPersonTotal  = selected ? fromPrice(selected) * days : 0;

  // ── Step: Browse ─────────────────────────────────────────────────────────
  if (step === "browse" && view === "map" && tab !== "own") {
    return (
      <main className="kj-dark min-h-screen bg-ink">
        {/* On a phone the map is the whole screen: the top bar steps aside (the bottom bar stays). */}
        <div className="hidden md:block"><Nav /></div>
        <Suspense fallback={mapLoading}>
          <ExploreMapView
            city={city} cities={ALL_EXPLORE_CITIES} onCity={setCity}
            layer={layer} onLayer={setLayer}
            onOpen={openPin}
            onList={() => (connectMap ? navigate(layer === "people" ? "/connect?tab=free" : "/connect?tab=plans") : (setTab(layerToTab(layer)), setView("list")))}
            onStatus={() => needProfile(() => setComposing("status"))}
            reload={cityReload}
            connect={connectMap}
          />
        </Suspense>
        {communitySheets}
        {openVenue && <NightlifeVenueDetail venue={openVenue} onClose={() => setOpenVenue(null)} />}
        {openEvent && <EventDetail event={openEvent} onClose={() => setOpenEvent(null)} />}
      </main>
    );
  }

  if (step === "browse") {
    return (
      <main className="min-h-screen bg-background">
        <PageHeader />

        <div className="mx-auto max-w-[1280px] px-6 md:px-8 pb-24">
          {/* Section header */}
          <div className="pt-6 md:pt-12 pb-6 md:pb-8">
            <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-5">
              <div className="flex flex-col gap-2 max-w-[640px]">
                <h1 className="font-display text-3xl md:text-5xl leading-none">Explore {city}</h1>
                <p className="text-[15px] md:text-lg leading-relaxed text-muted-foreground">
                  {tab === "ours" &&
                    "From beach getaways to mountain climbs — trips we've picked, priced and will run for your squad."}
                  {tab === "nightlife" &&
                    `Just some fun spots we found in ${city}'s nightlife scene — no strings attached. Tap one, copy the location into your maps app, and go have fun.`}
                  {tab === "events" &&
                    `Concerts, festivals and pop-ups happening in ${city} that your squad can plan a trip around.`}
                  {tab === "own" &&
                    `Plan your own day out in ${city}. Tap places on the map (or search below), we'll tell you what they cost, then share it with your squad to collect everyone's share.`}
                  {tab === "plans" &&
                    `Open plans in ${city} — karaoke, brunch, a +1 for a gig. Ask to join and the host lets you in.`}
                  {tab === "people" &&
                    `Who's free in ${city} right now. Put yourself on the wall for 24 hours, or send someone a message request.`}
                </p>
              </div>
              {/* City picker */}
              <label className="flex items-center gap-2 shrink-0">
                <span className="text-sm text-muted-foreground">City</span>
                <select
                  value={city}
                  onChange={e => setCity(e.target.value)}
                  aria-label="City"
                  className="rounded-full border border-line-strong bg-card pl-4 pr-9 py-2.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-signal appearance-none cursor-pointer"
                  style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath fill='none' stroke='%23625D56' stroke-width='1.5' stroke-linecap='round' d='M4 6l4 4 4-4'/%3E%3C/svg%3E\")", backgroundRepeat: "no-repeat", backgroundPosition: "right 12px center", backgroundSize: "14px" }}
                >
                  {ALL_EXPLORE_CITIES.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>

            {/* Four ways into this city: our trips, nightlife, events, or build your own */}
            <div className="flex flex-wrap items-center gap-1.5 mb-5" role="tablist">
              {([
                { id: "ours",      label: "Trips" },
                { id: "nightlife", label: "Nightlife" },
                { id: "events",    label: "Events" },
                { id: "own",       label: "Build your own" },
              ] as const).map(({ id, label }) => (
                <button
                  key={id}
                  role="tab"
                  onClick={() => setTab(id)}
                  aria-selected={tab === id}
                  className={`whitespace-nowrap rounded-full px-4 py-2 text-[15px] font-semibold transition-colors ${
 tab === id ? "bg-ink text-white" : "bg-secondary text-foreground hover:bg-secondary/70"
 }`}
                >
                  {label}
                </button>
              ))}
              {tab !== "own" && (
                <button type="button" onClick={() => { setLayer(tabToLayer(tab)); setView("map"); }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line-strong px-3.5 py-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground" aria-label="See these on the map">
                  <MapPin className="w-4 h-4" /> Map
                </button>
              )}
            </div>


            {tab === "ours" && (
              <div className="relative mb-4 max-w-[640px]">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                <input
                  type="search"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Search destinations or experiences…"
                  aria-label="Search trips"
                  className="w-full rounded-xl border border-line bg-card pl-12 pr-4 py-3.5 text-[15px] focus:outline-none focus:ring-2 focus:ring-signal"
                />
              </div>
            )}

            {/* Vibe filter — chips only appear for vibes this city actually has */}
            {tab === "ours" && availableVibes.length > 1 && (
              <div className="flex gap-2 overflow-x-auto -mx-6 px-6 md:mx-0 md:px-0 md:flex-wrap pb-1">
                {availableVibes.map(({ value, label }) => (
                  <button
                    key={value}
                    onClick={() => setVibe(value)}
                    aria-pressed={vibe === value}
                    className={`kj-chip ${vibe === value ? "is-active" : ""}`}
                  >
                    {CATEGORY_ICON_PATHS[value] && <BrandIcon d={CATEGORY_ICON_PATHS[value]} className="w-3.5 h-3.5" />}
                    {value === "all" ? "All" : label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {tab === "own" && <BuildYourOwn city={city} presetVenueName={presetVenueName} withMap />}

          {tab === "plans" && (
            <div className="-mx-6 md:mx-0">
              <PlansFeed city={city} area="" reload={cityReload} me={cityMe} needProfile={needProfile}
                onNewPlan={() => needProfile(() => setComposing("plan"))} />
            </div>
          )}
          {tab === "people" && (
            <div className="-mx-6 md:mx-0">
              <PeopleWall city={city} area="" reload={cityReload} meReady={!!cityMe?.ready} me={cityMe} needProfile={needProfile}
                onSetStatus={() => needProfile(() => setComposing("status"))} onMine={setMyStatus} />
            </div>
          )}

          {tab === "nightlife" && (
            <NightlifeSection
              city={city}
              curated={nightlifeCurated}
              fallback={nightlifeFallback}
              loading={venuesLoading || curatedLoading}
              onSelectVenue={setOpenVenue}
              onSelectFallback={setOpenFallbackVenue}
            />
          )}

          {tab === "events" && (
            <EventsSection
              city={city}
              events={events}
              loading={eventsLoading}
              onSelectEvent={setOpenEvent}
            />
          )}

          {tab === "ours" && loading && (
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 md:gap-5">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="border border-border animate-pulse">
                  <div className="h-40 bg-secondary" />
                  <div className="p-4 space-y-2">
                    <div className="h-4 bg-secondary" />
                    <div className="h-3 w-2/3 bg-secondary" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === "ours" && !loading && (shown.length > 0 || shownAgencyTrips.length > 0) && (
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 md:gap-5">
              {shown.map((exp) => (
                <ExperienceCard
                  key={exp.id}
                  exp={exp}
                  mine={myCurated[exp.id]}
                  onSelect={() => handleSelect(exp)}
                />
              ))}
              {/* Vibe filters describe Karije's own categories, so agency trips
                  are only shown on the unfiltered view rather than silently
                  dropped by a filter that does not apply to them. */}
              {vibe === "all" && shownAgencyTrips.map((t) => (
                <AgencyTripCard key={t.id} trip={t} mine={myTrips[t.id]} />
              ))}
            </div>
          )}

          {/* Nothing for this city yet, or nothing under the chosen vibe */}
          {tab === "ours" && !loading && shown.length === 0 && shownAgencyTrips.length === 0 && (
            <div className="rounded-3xl bg-card p-10 text-center">
              <h2 className="font-marcellus text-2xl text-foreground mb-3">
                {experiences.length === 0
                  ? `Curated trips for ${city} coming soon`
                  : `No ${VIBE_FILTERS.find(v => v.value === vibe)?.label.toLowerCase()} trips in ${city}`}
              </h2>
              <p className="font-jost font-light text-sm text-muted-foreground leading-relaxed max-w-md mx-auto mb-6">
                {experiences.length === 0
                  ? `We're picking and pricing the first ${city} trips now. Try another city — or plan a trip between cities instead.`
                  : `Nothing under that vibe here yet. Try another one, or browse everything in ${city}.`}
              </p>
              {experiences.length === 0 ? (
                <Link
                  to="/start/trip"
                  className="inline-flex items-center gap-2 bg-signal text-ink px-6 py-3 font-semibold rounded-[0.65rem] text-base hover:brightness-105 transition-colors"
                >
                  Plan a trip between cities
                  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12h14M13 5l7 7-7 7" />
                  </svg>
                </Link>
              ) : (
                <button
                  onClick={() => setVibe("all")}
                  className="inline-flex items-center gap-2 bg-signal text-ink px-6 py-3 font-semibold rounded-[0.65rem] text-base hover:brightness-105 transition-colors"
                >
                  Show everything in {city}
                </button>
              )}
            </div>
          )}

        </div>

        {communitySheets}
        {openVenue && <NightlifeVenueDetail venue={openVenue} onClose={() => setOpenVenue(null)} />}
        {openFallbackVenue && <FallbackVenueDetail venue={openFallbackVenue} onClose={() => setOpenFallbackVenue(null)} />}
        {openEvent && <EventDetail event={openEvent} onClose={() => setOpenEvent(null)} />}
      </main>
    );
  }

  // ── Step: Detail ─────────────────────────────────────────────────────────
  if (step === "detail" && selected) {
    const daySchedules = getScheduleForDays(selected, days);

    return (
      <main className="min-h-screen bg-background">
        <Nav />

        {/* Hero — the trip's own photo, full width, everything you need to decide */}
        <section className="kj-dark relative bg-ink overflow-hidden" style={{ backgroundColor: selected.colorFallback }}>
          <img
            src={cdnImg(selected.imageId, 1600, 1100)}
            alt={selected.name}
            className="absolute inset-0 w-full h-full object-cover"
            onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
          />
          <div aria-hidden="true" className="absolute inset-0 kj-scrim" />
          <div className="relative mx-auto max-w-5xl px-6 pt-28 md:pt-36 pb-10 md:pb-14 flex flex-col gap-5">
            <button onClick={() => setStep("browse")} className="self-start inline-flex items-center gap-2 text-sm text-white/85 hover:text-signal transition-colors">
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
            <div className="flex flex-col gap-3 mt-10 md:mt-20">
              <span className="self-start kj-label text-xs rounded-full bg-signal text-ink px-2.5 py-1">
                {CAT_LABEL[selected.category]}
              </span>
              <h1 className="text-[clamp(1.9rem,6.5vw,4rem)] leading-[1] text-white max-w-[14ch]">{selected.name}</h1>
              <p className="flex items-center gap-1.5 text-base text-white/85">
                <MapPin className="w-4 h-4 shrink-0 text-signal" /> {selected.location}
              </p>
            </div>
            {myCurated[selected.id] && (
              <Link to={`/plan/${myCurated[selected.id].tripId}`}
                className="self-start inline-flex items-center gap-3 rounded-full bg-white text-ink pl-4 pr-2 py-2 text-sm font-semibold hover:brightness-95 transition">
                <span>{placeLabel(myCurated[selected.id])} — you're on this trip</span>
                <span className="rounded-full bg-signal px-3 py-1">Go to your trip →</span>
              </Link>
            )}
            {selected.highlights.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {selected.highlights.slice(0, 4).map(h => (
                  <span key={h} className="kj-chip !text-white !border-white/30 max-w-full truncate">{h}</span>
                ))}
              </div>
            )}
            <dl className="grid grid-cols-3 gap-4 border-t border-white/20 pt-5 max-w-xl">
              <div className="flex flex-col gap-1.5">
                <dt className="sr-only">Length</dt>
                <CalendarDays className="w-6 h-6 text-signal" />
                <dd className="text-sm text-white/85">{selected.maxDays === 1 ? "1 day" : `1–${selected.maxDays} days`}</dd>
              </div>
              <div className="flex flex-col gap-1.5">
                <dt className="sr-only">Group size</dt>
                <Users className="w-6 h-6 text-signal" />
                <dd className="text-sm text-white/85">{selected.groupMin}–{selected.groupMax} people</dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="sr-only">Price</dt>
                {selGender ? (
                  <>
                    <dd className="font-display text-xl md:text-2xl text-signal leading-tight">Men {formatNGN(selGender.male)}</dd>
                    <dd className="font-display text-xl md:text-2xl text-signal leading-tight">Women {formatNGN(selGender.female)}</dd>
                    <dd className="text-sm text-signal/85">/person · day</dd>
                  </>
                ) : (
                  <>
                    <dd className="font-display text-2xl md:text-3xl text-signal leading-none">{formatNGN(selected.pricePerPersonPerDay)}</dd>
                    <dd className="text-sm text-signal/85">/person · day</dd>
                  </>
                )}
              </div>
            </dl>
            <a href="#configure" className="kj-btn justify-between w-full sm:w-auto sm:self-start sm:min-w-[320px] text-base py-4">
              Plan this {selected.kind === "event" ? "event" : "trip"} <ArrowRight className="w-5 h-5" />
            </a>
          </div>
        </section>

        <div className="mx-auto max-w-5xl px-6 pt-12 md:pt-16 pb-24">
          {/* Two-column layout */}
          <div className="grid lg:grid-cols-[1fr,340px] gap-10">
            {/* ── Left: info & schedule ────── */}
            <div className="space-y-8 min-w-0">
              {/* Description */}
              <p className="font-jost font-light text-base text-foreground leading-relaxed">
                {selected.description}
              </p>

              {/* Why this one */}
              <div>
                <h2 className="text-3xl mb-4">Trip highlights</h2>
                <ul className="space-y-2.5">
                  {selected.highlights.map((h) => (
                    <li key={h} className="flex items-start gap-3">
                      <span className="w-5 h-5 rounded-full bg-signal text-ink grid place-items-center shrink-0 mt-0.5"><Check className="w-3 h-3" strokeWidth={3} /></span>
                      <span className="font-jost font-light text-sm text-foreground">{h}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* What's included */}
              <div>
                <h2 className="text-3xl mb-4">What's included</h2>
                <div className="grid sm:grid-cols-2 gap-y-2.5 gap-x-6">
                  {selected.included.map((item) => (
                    <div key={item} className="flex items-start gap-2.5">
                      <svg
                        className="w-4 h-4 text-foreground mt-0.5 shrink-0"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M20 6L9 17l-5-5" />
                      </svg>
                      <span className="font-jost font-light text-sm text-foreground">{item}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Day-by-day schedule */}
              <div>
                <h2 className="text-3xl mb-4">Day plan{days > 1 ? ` · ${days} days` : ""}</h2>

                {daySchedules.map((sched, dayIdx) => (
                  <div key={dayIdx} className={dayIdx > 0 ? "mt-8" : ""}>
                    {days > 1 && (
                      <div className="font-display text-lg text-foreground mb-4 flex items-center gap-3">
                        <span>Day {dayIdx + 1}</span>
                        <span className="flex-1 h-px bg-border" />
                      </div>
                    )}
                    <div className="space-y-0">
                      {sched.map((slot, i) => (
                        <div
                          key={i}
                          className="flex gap-5 py-3 border-b border-border last:border-0"
                        >
                          <div className="w-14 shrink-0 pt-0.5">
                            <span className="text-xs font-jost font-light text-muted-foreground tabular-nums">
                              {slot.time}
                            </span>
                          </div>
                          <div className="flex-1">
                            <div className="font-jost font-medium text-sm text-foreground">
                              {slot.activity}
                            </div>
                            {slot.details && (
                              <div className="font-jost font-light text-xs text-muted-foreground mt-0.5">
                                {slot.details}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                {selected.notes && (
                  <div className="mt-5 p-4 border-l-2 border-primary bg-primary/5">
                    <p className="font-jost font-light text-xs text-foreground/70 leading-relaxed">
                      {selected.notes}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* ── Right: sticky config panel ────── */}
            <div id="configure" className="lg:sticky lg:top-24 self-start scroll-mt-24">
              <div className="kj-card p-6 space-y-6 shadow-soft">
                <h2 className="text-2xl">Plan your {selected.kind === "event" ? "event" : "trip"}</h2>

                {/* Days slider */}
                <div>
                  <RangeSlider
                    label="Number of days"
                    value={days}
                    min={1}
                    max={selected.maxDays}
                    onChange={setDays}
                    format={(v) => (v === 1 ? "1 day" : `${v} days`)}
                  />
                  {selected.maxDays === 1 && (
                    <p className="text-xs font-jost font-light text-muted-foreground mt-2 leading-relaxed">
                      1-day experience. Book back-to-back for a repeat with the same squad.
                    </p>
                  )}
                </div>

                {/* Squad size slider */}
                <RangeSlider
                  label="Squad size"
                  value={squadSize}
                  min={selected.groupMin}
                  max={Math.min(selected.groupMax, 40)}
                  onChange={setSquadSize}
                  format={(v) => `${v} people`}
                />

                {/* Price breakdown */}
                <div className="border-t border-border pt-4 space-y-2">
                  <div className="text-xs font-jost font-light text-muted-foreground">
                    {selGender
                      ? <>Men {formatNGN(selGender.male * days)} · Women {formatNGN(selGender.female * days)} each{days > 1 ? ` for ${days} days` : ""}. Total below is at the lower price.</>
                      : <>{formatNGN(selected.pricePerPersonPerDay)} × {days}{" "}{days === 1 ? "day" : "days"} × {squadSize} people</>}
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs font-jost font-light text-muted-foreground">
                      Squad total
                    </span>
                    <span className="font-marcellus text-2xl text-foreground">
                      {formatNGN(totalCost)}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs font-jost font-light text-muted-foreground">
                    <span>Per person</span>
                    <span className="font-medium text-foreground">{selGender ? `Men ${formatNGN(selGender.male * days)} · Women ${formatNGN(selGender.female * days)}` : formatNGN(perPersonTotal)}</span>
                  </div>
                </div>

                {/* CTA */}
                <button
                  onClick={openShare}
                  className="kj-btn w-full py-4 text-base"
                >
                  Share with squad →
                </button>

                {/* No squad to wait on: book it now and get a confirmation code */}
                {selected && <BookNow experienceId={selected.id} />}

                <p className="text-sm text-muted-foreground text-center">
                  Want to run your own trips and get paid? <Link to="/pro/login?mode=signup" className="font-bold text-foreground underline underline-offset-4">Become an organiser</Link>
                </p>

                {/* Save it for later — needs an account, since it persists */}
                {savedId ? (
                  <Link
                    to="/my-plans?tab=trips"
                    className="w-full flex items-center justify-center gap-2 rounded-[0.65rem] border border-line-strong text-foreground py-3.5 font-medium text-sm hover:border-signal transition-colors"
                  >
                    <Check className="w-4 h-4" /> Saved — view in My Plans
                  </Link>
                ) : user ? (
                  <button
                    onClick={handleAddToPlan}
                    disabled={saving}
                    className="w-full rounded-[0.65rem] border border-line-strong text-foreground py-3.5 font-medium text-sm hover:border-signal transition-colors disabled:opacity-50"
                  >
                    {saving ? "Saving…" : "+ Add to my plans"}
                  </button>
                ) : (
                  <button
                    onClick={signInToSave}
                    disabled={sharePrep}
                    className="w-full flex items-center justify-center rounded-[0.65rem] border border-line-strong text-foreground py-3.5 font-medium text-sm hover:border-signal transition-colors disabled:opacity-60"
                  >
                    {sharePrep ? `Holding your ${selected.kind === "event" ? "event" : "trip"}…` : `Sign in to save this ${selected.kind === "event" ? "event" : "trip"}`}
                  </button>
                )}

                {saveErr && (
                  <p className="text-xs font-jost font-light text-red-500 text-center">{saveErr}</p>
                )}

                <p className="text-xs font-jost font-light text-muted-foreground text-center leading-relaxed">
                  No payment collected here — you share the plan first, squad confirms, then payment comes next.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    );
  }

  // ── Step: Share ───────────────────────────────────────────────────────────
  if (step === "share" && selected) {
    // The whole point of sharing. Without it the message said "drop your name
    // below" with nothing to tap — no way to join, and no way to pay.
    const planUrl = shareId ? `${window.location.origin}/plan/${shareId}` : null;

    const message = planUrl ? inviteMessage(selected.name, planUrl, selected.kind) : null;
    const waText = encodeURIComponent(message ?? "");
    const clipboardText = message ?? "";

    return (
      <main className="min-h-screen bg-background">
        <PageHeader onBack={() => setStep("detail")} />

        <div className="mx-auto max-w-2xl lg:max-w-5xl px-6 lg:px-8 pb-24">
          {/* Eyebrow */}
          <div className="flex items-center gap-4 mb-6">
            <span aria-hidden="true" className="kj-mark" />
            <span className="kj-eyebrow">
              {selected.kind === "event" ? "Event ready" : "Trip ready"}
            </span>
          </div>

          <h1 className="font-marcellus text-3xl text-foreground mb-2 leading-snug">
            Your {city} {selected.kind === "event" ? "event" : "trip"} is set.
          </h1>
          <p className="font-jost font-light text-base text-muted-foreground mb-10 leading-relaxed">
            Share it with your group. Everyone pays Karije and Karije runs it, so you don't
            have to collect anyone's money.
          </p>

          {/* Summary card */}
          <div className="border border-border p-6 mb-6">
            <div className="flex items-start gap-4">
              {/* Thumbnail */}
              <div
                className="w-20 h-20 overflow-hidden shrink-0"
                style={{ backgroundColor: selected.colorFallback }}
              >
                <img
                  src={cdnImg(selected.imageId, 160, 160)}
                  alt={selected.name}
                  className="w-full h-full object-cover"
                  onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
                />
              </div>

              {/* Details */}
              <div className="flex-1 min-w-0">
                <h2 className="font-marcellus text-xl text-foreground">{selected.name}</h2>
                <p className="text-xs font-jost font-light text-muted-foreground mt-0.5">
                  {selected.location}
                </p>
                <div className="mt-4 grid grid-cols-2 gap-y-3 gap-x-4">
                  {[
                    { label: "Days",       value: String(days) },
                    { label: "People",     value: String(squadSize) },
                    selGender
                      ? { label: "Per person", value: `M ${formatNGN(selGender.male * days)} · W ${formatNGN(selGender.female * days)}` }
                      : { label: "Per person", value: formatNGN(perPersonTotal) },
                    { label: selGender ? "Total from" : "Total", value: formatNGN(totalCost), accent: true },
                  ].map(({ label, value, accent }) => (
                    <div key={label}>
                      <div className="text-xs font-jost font-light text-muted-foreground mb-0.5">
                        {label}
                      </div>
                      <div className={`font-marcellus text-lg ${accent ? "text-foreground" : "text-foreground"}`}>
                        {value}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="space-y-3 mb-10">
            {/* Held back until the trip id lands, so the message can't go out
                without its link — that's the whole reason for sharing. */}
            <a
              href={sharePrep ? undefined : `https://wa.me/?text=${waText}`}
              aria-disabled={sharePrep}
              onClick={(e) => { if (sharePrep) e.preventDefault(); }}
              target="_blank"
              rel="noopener noreferrer"
              className={`w-full flex items-center justify-center gap-3 bg-[#25D366] text-white py-4 font-jost font-medium text-sm transition-opacity ${
 sharePrep ? "opacity-60 cursor-wait" : "hover:opacity-90"
 }`}
            >
              <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" fill="currentColor">
                <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
              </svg>
              {sharePrep ? "Preparing your link…" : "Share on WhatsApp"}
            </a>

            <button
              onClick={() => {
                if (clipboardText) navigator.clipboard?.writeText(clipboardText).catch(() => {});
              }}
              disabled={!clipboardText}
              className="w-full flex items-center justify-center gap-2 border border-border text-foreground py-3.5 font-jost font-light text-sm hover:border-primary hover:text-foreground/60 transition-colors"
            >
              Copy message
            </button>

            {savedId ? (
              <Link
                to="/my-plans?tab=trips"
                className="w-full flex items-center justify-center gap-2 border border-signal text-signal py-3.5 font-jost font-medium text-sm hover:bg-signal/10 transition-colors"
              >
                <Check className="w-4 h-4" /> Saved — view in My Plans
              </Link>
            ) : user ? (
              <button
                onClick={handleAddToPlan}
                disabled={saving}
                className="w-full border border-border text-foreground py-3.5 font-jost font-light text-sm hover:border-signal hover:text-signal transition-colors disabled:opacity-50"
              >
                {saving ? "Saving…" : "+ Save to my plans"}
              </button>
            ) : (
              <button
                onClick={signInToSave}
                disabled={sharePrep}
                className="w-full flex items-center justify-center border border-border text-foreground py-3.5 font-jost font-light text-sm hover:border-signal hover:text-signal transition-colors disabled:opacity-60"
              >
                {sharePrep ? `Holding your ${selected.kind === "event" ? "event" : "trip"}…` : `Sign in to save this ${selected.kind === "event" ? "event" : "trip"}`}
              </button>
            )}

            {saveErr && (
              <p className="text-xs font-jost font-light text-red-500 text-center">{saveErr}</p>
            )}
          </div>

          {/* Three ways to settle up — Karije is the organiser on curated trips */}
          <div className="border-t border-border pt-8 mb-10">
            <div className="flex items-center gap-4 mb-5">
              <span aria-hidden="true" className="kj-mark" />
              <span className="kj-eyebrow">
                How your squad pays
              </span>
            </div>
            <div className="space-y-3">
              {[
                {
                  emoji: "✉️",
                  title: "We chase the payments",
                  body: `Everyone gets their share by email, and we keep following up with whoever has not paid for the ${selected.name} run — so you do not have to.`,
                },
                {
                  emoji: "🔗",
                  title: "Send everyone a link",
                  body: `Each person registers and pays their own ${formatNGN(perPersonTotal)} — you don't have to chase anybody or front the money.`,
                },
                {
                  emoji: "💳",
                  title: "Pay for everything at once",
                  body: `Settle the full ${formatNGN(totalCost)} yourself and sort your squad out however you like.`,
                },
              ].map((opt) => (
                <div key={opt.title} className="border border-border p-4 flex gap-4">
                  <div>
                    <div className="font-jost font-medium text-sm text-foreground mb-1">{opt.title}</div>
                    <p className="font-jost font-light text-[13px] text-muted-foreground leading-relaxed">
                      {opt.body}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-xs font-jost font-light text-muted-foreground mt-4 leading-relaxed">
              Payment links go live once you've confirmed your headcount with us — nothing is charged today.
            </p>
          </div>

          {/* What happens next */}
          <div className="border-t border-border pt-8 mb-10">
            <div className="flex items-center gap-4 mb-5">
              <span aria-hidden="true" className="kj-mark" />
              <span className="kj-eyebrow">
                What happens next
              </span>
            </div>
            <ol className="space-y-4">
              {[
                "Share the plan link with your squad using the button above",
                "Everyone who's in confirms their spot by dropping their name",
                "Pick one of the three payment routes above and we take it from there",
              ].map((item, i) => (
                <li key={i} className="flex gap-4 items-start">
                  <span className="w-2 h-2 mt-3 rounded-full bg-signal shrink-0" aria-hidden="true" />
                  <span className="font-jost font-light text-sm text-muted-foreground leading-relaxed mt-2">
                    {item}
                  </span>
                </li>
              ))}
            </ol>
          </div>

          {/* Navigation */}
          <div className="flex flex-col sm:flex-row gap-4 text-sm font-jost font-light text-muted-foreground">
            <button
              onClick={() => { setStep("browse"); setSelected(null); }}
              className="hover:text-foreground transition-colors"
            >
              ← Browse more experiences
            </button>
            <Link to="/start" className="hover:text-foreground transition-colors">
              Plan a different trip type
            </Link>
          </div>
        </div>
      </main>
    );
  }
  return null;
}

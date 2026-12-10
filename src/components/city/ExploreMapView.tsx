import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, ChevronDown, List, Plus } from "lucide-react";
import { CityMap } from "@/components/city/CityMap";
import { Avatar } from "@/components/city/bits";
import { ProfileSetup, useCommunityMe } from "@/components/city/forms";
import { NotificationsSheet } from "@/components/city/sections";
import { art, community, pic, when, type MapPin, type WallStatus } from "@/lib/community";

export type Layer = "all" | "trips" | "events" | "nightlife" | "plans" | "people";

/** Explore's map is about trips and what's on; Karije Connect's is about people. */
export const LAYERS: { id: Layer; label: string }[] = [
  { id: "all", label: "Everything" },
  { id: "trips", label: "Trips" },
  { id: "events", label: "Events" },
  { id: "nightlife", label: "Nightlife" },
];
export const CONNECT_LAYERS: { id: Layer; label: string }[] = [
  { id: "all", label: "Everyone" },
  { id: "plans", label: "Plans" },
  { id: "people", label: "People" },
];

const KINDS: Record<Layer, MapPin["kind"][]> = {
  all: ["trip", "agency", "event", "nightlife"],
  trips: ["trip", "agency"],
  events: ["event"],
  nightlife: ["nightlife"],
  plans: ["plan"],
  people: ["people"],
};

// People first: plans and who's free lead the cards, then what's on, then trips.
const ORDER: Record<MapPin["kind"], number> = { plan: 0, people: 1, event: 2, nightlife: 3, trip: 4, agency: 5, place: 6 };
const social = (p: MapPin) => p.kind === "plan" || p.kind === "people";

/**
 * Explore's map, made social: who's free across the top, faces on the map
 * for open plans, and a row of cards at the bottom that moves with the map.
 * Swipe the cards and the map follows; tap a pin and its card comes up.
 */
export default function ExploreMapView({ city, cities, onCity, layer, onLayer, onOpen, onList, onStatus, reload = 0, connect = false }: {
  city: string; cities: string[]; onCity: (c: string) => void;
  layer: Layer; onLayer: (l: Layer) => void;
  onOpen: (p: MapPin) => void; onList: () => void;
  /** Put yourself on the wall. */
  onStatus: () => void;
  /** Bump to refetch (after posting a plan or a status). */
  reload?: number;
  /** Kept for callers that still pass it; building your own lives in the + menu now. */
  onBuild?: () => void;
  /** Karije Connect's map: open plans and who's free, with faces along the top. */
  connect?: boolean;
}) {
  const layers = connect ? CONNECT_LAYERS : LAYERS;
  const kindsOf = (l: Layer) => (connect && l === "all" ? (["plan", "people"] as MapPin["kind"][]) : KINDS[l]);
  const [pins, setPins] = useState<MapPin[]>([]);
  const [wall, setWall] = useState<WallStatus[]>([]);
  const [center, setCenter] = useState<[number, number]>([6.5244, 3.3792]);
  const [selId, setSelId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [setup, setSetup] = useState(false);
  const [bell, setBell] = useState(false);
  const { me, unread, refresh } = useCommunityMe();
  const rail = useRef<HTMLDivElement>(null);
  const fromPin = useRef(false);

  useEffect(() => {
    let live = true;
    setLoaded(false); setSelId(null);
    community.map(city).then((r) => { if (live) { setPins(r.pins); setCenter(r.center); } })
      .catch(() => { if (live) setPins([]); }).finally(() => { if (live) setLoaded(true); });
    community.wall(city).then((r) => { if (live) setWall(r.statuses); }).catch(() => { if (live) setWall([]); });
    return () => { live = false; };
  }, [city, reload]);

  const shown = useMemo(
    () => pins.filter((p) => kindsOf(layer).includes(p.kind)).sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || (a.at ?? 0) - (b.at ?? 0)),
    [pins, layer]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const counts = useMemo(() => Object.fromEntries(layers.map((l) => [l.id, pins.filter((p) => kindsOf(l.id).includes(p.kind)).length])), [pins, connect]);
  const mine = wall.find((s) => s.mine) || null;
  const others = wall.filter((s) => !s.mine);

  // A new filter starts the cards from the first one.
  useEffect(() => { setSelId(null); rail.current?.scrollTo({ left: 0 }); }, [layer]);

  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        if (fromPin.current) { fromPin.current = false; return; }
        // The first card in view (cards snap to the left edge) is the one on the map.
        const start = el.scrollLeft + 16;
        let best: string | null = null, gap = Infinity;
        el.querySelectorAll<HTMLElement>("[data-pin]").forEach((c) => {
          const d = Math.abs(c.offsetLeft - start);
          if (d < gap) { gap = d; best = c.dataset.pin || null; }
        });
        if (best) setSelId(best);
      }, 120);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => { el.removeEventListener("scroll", onScroll); clearTimeout(t); };
  }, [shown.length]);

  function pickPin(p: MapPin) {
    setSelId(p.id);
    const card = rail.current?.querySelector<HTMLElement>(`[data-pin="${CSS.escape(p.id)}"]`);
    if (card && rail.current) {
      fromPin.current = true;
      rail.current.scrollTo({ left: card.offsetLeft - 16, behavior: "smooth" });
    }
  }

  return (
    <div className="kj-dark kj-explore-map fixed inset-x-0 bottom-0 top-0 md:top-[70px] bg-ink text-foreground z-10">
      <CityMap center={center} pins={shown} onSelect={pickPin} selectedId={selId} beaconFor={social}
        topOffset={164} bottomOffset={230} pitch={48} />

      {/* Top: the city, your alerts and face, then who's free right now. */}
      <div className="absolute inset-x-0 top-0 z-10 pt-[max(0.75rem,env(safe-area-inset-top))] pb-6 bg-gradient-to-b from-ink via-ink/80 to-transparent pointer-events-none">
        <div className="px-4 flex items-center gap-2 pointer-events-auto">
          <label className="relative flex items-center gap-1 pr-1">
            <span className="font-display text-[28px] leading-none">{connect ? `Connect · ${city}` : city}</span>
            <ChevronDown className="w-5 h-5 opacity-80" />
            <select value={city} onChange={(e) => onCity(e.target.value)} aria-label="City" className="absolute inset-0 opacity-0 cursor-pointer">
              {cities.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <div className="ml-auto flex items-center gap-2">
            {me && (
              <button type="button" onClick={() => setBell(true)} aria-label="Notifications" className="relative w-10 h-10 rounded-full bg-white/10 grid place-items-center active:scale-95 transition-transform">
                <Bell className="w-5 h-5" />
                {unread > 0 && <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-signal" />}
              </button>
            )}
            <button type="button" onClick={() => setSetup(true)} aria-label="Your profile" className="rounded-full active:scale-95 transition-transform">
              {me?.ready ? <Avatar person={me} size={40} /> : <span className="inline-flex rounded-full bg-signal text-ink px-4 py-2 text-sm font-semibold">Join</span>}
            </button>
          </div>
        </div>

        {connect && <div className="mt-3 flex gap-3 overflow-x-auto no-scrollbar px-4 pointer-events-auto" aria-label={`Free now in ${city}`}>
          <button type="button" onClick={onStatus} className="shrink-0 w-16 flex flex-col items-center gap-1 active:scale-95 transition-transform">
            <span className="relative">
              <span className={`block rounded-full p-[3px] ${mine ? "bg-signal" : "bg-white/20"}`}>
                <span className="block rounded-full p-[2px] bg-ink"><Avatar person={me} size={52} /></span>
              </span>
              {!mine && <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-signal text-ink grid place-items-center ring-2 ring-ink"><Plus className="w-4 h-4" strokeWidth={3} /></span>}
            </span>
            <span className="text-xs w-full truncate text-center">{mine ? mine.text : "You"}</span>
          </button>
          {others.map((s) => (
            <Link key={s.person.id} to={s.person.handle ? `/u/${s.person.handle}` : "#"} className="shrink-0 w-16 flex flex-col items-center gap-1 active:scale-95 transition-transform"
              aria-label={`${s.person.name}: ${s.text}${s.area ? `, ${s.area}` : ""}`}>
              <span className="block rounded-full p-[3px] bg-signal">
                <span className="block rounded-full p-[2px] bg-ink"><Avatar person={s.person} size={52} /></span>
              </span>
              <span className="text-xs w-full truncate text-center">{s.person.name.split(" ")[0]}</span>
            </Link>
          ))}
          {others.length === 0 && (
            <p className="self-center text-sm text-white/80 max-w-[14rem]">Nobody's on the wall yet. Be the first to say you're free.</p>
          )}
        </div>}
      </div>

      {/* Bottom: filters, then the cards for what's on the map. */}
      <div className="absolute inset-x-0 z-10 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] md:bottom-4 pointer-events-none">
        <div className="flex gap-2 overflow-x-auto no-scrollbar px-4 pb-2 pointer-events-auto">
          {layers.map((l) => (
            <button key={l.id} type="button" onClick={() => onLayer(l.id)} aria-pressed={layer === l.id}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold shadow-lg active:scale-95 transition ${layer === l.id ? "bg-white text-ink" : "bg-ink text-white"}`}>
              {l.label}{counts[l.id] ? <span className={layer === l.id ? "text-ink/60" : "text-white/60"}> {counts[l.id]}</span> : null}
            </button>
          ))}
          <button type="button" onClick={onList} className="shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold bg-ink text-white shadow-lg active:scale-95 transition">
            <List className="w-4 h-4" /> List
          </button>
        </div>

        {shown.length > 0 && (
          <div ref={rail} className="flex overflow-x-auto no-scrollbar snap-x snap-mandatory px-4 scroll-px-4 gap-2 pointer-events-auto" aria-label="On the map">
            {shown.map((p) => <PinCard key={p.id} pin={p} on={p.id === selId} onOpen={() => onOpen(p)} />)}
            <span className="shrink-0 w-1" aria-hidden="true" />
          </div>
        )}
        {loaded && shown.length === 0 && (
          <div className="mx-4 rounded-2xl bg-ink p-4 text-sm pointer-events-auto shadow-lg">
            Nothing here in {city} yet{layer !== "all" ? ` under ${layers.find((l) => l.id === layer)?.label}` : ""}.
          </div>
        )}
      </div>

      <ProfileSetup open={setup} onClose={() => setSetup(false)} onReady={refresh} me={me} />
      <NotificationsSheet open={bell} onClose={() => { setBell(false); refresh(); }} />
    </div>
  );
}

/** One thing on the map, as a small card in the bottom row (about two fit on a phone). */
function PinCard({ pin: p, on, onOpen }: { pin: MapPin; on: boolean; onOpen: () => void }) {
  const photo = p.kind === "plan" ? pic(p.cover) : p.kind === "people" ? null : art(p.image, 160, 160);
  const line = p.kind === "plan"
    ? [p.at ? when(p.at) : null].filter(Boolean).join("")
    : p.kind === "people" ? "On the wall now" : p.sub;
  return (
    <button type="button" data-pin={p.id} onClick={onOpen}
      className={`snap-start shrink-0 w-[46vw] max-w-[220px] h-[64px] rounded-2xl bg-ink text-left flex items-center gap-2.5 p-2 shadow-xl transition active:scale-[.97] ${on ? "ring-2 ring-signal" : ""}`}>
      <span className="relative shrink-0 w-12 h-12">
        {p.kind === "people" ? (
          <span className="absolute inset-0 grid place-items-center">
            <span className="flex -space-x-4">
              {(p.photos?.length ? p.photos : [null]).slice(0, 2).map((u, i) => (
                <span key={i} className="rounded-full ring-2 ring-ink"><Avatar person={{ name: p.area || "?", photo: u }} size={34} /></span>
              ))}
            </span>
          </span>
        ) : p.kind === "plan" && !photo ? (
          <span className="block rounded-full p-[2px] bg-signal"><span className="block rounded-full p-[2px] bg-ink"><Avatar person={{ name: p.host || p.title, photo: p.image || null }} size={40} /></span></span>
        ) : (
          <>
            <span className="absolute inset-0 rounded-xl bg-white/10 grid place-items-center font-semibold">{(p.title.trim()[0] || "").toUpperCase()}</span>
            {photo && <img src={photo} alt="" loading="lazy" className="absolute inset-0 w-full h-full rounded-xl object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
          </>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold leading-tight truncate">{p.title}</span>
        <span className="block text-xs text-white/70 truncate mt-0.5">
          {p.kind === "plan" ? `${p.host ? p.host.split(" ")[0] : "Open plan"} · ${line}` : line}
        </span>
        {p.kind === "plan" && <span className="block text-xs font-semibold text-signal truncate">{p.going ? `${p.going} going · ` : ""}{p.sub}</span>}
      </span>
    </button>
  );
}

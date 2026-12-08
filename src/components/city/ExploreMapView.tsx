import { useEffect, useMemo, useState } from "react";
import { Bell, ChevronDown, List, Wand2 } from "lucide-react";
import { CityMap } from "@/components/city/CityMap";
import { Avatar } from "@/components/city/bits";
import { ProfileSetup, useCommunityMe } from "@/components/city/forms";
import { NotificationsSheet } from "@/components/city/sections";
import { art, community, when, type MapPin } from "@/lib/community";

export type Layer = "all" | "trips" | "events" | "nightlife" | "plans" | "people";

export const LAYERS: { id: Layer; label: string }[] = [
  { id: "all", label: "All" },
  { id: "trips", label: "Trips" },
  { id: "events", label: "Events" },
  { id: "nightlife", label: "Nightlife" },
  { id: "plans", label: "Plans" },
  { id: "people", label: "People" },
];

const KINDS: Record<Layer, MapPin["kind"][]> = {
  all: ["trip", "agency", "event", "nightlife", "plan", "people"],
  trips: ["trip", "agency"],
  events: ["event"],
  nightlife: ["nightlife"],
  plans: ["plan"],
  people: ["people"],
};

const KIND_LABEL: Record<MapPin["kind"], string> = {
  trip: "Karije trip", agency: "Agency trip", event: "Event", nightlife: "Nightlife", plan: "Open plan", people: "On the wall", place: "Place",
};

/**
 * Explore's map: the whole city in 3D — Karije's trips, agency trips, events,
 * nightlife, open plans and who's free — filtered by the same chips as the
 * list. Full screen on a phone (the page's top bar steps aside).
 */
export default function ExploreMapView({ city, cities, onCity, layer, onLayer, onOpen, onList, onBuild }: {
  city: string; cities: string[]; onCity: (c: string) => void;
  layer: Layer; onLayer: (l: Layer) => void;
  onOpen: (p: MapPin) => void; onList: () => void; onBuild: () => void;
}) {
  const [pins, setPins] = useState<MapPin[]>([]);
  const [center, setCenter] = useState<[number, number]>([6.5244, 3.3792]);
  const [sel, setSel] = useState<MapPin | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [setup, setSetup] = useState(false);
  const [bell, setBell] = useState(false);
  const { me, unread, refresh } = useCommunityMe();

  useEffect(() => {
    let live = true;
    setLoaded(false); setSel(null);
    community.map(city).then((r) => { if (live) { setPins(r.pins); setCenter(r.center); } })
      .catch(() => { if (live) setPins([]); }).finally(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, [city]);

  const shown = useMemo(() => pins.filter((p) => KINDS[layer].includes(p.kind)), [pins, layer]);

  return (
    <div className="kj-dark fixed inset-x-0 bottom-0 top-0 md:top-[70px] bg-ink text-foreground z-10">
      <CityMap center={center} pins={shown} onSelect={setSel} topOffset={132} />

      {/* Floating controls */}
      <div className="absolute inset-x-0 top-0 z-10 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] space-y-2 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          <label className="relative flex items-center rounded-full bg-card/95 ring-1 ring-white/10 pl-4 pr-3 py-2 shadow-lg">
            <span className="font-display text-xl mr-1 whitespace-nowrap">{city.toLowerCase()}</span>
            <ChevronDown className="w-4 h-4 opacity-70" />
            <select value={city} onChange={(e) => onCity(e.target.value)} aria-label="City" className="absolute inset-0 opacity-0 cursor-pointer">
              {cities.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <button type="button" onClick={onList} className="inline-flex items-center gap-1.5 rounded-full bg-card/95 ring-1 ring-white/10 px-4 py-2.5 text-sm font-semibold shadow-lg">
            <List className="w-4 h-4" /> List
          </button>
          <div className="ml-auto flex items-center gap-2">
            {me && (
              <button type="button" onClick={() => setBell(true)} aria-label="Notifications" className="relative w-11 h-11 rounded-full bg-card/95 ring-1 ring-white/10 grid place-items-center shadow-lg">
                <Bell className="w-5 h-5" />
                {unread > 0 && <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-signal" />}
              </button>
            )}
            <button type="button" onClick={() => setSetup(true)} aria-label="Your profile" className="rounded-full shadow-lg">
              {me?.ready ? <Avatar person={me} size={44} ring /> : <span className="inline-flex rounded-full bg-signal text-ink px-4 py-2.5 text-sm font-semibold">Join</span>}
            </button>
          </div>
        </div>
        <div className="flex gap-2 overflow-x-auto no-scrollbar pointer-events-auto -mx-3 px-3 pb-1">
          <button type="button" onClick={onBuild} className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-signal text-ink px-4 py-2 text-sm font-semibold shadow-lg">
            <Wand2 className="w-4 h-4" /> Build your own
          </button>
          {LAYERS.map((l) => (
            <button key={l.id} type="button" onClick={() => onLayer(l.id)} aria-pressed={layer === l.id}
              className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold shadow-lg ring-1 ${layer === l.id ? "bg-white text-ink ring-white" : "bg-card/95 text-white ring-white/10"}`}>
              {l.label}
            </button>
          ))}
        </div>
      </div>

      {/* The pin you tapped */}
      {sel && (
        <div className="absolute inset-x-3 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] md:bottom-6 z-10 mx-auto max-w-md rounded-2xl bg-card/95 ring-1 ring-white/10 backdrop-blur p-3 flex items-center gap-3 shadow-xl">
          {sel.kind !== "people" && sel.kind !== "plan" && art(sel.image, 120, 120) && (
            <img src={art(sel.image, 120, 120)!} alt="" className="w-14 h-14 rounded-xl object-cover bg-signal" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[11px] uppercase tracking-wider text-signal font-semibold">{KIND_LABEL[sel.kind]}</div>
            <div className="font-semibold truncate">{sel.title}</div>
            <div className="text-sm text-muted-foreground truncate">{sel.kind === "plan" && sel.at ? `${when(sel.at)} · ${sel.sub}` : sel.sub}</div>
          </div>
          <button type="button" className="kj-btn !py-2 !px-4 text-sm" onClick={() => onOpen(sel)}>{sel.kind === "people" ? "See who" : "Open"}</button>
          <button type="button" onClick={() => setSel(null)} aria-label="Close" className="text-muted-foreground px-1">✕</button>
        </div>
      )}
      {loaded && shown.length === 0 && !sel && (
        <div className="absolute inset-x-4 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] md:bottom-6 z-10 mx-auto max-w-sm rounded-2xl bg-card/95 p-4 text-sm text-center">
          Nothing here in {city} yet{layer !== "all" ? ` under ${LAYERS.find((l) => l.id === layer)?.label}` : ""}.
        </div>
      )}

      <ProfileSetup open={setup} onClose={() => setSetup(false)} onReady={refresh} me={me} />
      <NotificationsSheet open={bell} onClose={() => { setBell(false); refresh(); }} />
    </div>
  );
}

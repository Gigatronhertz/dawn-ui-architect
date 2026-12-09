import { useEffect, useMemo, useState } from "react";
import { Check, X } from "lucide-react";
import { CityMap } from "@/components/city/CityMap";
import { community, pic, type MapPin } from "@/lib/community";
import type { VenueItem } from "@/lib/attractions";

/**
 * Build your own, on the map: every venue in the city's library is a pin.
 * Tap one to see what it costs and add it to a day; added places turn yellow.
 * Everything else (days, squad, costs, saving) is the same builder as before.
 */
export function BuildMap({ city, venues, days, addedIds, onAdd }: {
  city: string;
  venues: VenueItem[];
  days: number;
  /** Venue ids already in the plan. */
  addedIds: Set<string>;
  onAdd: (day: number, v: VenueItem) => void;
}) {
  const [pins, setPins] = useState<MapPin[]>([]);
  const [center, setCenter] = useState<[number, number]>([6.5244, 3.3792]);
  const [pick, setPick] = useState<VenueItem | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setPick(null);
    community.map(city, true)
      .then((r) => { if (live) { setPins(r.pins.filter((p) => p.kind === "place")); setCenter(r.center); } })
      .catch(() => { if (live) setPins([]); });
    return () => { live = false; };
  }, [city]);

  const byId = useMemo(() => new Map(venues.map((v) => [v.id, v])), [venues]);
  const shown = useMemo(() => pins.filter((p) => byId.has(p.id)), [pins, byId]);

  function add(day: number) {
    if (!pick) return;
    onAdd(day, pick);
    setJustAdded(`${pick.name} → Day ${day + 1}`);
    setPick(null);
    setTimeout(() => setJustAdded(null), 1800);
  }

  return (
    <section className="kj-dark relative h-[56vh] min-h-[360px] md:h-[480px] rounded-2xl overflow-hidden bg-ink mb-6">
      <CityMap center={center} pins={shown} added={addedIds} topOffset={14} onSelect={(p) => setPick(byId.get(p.id) || null)} />
      <div className="absolute left-3 top-3 z-10 rounded-full bg-ink/90 text-white text-xs font-semibold px-3 py-2 ring-1 ring-white/10">
        Tap a place to add it · {addedIds.size} added
      </div>
      {shown.length === 0 && (
        <div className="absolute inset-x-4 bottom-4 z-10 rounded-2xl bg-card p-4 text-sm text-center">Loading places in {city}…</div>
      )}
      {justAdded && (
        <div className="absolute inset-x-4 bottom-4 z-10 mx-auto max-w-sm rounded-2xl bg-signal text-ink p-3 text-sm font-semibold flex items-center gap-2">
          <Check className="w-4 h-4" /> {justAdded}
        </div>
      )}
      {pick && (
        <div className="absolute inset-x-3 bottom-3 z-10 mx-auto max-w-md rounded-2xl bg-card text-foreground ring-1 ring-white/10 p-4 space-y-3">
          <div className="flex items-start gap-3">
            {pick.imageUrl ? <img src={pic(pick.imageUrl) || ""} alt="" className="w-14 h-14 rounded-xl object-cover" /> : <span className="w-14 h-14 rounded-xl bg-secondary grid place-items-center font-display text-2xl">{pick.name.trim()[0]}</span>}
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{pick.name}</div>
              <div className="text-sm text-muted-foreground">{pick.feeNote}{pick.vibe ? ` · ${pick.vibe}` : ""}</div>
              {pick.address && <div className="text-xs text-muted-foreground truncate">{pick.address}</div>}
              {addedIds.has(pick.id) && <div className="text-xs text-signal font-semibold mt-0.5">Already in your plan — add it to another day?</div>}
            </div>
            <button type="button" onClick={() => setPick(null)} aria-label="Close" className="w-8 h-8 grid place-items-center rounded-full bg-secondary"><X className="w-4 h-4" /></button>
          </div>
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: days }, (_, d) => (
              <button key={d} type="button" onClick={() => add(d)} className="kj-btn !py-2 !px-4 text-sm">Add to Day {d + 1}</button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

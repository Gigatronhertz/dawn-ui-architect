import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CityMap } from "@/components/city/CityMap";
import { community, type MapPin } from "@/lib/community";

export type StageLayer = "all" | "trips" | "plans" | "people" | "events";

const KINDS: Record<StageLayer, MapPin["kind"][]> = {
  all: ["trip", "agency", "event", "nightlife", "plan", "people"],
  trips: ["trip", "agency"],
  plans: ["plan"],
  people: ["people"],
  events: ["event", "nightlife"],
};

/**
 * The homepage's half that never moves: the live 3D map of the city. It shows
 * whichever pins belong to the chapter being read, and a pin opens the real
 * thing (the trip, the plan, the event).
 */
export default function HomeStage({ city, layer, label }: { city: string; layer: StageLayer; label: string }) {
  const navigate = useNavigate();
  const [pins, setPins] = useState<MapPin[]>([]);
  const [center, setCenter] = useState<[number, number]>([6.5244, 3.3792]);
  useEffect(() => {
    let live = true;
    community.map(city).then((r) => { if (live) { setPins(r.pins); setCenter(r.center); } }).catch(() => {});
    return () => { live = false; };
  }, [city]);
  const shown = useMemo(() => {
    const s = pins.filter((p) => KINDS[layer].includes(p.kind));
    return s.length ? s : pins;
  }, [pins, layer]);
  function open(p: MapPin) {
    if (p.kind === "plan") navigate(`/city/plans/${p.id}`);
    else if (p.kind === "event") navigate(`/events/${p.id}`);
    else if (p.kind === "agency") navigate(`/plan/${p.id}`);
    else if (p.kind === "trip") navigate(`/start/explore?view=list&trip=${encodeURIComponent(p.id)}`);
    else if (p.kind === "people") navigate("/start/explore?view=list&tab=people");
    else navigate("/start/explore?tab=nightlife");
  }
  return (
    <div className="absolute inset-0">
      <CityMap center={center} pins={shown} onSelect={open} topOffset={60} bottomOffset={40} pitch={50} />
      <p className="absolute left-4 top-4 z-10 rounded-full bg-ink text-white text-[15px] font-medium px-4 py-2" aria-live="polite">
        {label}
      </p>
    </div>
  );
}

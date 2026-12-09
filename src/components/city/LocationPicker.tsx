import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { Map as MlMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { LocateFixed, MapPin, Search } from "lucide-react";
import { community, type GeoPlace } from "@/lib/community";

maplibregl.setWorkerUrl(workerUrl);

const STYLE = "https://tiles.openfreemap.org/styles/dark";

export type PickedPlace = { lat: number; lng: number; label: string; address: string; area: string | null; exact: boolean };

/**
 * Where a plan is: type a place, or move the map so the pin sits on the spot.
 * The pin stays in the middle and the map moves under it, so it is easy to
 * set with a thumb. Each time the map comes to rest we ask the server what's
 * there (Google when the key works, the nearest neighbourhood otherwise).
 */
export function LocationPicker({ city, center, value, onChange }: {
  city: string; center: [number, number]; value: PickedPlace | null; onChange: (p: PickedPlace, from: "search" | "map") => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const skipNext = useRef(false);
  const latestCity = useRef(city);
  latestCity.current = city;
  const change = useRef(onChange);
  change.current = onChange;
  const [text, setText] = useState("");
  const [results, setResults] = useState<GeoPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [looking, setLooking] = useState(false);

  useEffect(() => {
    if (!box.current) return;
    const start = value ? [value.lng, value.lat] : [center[1], center[0]];
    const m = new maplibregl.Map({
      container: box.current, style: STYLE, center: start as [number, number], zoom: value ? 16 : 12.5,
      attributionControl: { compact: true },
    });
    map.current = m;
    let timer: ReturnType<typeof setTimeout> | undefined;
    m.on("moveend", () => {
      if (skipNext.current) { skipNext.current = false; return; }
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const c = m.getCenter();
        setLooking(true);
        try {
          const { place } = await community.reverseGeo(latestCity.current, c.lat, c.lng);
          change.current({ lat: c.lat, lng: c.lng, label: place.label, address: place.address, area: place.area, exact: true }, "map");
        } catch {
          change.current({ lat: c.lat, lng: c.lng, label: "Pinned spot", address: "", area: null, exact: true }, "map");
        } finally { setLooking(false); }
      }, 350);
    });
    return () => { clearTimeout(timer); m.remove(); map.current = null; };
    // The map is made once; moving between cities is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!value) map.current?.jumpTo({ center: [center[1], center[0]], zoom: 12.5 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center[0], center[1]]);

  // Typed search, a moment after the last key.
  useEffect(() => {
    const t = text.trim();
    if (t.length < 2) { setResults([]); return; }
    let live = true;
    const id = setTimeout(async () => {
      setSearching(true);
      try { const r = await community.searchGeo(city, t); if (live) setResults(r.results); }
      catch { if (live) setResults([]); }
      finally { if (live) setSearching(false); }
    }, 350);
    return () => { live = false; clearTimeout(id); };
  }, [text, city]);

  function choose(p: GeoPlace) {
    skipNext.current = true;
    map.current?.flyTo({ center: [p.lng, p.lat], zoom: p.exact ? 16.5 : 14, duration: 700 });
    onChange({ lat: p.lat, lng: p.lng, label: p.label, address: p.address, area: p.area, exact: p.exact }, "search");
    setText(""); setResults([]);
  }

  function findMe() {
    // Only moves the map. The phone's position is not sent anywhere unless the
    // person keeps the pin there and posts the plan.
    navigator.geolocation?.getCurrentPosition(
      (pos) => map.current?.flyTo({ center: [pos.coords.longitude, pos.coords.latitude], zoom: 16, duration: 700 }),
      () => {}, { enableHighAccuracy: true, timeout: 8000 });
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Search a place in ${city}`} aria-label="Search for a place"
          className="w-full rounded-xl bg-secondary pl-10 pr-4 py-3 text-sm outline-none" />
        {(results.length > 0 || (searching && text.trim().length >= 2)) && (
          <ul className="absolute z-10 left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-xl bg-card shadow-xl" role="listbox" aria-label="Places">
            {searching && !results.length && <li className="px-4 py-3 text-sm text-muted-foreground">Searching…</li>}
            {results.map((r) => (
              <li key={r.id || `${r.lat},${r.lng}`}>
                <button type="button" onClick={() => choose(r)} className="w-full text-left px-4 py-2.5 hover:bg-secondary focus:bg-secondary outline-none">
                  <span className="block text-sm font-semibold">{r.label}</span>
                  {r.address && <span className="block text-xs text-muted-foreground truncate">{r.address}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="relative h-56 rounded-2xl overflow-hidden bg-ink">
        <div ref={box} className="absolute inset-0" />
        <MapPin aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full w-9 h-9 text-signal fill-signal/30 drop-shadow" />
        <button type="button" onClick={findMe} aria-label="Move the map to where I am"
          className="absolute right-3 top-3 w-9 h-9 rounded-full bg-ink/80 text-white grid place-items-center">
          <LocateFixed className="w-4 h-4" />
        </button>
      </div>

      <p className="text-sm" aria-live="polite">
        {looking ? <span className="text-muted-foreground">Finding the spot…</span>
          : value ? <><span className="font-semibold">{value.label}</span>{value.address && value.address !== value.label ? <span className="text-muted-foreground"> · {value.address}</span> : null}</>
          : <span className="text-muted-foreground">Move the map so the pin sits on the spot, or search above.</span>}
      </p>
    </div>
  );
}

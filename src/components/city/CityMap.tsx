import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import type { Map as MlMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// The map draws tiles in a background worker. The bundler renames the
// library's own files, so tell it exactly where its worker ended up.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { beaconLayer, type BeaconLayer } from "@/components/city/beacons";
import { LocateFixed } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { art, pic, type MapPin } from "@/lib/community";
import { Face, type FaceConfig } from "@/components/city/Face";

/**
 * The city in 3D: a tilted dark map with buildings extruded, and a pin for
 * every event, nightlife spot and open plan, plus a "people free here" bubble
 * per neighbourhood from the wall.
 *
 * Tiles come from OpenFreeMap (free, no key). "Find me" uses the phone's own
 * location only to move the map — it is never sent to Karije.
 */
const STYLE = "https://tiles.openfreemap.org/styles/dark";

function node(tag: string, cls?: string, kids: (Node | null)[] = []) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  kids.forEach((k) => k && n.appendChild(k));
  return n;
}
/** A tile in the pin's colour with its first letter, for when there's no picture. */
function fallback(title: string) {
  const f = node("span", "kj-pin-fallback");
  f.textContent = (title.trim()[0] || "•").toUpperCase();
  return f;
}
function image(src: string | null, title = "") {
  if (!src) return null;
  const i = document.createElement("img");
  i.src = src; i.alt = ""; i.loading = "lazy";
  // A picture that won't load shows the lettered tile instead of a broken icon.
  i.onerror = () => { i.replaceWith(fallback(title)); };
  return i;
}

/** A Karije face as a DOM node. The SVG comes from React, built from a face the
 *  server has already reduced to small numbers, so it holds no user text. */
function faceNode(face: FaceConfig) {
  const s = document.createElement("span");
  s.className = "kj-pin-face";
  s.innerHTML = renderToStaticMarkup(<Face face={face} size={64} />);
  return s;
}

// Built with DOM calls, never innerHTML of user text, so nothing in a title or image link can become markup.
function pinEl(p: MapPin, onClick: () => void, added = false) {
  const el = document.createElement("button");
  el.type = "button";
  el.setAttribute("aria-label", p.title);
  el.className = `kj-pin is-${p.kind}`;
  el.onclick = (e) => { e.stopPropagation(); onClick(); };
  if (p.kind === "place") {
    // A venue you can add to your day: a dot, ticked once it's in.
    const dot = node("span", `kj-pin-place${added ? " is-added" : ""}`);
    dot.textContent = added ? "✓" : "+";
    const tag = node("span", "kj-pin-place-tag"); tag.textContent = p.title;
    el.append(dot, tag);
  } else if (p.kind === "event" || p.kind === "nightlife" || p.kind === "trip" || p.kind === "agency") {
    const img = image(art(p.image, 160, 200), p.title);
    el.append(node("span", `kj-pin-card${p.kind === "trip" || p.kind === "agency" ? " is-trip" : ""}`, [img || fallback(p.title)]));
  } else if (p.kind === "plan") {
    const face = p.face ? faceNode(p.face) : image(pic(p.image));
    const plan = node("span", "kj-pin-plan", [face]);
    if (!face) plan.textContent = (p.title.trim()[0] || "+").toUpperCase();
    const tag = node("span", "kj-pin-tag"); tag.textContent = p.title;
    el.append(plan, tag);
  } else {
    const people = node("span", "kj-pin-people", p.who?.length
      ? p.who.slice(0, 3).map((w) => (w.face ? faceNode(w.face) : image(pic(w.photo))))
      : (p.photos || []).slice(0, 3).map((u) => image(pic(u))));
    const n = node("b"); n.textContent = `${p.title.split(" ")[0]} free`;
    people.appendChild(n);
    el.append(people);
  }
  return el;
}

maplibregl.setWorkerUrl(workerUrl);

export function CityMap({ center, pins, onSelect, added, topOffset = 76, bottomOffset = 190, fit = true, selectedId, beaconFor, pitch = 58 }: {
  center: [number, number]; pins: MapPin[]; onSelect: (p: MapPin) => void;
  /** Room left at the bottom for a tray (px). */
  bottomOffset?: number;
  /** The pin to bring forward and move to. */
  selectedId?: string | null;
  /** Which pins get a column of light (default: all). */
  beaconFor?: (p: MapPin) => boolean;
  /** Camera tilt in degrees. */
  pitch?: number;
  /** Ids of venue pins already in the day being built — shown ticked. */
  added?: Set<string>;
  /** Room left at the top for floating controls (px). */
  topOffset?: number;
  /** Zoom to fit the pins when they change. */
  fit?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const beacons = useRef<BeaconLayer | null>(null);
  const latest = useRef<{ pins: MapPin[]; added?: Set<string> }>({ pins: [] });
  const byId = useRef(new Map<string, HTMLElement>());
  const selRef = useRef<string | null | undefined>(selectedId);
  const glowFor = useRef(beaconFor);
  glowFor.current = beaconFor;
  const lit = (ps: MapPin[], sel?: string | null) => ps.filter((p) => p.id === sel || !glowFor.current || glowFor.current(p));
  const select = useRef(onSelect);
  select.current = onSelect;

  useEffect(() => {
    if (!box.current) return;
    const m = new maplibregl.Map({
      container: box.current,
      style: STYLE,
      center: [center[1], center[0]],
      zoom: 13.2,
      pitch,
      bearing: -17,
      attributionControl: { compact: true },
    });
    m.on("load", () => {
      // three.js: glowing columns of light at every pin, among the buildings.
      try {
        const layer = beaconLayer();
        m.addLayer(layer);
        beacons.current = layer;
        layer.setPins(lit(latest.current.pins, selRef.current), latest.current.added);
      } catch { /* no WebGL2 — the photo pins still work */ }
      // 3D buildings, if the style doesn't already draw them.
      if (!m.getLayer("karije-3d") && m.getSource("openmaptiles")) {
        try {
          m.addLayer({
            id: "karije-3d", type: "fill-extrusion", source: "openmaptiles", "source-layer": "building", minzoom: 12.5,
            paint: {
              "fill-extrusion-color": "#2a2622",
              "fill-extrusion-height": ["coalesce", ["get", "render_height"], 8],
              "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
              "fill-extrusion-opacity": 0.85,
            },
          });
        } catch { /* style without building data */ }
      }
    });
    // Far out, photo pins become dots so the city doesn't turn into a pile of tiles.
    const far = () => box.current?.classList.toggle("kj-far", m.getZoom() < 13.4);
    m.on("zoom", far); m.on("load", far);
    map.current = m;
    return () => { m.remove(); map.current = null; beacons.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { map.current?.flyTo({ center: [center[1], center[0]], zoom: 13.2, essential: true }); }, [center]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    markers.current.forEach((mk) => mk.remove());
    latest.current = { pins, added };
    beacons.current?.setPins(lit(pins, selRef.current), added);
    byId.current.clear();
    markers.current = pins.map((p) => {
      const el = pinEl(p, () => select.current(p), !!added?.has(p.id));
      if (p.id === selRef.current) el.classList.add("is-selected");
      byId.current.set(p.id, el);
      return new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([p.lng, p.lat]).addTo(m);
    });
  }, [pins, added]);

  // The chosen pin comes forward, gets its light, and the map moves to it.
  useEffect(() => {
    selRef.current = selectedId;
    byId.current.forEach((el, id) => {
      const on = id === selectedId;
      el.classList.toggle("is-selected", on);
      const wrap = el.parentElement?.classList.contains("maplibregl-marker") ? el.parentElement : el;
      wrap.style.zIndex = on ? "5" : "";
    });
    beacons.current?.setPins(lit(latest.current.pins, selectedId), latest.current.added);
    const p = latest.current.pins.find((x) => x.id === selectedId);
    const m = map.current;
    if (p && m) m.easeTo({ center: [p.lng, p.lat], zoom: Math.max(m.getZoom(), 14), padding: { top: topOffset, bottom: bottomOffset, left: 0, right: 0 }, duration: 650 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // Open on everything that's on: fit the pins, not just the city centre.
  useEffect(() => {
    const m = map.current;
    if (!m || !fit) return;
    if (pins.length > 1) {
      const b = new maplibregl.LngLatBounds();
      pins.forEach((p) => b.extend([p.lng, p.lat]));
      m.fitBounds(b, { padding: { top: topOffset + 60, bottom: bottomOffset + 30, left: 50, right: 50 }, maxZoom: 14.5, pitch, bearing: -17, duration: 900 });
    }
    // Only when the set of pins changes, not when one is ticked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pins]);

  function locate() {
    navigator.geolocation?.getCurrentPosition(
      (pos) => map.current?.flyTo({ center: [pos.coords.longitude, pos.coords.latitude], zoom: 14.5, essential: true }),
      () => { /* denied — stay where we are */ },
      { enableHighAccuracy: false, timeout: 8000 },
    );
  }

  return (
    <div className="absolute inset-0">
      {/* Sized with width/height, not inset: the library makes its container position:relative. */}
      <div ref={box} className="w-full h-full" />
      <button type="button" onClick={locate} aria-label="Show where I am"
        style={{ top: topOffset }} className="absolute right-4 w-12 h-12 rounded-full bg-ink/90 text-white grid place-items-center shadow-lg ring-1 ring-white/10">
        <LocateFixed className="w-5 h-5" />
      </button>
    </div>
  );
}

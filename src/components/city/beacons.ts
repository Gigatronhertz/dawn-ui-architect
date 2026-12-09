import * as THREE from "three";
import { MercatorCoordinate, type CustomLayerInterface, type Map as MlMap } from "maplibre-gl";
import type { MapPin } from "@/lib/community";

/**
 * A three.js layer drawn inside the map: a glowing column of light rising out
 * of every place with something on — trips, events, nightlife, open plans,
 * people on the wall — coloured by kind and gently pulsing. It shares the
 * map's WebGL context and camera, so the columns stand among the 3D buildings
 * and tilt and turn with the map.
 *
 * The photo pins (HTML markers) still sit on top for tapping; the columns are
 * what make the city glow.
 */
const COLOR: Partial<Record<MapPin["kind"], number>> = {
  trip: 0xf6f3ec, agency: 0xf6f3ec, event: 0xff7a45, nightlife: 0xff5c8a, plan: 0xf5c518, people: 0xf5c518, place: 0xf6f3ec,
};
const HEIGHT_M: Partial<Record<MapPin["kind"], number>> = { trip: 320, agency: 300, event: 360, nightlife: 300, plan: 380, people: 300, place: 160 };

export type BeaconLayer = CustomLayerInterface & { setPins: (pins: MapPin[], added?: Set<string>) => void };

export function beaconLayer(): BeaconLayer {
  let map: MlMap | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const group = new THREE.Group();
  scene.add(group);
  const beams: { mesh: THREE.Object3D; mat: THREE.MeshBasicMaterial[]; phase: number; base: number }[] = [];
  const start = performance.now();

  // Shared shapes: a tall open column, a soft outer glow, and a ring on the ground.
  const beamGeo = new THREE.CylinderGeometry(0.16, 0.5, 1, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  const glowGeo = new THREE.CylinderGeometry(0.5, 1.3, 1, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  const ringGeo = new THREE.RingGeometry(1.1, 1.6, 32);

  function clear() {
    for (const b of beams) { group.remove(b.mesh); b.mat.forEach((m) => m.dispose()); }
    beams.length = 0;
  }

  function setPins(pins: MapPin[], added?: Set<string>) {
    clear();
    pins.forEach((p, i) => {
      const color = new THREE.Color(p.kind === "place" && added?.has(p.id) ? 0xf5c518 : (COLOR[p.kind] ?? 0xffffff));
      const c = MercatorCoordinate.fromLngLat([p.lng, p.lat], 0);
      const metre = c.meterInMercatorCoordinateUnits();
      const h = (HEIGHT_M[p.kind] ?? 180) * metre;
      const w = (p.kind === "place" ? 14 : 26) * metre;
      const blend = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide } as const;
      const core = new THREE.MeshBasicMaterial({ color, opacity: 0.85, ...blend });
      const glow = new THREE.MeshBasicMaterial({ color, opacity: 0.22, ...blend });
      const ring = new THREE.MeshBasicMaterial({ color, opacity: 0.6, ...blend });
      const beam = new THREE.Group();
      const a = new THREE.Mesh(beamGeo, core); a.scale.set(w, w, h);
      const b = new THREE.Mesh(glowGeo, glow); b.scale.set(w, w, h * 0.92);
      const r = new THREE.Mesh(ringGeo, ring); r.scale.set(w * 1.6, w * 1.6, 1);
      beam.add(a, b, r);
      beam.position.set(c.x, c.y, 0);
      group.add(beam);
      beams.push({ mesh: beam, mat: [core, glow, ring], phase: (i * 0.37) % (Math.PI * 2), base: 1 });
    });
    map?.triggerRepaint();
  }

  return {
    id: "karije-beacons",
    type: "custom",
    renderingMode: "3d",
    setPins,
    onAdd(m, gl) {
      map = m;
      renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true });
      renderer.autoClear = false;
    },
    onRemove() {
      clear();
      renderer?.dispose();
      renderer = null; map = null;
    },
    render(_gl, args) {
      if (!renderer || !map) return;
      const t = (performance.now() - start) / 1000;
      // Real-world size up close; grow as you zoom out so they still read across the city.
      const k = Math.min(16, Math.max(1, Math.pow(2, 14.5 - map.getZoom())));
      for (const b of beams) {
        b.mesh.scale.setScalar(k);
        const pulse = 0.75 + 0.25 * Math.sin(t * 2 + b.phase);
        b.mat[0].opacity = 0.55 + 0.35 * pulse;
        b.mat[1].opacity = 0.12 + 0.14 * pulse;
        const ring = b.mesh.children[2];
        const grow = 1 + ((t * 0.6 + b.phase) % 1) * 0.8;
        ring.scale.x = ring.scale.y = (b.mesh.children[0].scale.x * 1.6) * grow;
        b.mat[2].opacity = 0.6 * (1 - ((t * 0.6 + b.phase) % 1));
      }
      camera.projectionMatrix = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]);
      renderer.resetState();
      renderer.render(scene, camera);
      // Keep pulsing, but only while the page is on screen.
      if (document.visibilityState === "visible" && beams.length) map.triggerRepaint();
    },
  };
}

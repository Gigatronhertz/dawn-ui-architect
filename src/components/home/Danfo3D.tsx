/**
 * A toy-model danfo, Lagos's yellow bus, drawn in 3D with three.js: yellow
 * body with its two black stripes, dark windows, the sliding door, a roof
 * rack loaded for the trip, and wheels that turn as the page scrolls.
 *
 * It floats gently on its own, follows the pointer a little, and can be
 * turned by dragging. Without WebGL, or before it loads, the drawn SVG
 * danfo (DanfoDrawing) stands in, so the page never shows an empty box.
 */
import { useEffect, useRef, useState } from "react";
import type * as THREE_NS from "three";
import { DanfoDrawing } from "./Drawings";

type Props = { className?: string; label?: string };

export default function Danfo3D({ className = "", label = "A model of a yellow Lagos danfo bus, loaded with luggage for a trip" }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    (async () => {
      let THREE: typeof THREE_NS;
      let RoundedBoxGeometry: typeof import("three/examples/jsm/geometries/RoundedBoxGeometry.js").RoundedBoxGeometry;
      try {
        THREE = await import("three");
        ({ RoundedBoxGeometry } = await import("three/examples/jsm/geometries/RoundedBoxGeometry.js"));
      } catch { setFailed(true); return; }
      if (disposed) return;

      let renderer: THREE_NS.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
      } catch { setFailed(true); return; }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      el.appendChild(renderer.domElement);
      renderer.domElement.setAttribute("aria-hidden", "true");

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
      camera.position.set(5.9, 3.0, 6.9);
      camera.lookAt(0, 0.9, 0);

      // Light: warm sun from the front left, sky fill, a soft bounce from the ground.
      scene.add(new THREE.HemisphereLight(0xfff6e0, 0x6b5a3a, 1.15));
      const sun = new THREE.DirectionalLight(0xfff1d0, 2.2);
      sun.position.set(5, 9, 6);
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.left = -5; sun.shadow.camera.right = 5;
      sun.shadow.camera.top = 5; sun.shadow.camera.bottom = -5;
      sun.shadow.radius = 6;
      scene.add(sun);

      const mat = (color: number, extra: Partial<THREE_NS.MeshStandardMaterialParameters> = {}) =>
        new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, ...extra });
      const yellow = mat(0xf4c21b, { roughness: 0.38 });
      const black = mat(0x15120f, { roughness: 0.6 });
      const glass = mat(0x1d2a33, { roughness: 0.12, metalness: 0.3 });
      const chrome = mat(0xcfc8bb, { roughness: 0.25, metalness: 0.8 });
      const tyre = mat(0x1a1715, { roughness: 0.9 });
      const light = mat(0xfff4c8, { emissive: 0xffe9a0, emissiveIntensity: 0.6 });
      const red = mat(0xc8321e, { emissive: 0x5a0d05, emissiveIntensity: 0.3 });

      const bus = new THREE.Group();
      scene.add(bus);
      const add = (geo: THREE_NS.BufferGeometry, m: THREE_NS.Material, x: number, y: number, z: number, parent: THREE_NS.Object3D = bus) => {
        const mesh = new THREE.Mesh(geo, m);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
      };

      // Body: a rounded box, longer than tall, nose to the right (+x).
      const L = 4.6, H = 1.85, W = 1.9;
      add(new RoundedBoxGeometry(L, H, W, 6, 0.28), yellow, 0, 0.55 + H / 2, 0);
      // The two black stripes that every danfo wears.
      for (const y of [0.98, 1.22]) {
        add(new THREE.BoxGeometry(L + 0.02, 0.09, W + 0.02), black, 0, y, 0);
      }
      // Windows along both sides, the driver's window and the windscreen.
      const winY = 1.85;
      for (const side of [1, -1]) {
        for (let i = 0; i < 4; i++) {
          add(new RoundedBoxGeometry(0.78, 0.62, 0.04, 2, 0.06), glass, -1.55 + i * 0.95, winY, side * (W / 2 + 0.005));
        }
      }
      add(new RoundedBoxGeometry(0.05, 0.7, 1.55, 2, 0.08), glass, L / 2 + 0.005, winY, 0);
      add(new RoundedBoxGeometry(0.05, 0.62, 1.4, 2, 0.08), glass, -L / 2 - 0.005, winY, 0);
      // The sliding door, open, as danfos always are.
      add(new THREE.BoxGeometry(0.9, 1.25, 0.05), black, 0.95, 1.38, W / 2 + 0.02);
      // Bumpers, lights, grille.
      add(new RoundedBoxGeometry(0.16, 0.22, W + 0.08, 2, 0.05), black, L / 2 + 0.04, 0.68, 0);
      add(new RoundedBoxGeometry(0.16, 0.22, W + 0.08, 2, 0.05), black, -L / 2 - 0.04, 0.68, 0);
      for (const z of [0.66, -0.66]) {
        add(new THREE.CylinderGeometry(0.13, 0.13, 0.06, 20), light, L / 2 + 0.03, 1.08, z).rotation.z = Math.PI / 2;
        add(new THREE.BoxGeometry(0.05, 0.16, 0.26), red, -L / 2 - 0.03, 1.08, z);
      }
      add(new THREE.BoxGeometry(0.04, 0.26, 0.7), chrome, L / 2 + 0.02, 1.08, 0);

      // Wheels: tyre, hub, turning with the scroll.
      const wheels: THREE_NS.Object3D[] = [];
      for (const x of [1.45, -1.45]) for (const z of [W / 2 - 0.12, -W / 2 + 0.12]) {
        const w = new THREE.Group();
        w.position.set(x, 0.48, z);
        const t = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.15, 14, 28), tyre);
        t.castShadow = true;
        w.add(t);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 16), chrome);
        hub.rotation.x = Math.PI / 2;
        w.add(hub);
        bus.add(w);
        wheels.push(w);
      }

      // Roof rack with the trip's luggage: bags in the brand's other colours.
      const rackY = 0.55 + H + 0.08;
      add(new THREE.BoxGeometry(L - 0.7, 0.05, W - 0.3), black, 0, rackY, 0);
      for (const x of [-1.5, -0.5, 0.5, 1.5]) add(new THREE.BoxGeometry(0.05, 0.22, W - 0.3), black, x, rackY + 0.1, 0);
      const bags: [number, number, number, number, number, number][] = [
        [-1.15, 0.5, 0.75, 0.5, 0xe0522b, 0.2],
        [-0.2, 0.42, 0.6, 0.55, 0x2f6f5e, -0.25],
        [0.65, 0.36, 0.5, 0.44, 0xf2ece0, 0.3],
        [1.3, 0.3, 0.42, 0.36, 0x7a3b2e, -0.1],
      ];
      for (const [x, h, wdt, d, c, z] of bags) {
        add(new RoundedBoxGeometry(wdt, h, d, 3, 0.07), mat(c, { roughness: 0.8 }), x, rackY + 0.05 + h / 2, z);
      }

      // The ground the bus casts its shadow on (only the shadow shows).
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.22 }));
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = true;
      scene.add(ground);

      bus.rotation.y = -0.35;

      const resize = () => {
        const w = el.clientWidth, h = el.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(el);
      resize();

      // Pointer: a gentle lean towards it; drag to turn the bus.
      let targetYaw = -0.35, yaw = -0.35, lean = 0, drag: number | null = null, dragYaw = 0;
      const onMove = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        const nx = (e.clientX - r.left) / r.width - 0.5;
        if (drag !== null) targetYaw = dragYaw + (e.clientX - drag) / 140;
        else { targetYaw = -0.35 + nx * 0.5; lean = ((e.clientY - r.top) / r.height - 0.5) * 0.06; }
      };
      const onDown = (e: PointerEvent) => { drag = e.clientX; dragYaw = targetYaw; el.setPointerCapture?.(e.pointerId); };
      const onUp = () => { drag = null; };
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerdown", onDown);
      el.addEventListener("pointerup", onUp);
      el.addEventListener("pointercancel", onUp);

      let visible = true;
      const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; }, { rootMargin: "120px" });
      io.observe(el);

      const clock = new THREE.Clock();
      let lastScroll = window.scrollY, spin = 0, raf = 0;
      const tick = () => {
        raf = requestAnimationFrame(tick);
        if (!visible) return;
        const t = clock.getElapsedTime();
        const dy = window.scrollY - lastScroll;
        lastScroll = window.scrollY;
        spin += dy * 0.02;
        yaw += (targetYaw - yaw) * 0.08;
        bus.rotation.y = yaw;
        bus.rotation.z = reduce ? 0 : Math.sin(t * 1.6) * 0.012 + lean * 0.2;
        bus.position.y = reduce ? 0 : Math.abs(Math.sin(t * 3.2)) * 0.025;
        for (const w of wheels) w.rotation.z = -spin;
        renderer.render(scene, camera);
      };
      tick();
      setReady(true);

      cleanup = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        io.disconnect();
        el.removeEventListener("pointermove", onMove);
        el.removeEventListener("pointerdown", onDown);
        el.removeEventListener("pointerup", onUp);
        el.removeEventListener("pointercancel", onUp);
        scene.traverse((o) => {
          const m = o as THREE_NS.Mesh;
          m.geometry?.dispose?.();
          const material = m.material as THREE_NS.Material | THREE_NS.Material[] | undefined;
          if (Array.isArray(material)) material.forEach((x) => x.dispose()); else material?.dispose?.();
        });
        renderer.dispose();
        renderer.domElement.remove();
      };
    })();

    return () => { disposed = true; cleanup(); };
  }, []);

  return (
    <div ref={host} className={`kh-danfo ${ready ? "is-ready" : ""} ${className}`} role="img" aria-label={label}>
      {(!ready || failed) && <DanfoDrawing className="kh-danfo-fallback" />}
    </div>
  );
}

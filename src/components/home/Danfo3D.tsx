/**
 * A danfo, Lagos's yellow bus, in 3D with three.js: a CC0 model (Mint,
 * mint.gg) with luggage added to its roof rack, wheels that turn as the
 * page scrolls and front wheels that steer as you turn it.
 *
 * It floats gently on its own, follows the pointer a little, and can be
 * turned by dragging. Without WebGL, or before it loads, the drawn SVG
 * danfo (DanfoDrawing) stands in, so the page never shows an empty box.
 */
import { useEffect, useRef, useState } from "react";
import type * as THREE_NS from "three";
import { DanfoDrawing } from "./Drawings";

const MODEL_URL = "/models/danfo.glb";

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
      let GLTFLoader: typeof import("three/examples/jsm/loaders/GLTFLoader.js").GLTFLoader;
      try {
        THREE = await import("three");
        ({ RoundedBoxGeometry } = await import("three/examples/jsm/geometries/RoundedBoxGeometry.js"));
        ({ GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js"));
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
      camera.position.set(5.3, 2.75, 6.2);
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

      // The bus itself: a CC0 model of a Lagos danfo (Mint, mint.gg), nose at +z,
      // with its four wheels and the two front steering knuckles as separate nodes.
      let gltf: Awaited<ReturnType<InstanceType<typeof GLTFLoader>["loadAsync"]>>;
      try { gltf = await new GLTFLoader().loadAsync(MODEL_URL); } catch { renderer.dispose(); renderer.domElement.remove(); setFailed(true); return; }
      if (disposed) { renderer.dispose(); renderer.domElement.remove(); return; }
      const model = gltf.scene;
      model.traverse((o) => { const m = o as THREE_NS.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      const wheels = ["FrontLeftWheel", "FrontRightWheel", "RearLeftWheel", "RearRightWheel"]
        .map((n) => model.getObjectByName(n)).filter(Boolean) as THREE_NS.Object3D[];
      const steers = ["FrontLeftSteer", "FrontRightSteer"].map((n) => model.getObjectByName(n)).filter(Boolean) as THREE_NS.Object3D[];

      // Luggage for the trip on the roof rack, in the brand's other colours.
      const bags: [number, number, number, number, number, number][] = [
        // z, height, length, width, colour, x
        [-1.25, 0.34, 0.62, 0.5, 0xe0522b, 0.12],
        [-0.45, 0.28, 0.5, 0.56, 0x2f6f5e, -0.16],
        [0.25, 0.24, 0.44, 0.42, 0xf2ece0, 0.18],
        [0.85, 0.2, 0.36, 0.34, 0x7a3b2e, -0.08],
      ];
      for (const [z, h, len, wdt, c, x] of bags) {
        const bag = new THREE.Mesh(new RoundedBoxGeometry(wdt, h, len, 3, 0.05), mat(c, { roughness: 0.8 }));
        bag.position.set(x, 2.4 + h / 2, z);
        bag.castShadow = true;
        model.add(bag);
      }

      // Turn it so the nose points right, like the drawing it replaces.
      const bus = new THREE.Group();
      model.rotation.y = Math.PI / 2;
      bus.add(model);
      scene.add(bus);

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
        for (const w of wheels) w.rotation.x = spin;
        for (const st of steers) st.rotation.y = Math.max(-0.4, Math.min(0.4, (targetYaw - yaw) * 2));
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

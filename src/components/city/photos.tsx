import { useEffect, useRef, useState, type ImgHTMLAttributes } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

/**
 * Prepare a phone photo for upload: longest side 2048px, sharpened by the
 * browser's high-quality resampling, WebP at 0.9 where the browser can write
 * it (about half the size of a JPEG at the same quality), JPEG otherwise.
 */
export async function shrinkPhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new Error("That isn't a photo.");
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    const g = c.getContext("2d")!;
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    g.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = (type: string, q: number) => new Promise<Blob | null>((ok) => c.toBlob(ok, type, q));
    const webp = await blob("image/webp", 0.9);
    if (webp && webp.type === "image/webp" && webp.size < 3.8 * 1024 * 1024) return webp;
    const jpeg = await blob("image/jpeg", 0.9);
    if (jpeg && jpeg.size < 3.8 * 1024 * 1024) return jpeg;
    const smaller = await blob("image/jpeg", 0.8);
    if (smaller) return smaller;
  } catch { /* fall through and send the file as it is */ }
  return file;
}

/**
 * A picture that fades in once it has loaded, over a quiet tone, so a feed
 * never shows half-drawn images or a broken icon.
 */
export function Img({ className = "", onLoad, onError, ...rest }: ImgHTMLAttributes<HTMLImageElement>) {
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  return (
    <img
      {...rest}
      decoding="async"
      onLoad={(e) => { setState("ok"); onLoad?.(e); }}
      onError={(e) => { setState("error"); onError?.(e); }}
      className={`kj-img ${state === "ok" ? "is-in" : ""} ${state === "error" ? "is-broken" : ""} ${className}`}
    />
  );
}

/**
 * Full-screen photos: swipe or use the arrows to move, pinch or double-tap to
 * zoom, drag to look around, swipe down or press Escape to close.
 */
export function Lightbox({ photos, start = 0, onClose, alt = "" }: { photos: string[]; start?: number; onClose: () => void; alt?: string }) {
  const [i, setI] = useState(start);
  const [z, setZ] = useState({ s: 1, x: 0, y: 0 });
  const [dy, setDy] = useState(0);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const g = useRef<{ d0: number; s0: number; x0: number; y0: number; px: number; py: number; tap: number }>({ d0: 0, s0: 1, x0: 0, y0: 0, px: 0, py: 0, tap: 0 });
  const go = (n: number) => { setI((v) => Math.min(photos.length - 1, Math.max(0, v + n))); setZ({ s: 1, x: 0, y: 0 }); };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", k);
    const o = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = o; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dist = () => { const [a, b] = [...pts.current.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  function down(e: React.PointerEvent) {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2) { g.current.d0 = dist(); g.current.s0 = z.s; }
    else {
      const t = Date.now();
      if (t - g.current.tap < 280) { setZ(z.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2.5, x: 0, y: 0 }); g.current.tap = 0; }
      else g.current.tap = t;
      Object.assign(g.current, { px: e.clientX, py: e.clientY, x0: z.x, y0: z.y });
    }
  }
  function move(e: React.PointerEvent) {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2) {
      setZ((v) => ({ ...v, s: Math.min(4, Math.max(1, g.current.s0 * (dist() / (g.current.d0 || 1)))) }));
    } else if (z.s > 1) {
      setZ((v) => ({ ...v, x: g.current.x0 + e.clientX - g.current.px, y: g.current.y0 + e.clientY - g.current.py }));
    } else {
      setDy(Math.max(0, e.clientY - g.current.py));
    }
  }
  function up(e: React.PointerEvent) {
    const was = pts.current.size;
    pts.current.delete(e.pointerId);
    if (was !== 1 || z.s > 1) { if (z.s <= 1.02) setZ({ s: 1, x: 0, y: 0 }); return; }
    const dx = e.clientX - g.current.px;
    if (dy > 110) { onClose(); return; }
    setDy(0);
    if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1);
  }

  return (
    <div className="fixed inset-0 z-[90] bg-black text-white select-none" role="dialog" aria-modal="true" aria-label="Photo"
      style={{ backgroundColor: `rgba(0,0,0,${1 - Math.min(dy, 300) / 500})` }}>
      <div className="absolute inset-0 touch-none overflow-hidden" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <img src={photos[i]} alt={alt} draggable={false}
          className="absolute inset-0 m-auto max-w-full max-h-full object-contain transition-transform duration-150 will-change-transform"
          style={{ transform: `translate(${z.x}px, ${z.y + dy}px) scale(${z.s * (1 - Math.min(dy, 300) / 1200)})` }} />
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-3 w-11 h-11 rounded-full bg-white/15 grid place-items-center"><X className="w-5 h-5" /></button>
      {photos.length > 1 && (
        <>
          <span className="absolute top-[max(1.4rem,env(safe-area-inset-top))] left-4 text-sm font-bold tabular-nums">{i + 1}/{photos.length}</span>
          {i > 0 && <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className="hidden md:grid absolute left-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/15 place-items-center"><ChevronLeft className="w-5 h-5" /></button>}
          {i < photos.length - 1 && <button type="button" onClick={() => go(1)} aria-label="Next photo" className="hidden md:grid absolute right-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/15 place-items-center"><ChevronRight className="w-5 h-5" /></button>}
        </>
      )}
    </div>
  );
}

/**
 * A post's picture: one tap opens it, two quick taps save it, with a short
 * pop so you know it worked. Keyboard users get the open action on Enter.
 */
export function PostMedia({ children, label, onOpen, onDouble, className = "" }: {
  children: React.ReactNode; label: string; onOpen: () => void; onDouble: () => void; className?: string;
}) {
  const [pop, setPop] = useState(0);
  const tap = useRef<{ t: number; timer: number | null }>({ t: 0, timer: null });
  useEffect(() => () => { if (tap.current.timer) window.clearTimeout(tap.current.timer); }, []);
  function click() {
    const now = Date.now();
    if (now - tap.current.t < 280) {
      if (tap.current.timer) window.clearTimeout(tap.current.timer);
      tap.current = { t: 0, timer: null };
      onDouble(); setPop((n) => n + 1);
      return;
    }
    tap.current.t = now;
    tap.current.timer = window.setTimeout(() => { tap.current.timer = null; onOpen(); }, 280);
  }
  return (
    <div role="link" tabIndex={0} aria-label={label} onClick={click} onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}
      className={`relative block cursor-pointer select-none ${className}`}>
      {children}
      {pop > 0 && <span key={pop} className="kj-pop" aria-hidden="true" />}
    </div>
  );
}

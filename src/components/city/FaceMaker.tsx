import { useEffect, useState } from "react";
import { Shuffle, X } from "lucide-react";
import { BG, BOTTOM_COLOR, Face, HAIR_COLOR, OPTIONS, SHOE_COLOR, SKIN, TOP, seedFace, type FaceConfig } from "@/components/city/Face";
import { Person, type Pose } from "@/components/city/Person";
import { community } from "@/lib/community";

const SWATCHES: Partial<Record<keyof FaceConfig, string[]>> = { skin: SKIN, hairColor: HAIR_COLOR, top: TOP, bg: BG, bottomColor: BOTTOM_COLOR, shoeColor: SHOE_COLOR };
const POSES: Pose[] = ["stand", "wave", "up", "hips", "shrug"];

/**
 * Make your Karije look: the whole person, live, at the top; the face and
 * outfit parts below, each choice drawn on you so you see it before you pick.
 */
export function FaceMaker({ open, onClose, start, seed, onSaved }: {
  open: boolean; onClose: () => void; start?: FaceConfig | null; seed: string; onSaved: (f: FaceConfig | null) => void;
}) {
  const [face, setFace] = useState<FaceConfig>(start || seedFace(seed));
  const [group, setGroup] = useState<"face" | "body">("face");
  const [part, setPart] = useState<keyof FaceConfig>("skin");
  const [pose, setPose] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { if (open) { setFace(start || seedFace(seed)); setErr(""); } }, [open, start, seed]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  // The preview strikes a new pose every few seconds, the way it will in stickers.
  useEffect(() => {
    if (!open || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setPose((n) => (n + 1) % POSES.length), 2600);
    return () => clearInterval(t);
  }, [open]);
  if (!open) return null;

  const parts = OPTIONS.filter((o) => o.group === group);
  const opt = OPTIONS.find((o) => o.key === part) || parts[0];
  const swatch = SWATCHES[opt.key];
  const pick = (g: "face" | "body") => { setGroup(g); setPart(OPTIONS.find((o) => o.group === g)!.key); };
  const tall = Math.round(Math.min(280, (typeof window !== "undefined" ? window.innerHeight : 800) * 0.34));
  async function save(f: FaceConfig | null) {
    setBusy(true); setErr("");
    try { await community.updateMe({ face: f }); onSaved(f); onClose(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save your look."); }
    finally { setBusy(false); }
  }

  return (
    <div className="kj-dark fixed inset-0 z-[70] bg-ink text-foreground flex flex-col" role="dialog" aria-modal="true" aria-label="Make your look">
      <header className="flex items-center gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
        <button type="button" onClick={onClose} aria-label="Close" className="w-10 h-10 rounded-full bg-secondary grid place-items-center"><X className="w-5 h-5" /></button>
        <h2 className="font-display text-2xl flex-1">Your look</h2>
        <button type="button" onClick={() => setFace(seedFace(`${seed}${Math.random()}`))} className="h-10 px-4 rounded-full bg-secondary inline-flex items-center gap-2 text-sm font-bold">
          <Shuffle className="w-4 h-4" /> Shuffle
        </button>
      </header>

      <div className="flex justify-center items-end pt-3 shrink-0" style={{ background: BG[face.bg] }}>
        <Person face={face} height={tall} pose={POSES[pose]} expression={pose ? "happy" : "normal"} title="You" />
      </div>

      <div className="flex gap-2 px-4 pt-3" role="tablist" aria-label="Face or outfit">
        {(["face", "body"] as const).map((g) => (
          <button key={g} type="button" role="tab" aria-selected={group === g} onClick={() => pick(g)}
            className={`flex-1 h-11 rounded-full font-bold ${group === g ? "bg-signal text-ink" : "bg-secondary"}`}>{g === "face" ? "Face" : "Outfit"}</button>
        ))}
      </div>
      <div className="flex gap-2 overflow-x-auto px-4 py-3 no-scrollbar" role="tablist" aria-label="Parts">
        {parts.map((o) => (
          <button key={o.key} type="button" role="tab" aria-selected={o.key === opt.key} onClick={() => setPart(o.key)}
            className={`kj-chip ${o.key === opt.key ? "!bg-white !text-ink !border-white" : ""}`}>{o.label}</button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-4">
        <div className={`grid gap-3 ${swatch ? "grid-cols-5 sm:grid-cols-7" : "grid-cols-3 sm:grid-cols-4"}`} role="radiogroup" aria-label={opt.label}>
          {opt.names.map((name, i) => {
            const on = face[opt.key] === i;
            const next = { ...face, [opt.key]: i };
            return (
              <button key={name} type="button" role="radio" aria-checked={on} aria-label={name} onClick={() => setFace(next)}
                className={`rounded-2xl grid place-items-center transition-transform active:scale-95 ${swatch ? "aspect-square" : "bg-secondary p-2"} ${on ? "ring-4 ring-signal" : ""}`}
                style={swatch ? { background: swatch[i] } : undefined}>
                {!swatch && (group === "face" ? <Face face={next} size={84} /> : <Person face={next} height={120} ground={false} />)}
                {!swatch && <span className="text-xs mt-1 text-muted-foreground">{name}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {err && <p className="px-4 pb-1 text-sm text-destructive">{err}</p>}
      <div className="flex gap-2 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {start && <button type="button" disabled={busy} onClick={() => save(null)} className="kj-btn-outline">Remove</button>}
        <button type="button" disabled={busy} onClick={() => save(face)} className="kj-btn flex-1">{busy ? "Saving…" : "Save my look"}</button>
      </div>
    </div>
  );
}

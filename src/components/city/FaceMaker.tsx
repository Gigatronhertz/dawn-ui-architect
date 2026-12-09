import { useEffect, useState } from "react";
import { Shuffle, X } from "lucide-react";
import { BG, Face, HAIR_COLOR, OPTIONS, SKIN, TOP, seedFace, type Expression, type FaceConfig } from "@/components/city/Face";
import { community } from "@/lib/community";

const SWATCHES: Partial<Record<keyof FaceConfig, string[]>> = { skin: SKIN, hairColor: HAIR_COLOR, top: TOP, bg: BG };
const MOODS: Expression[] = ["happy", "laugh", "wow", "wink", "cool", "love"];

/**
 * Build your Karije face: a big live preview, a row of parts, and every
 * choice for the part drawn on your own face so you see it before you pick.
 */
export function FaceMaker({ open, onClose, start, seed, onSaved }: {
  open: boolean; onClose: () => void; start?: FaceConfig | null; seed: string; onSaved: (f: FaceConfig | null) => void;
}) {
  const [face, setFace] = useState<FaceConfig>(start || seedFace(seed));
  const [part, setPart] = useState<keyof FaceConfig>("skin");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { if (open) { setFace(start || seedFace(seed)); setErr(""); } }, [open, start, seed]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;

  const opt = OPTIONS.find((o) => o.key === part)!;
  const swatch = SWATCHES[part];
  async function save(f: FaceConfig | null) {
    setBusy(true); setErr("");
    try { await community.updateMe({ face: f }); onSaved(f); onClose(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save your face."); }
    finally { setBusy(false); }
  }

  return (
    <div className="kj-dark fixed inset-0 z-[70] bg-ink text-foreground flex flex-col" role="dialog" aria-modal="true" aria-label="Make your face">
      <header className="flex items-center gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
        <button type="button" onClick={onClose} aria-label="Close" className="w-10 h-10 rounded-full bg-secondary grid place-items-center"><X className="w-5 h-5" /></button>
        <h2 className="font-display text-2xl flex-1">Your face</h2>
        <button type="button" onClick={() => setFace(seedFace(`${seed}${Math.random()}`))} className="h-10 px-4 rounded-full bg-secondary inline-flex items-center gap-2 text-sm font-bold">
          <Shuffle className="w-4 h-4" /> Shuffle
        </button>
      </header>

      <div className="flex flex-col items-center gap-3 pt-2 pb-4" style={{ background: BG[face.bg] }}>
        <Face face={face} size={176} title="Your face" />
        <div className="flex gap-1 -mt-1" aria-label="Your face in stickers">
          {MOODS.map((m) => <Face key={m} face={face} size={44} expression={m} framed={false} />)}
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto px-4 py-3 no-scrollbar" role="tablist" aria-label="Parts">
        {OPTIONS.map((o) => (
          <button key={o.key} type="button" role="tab" aria-selected={o.key === part} onClick={() => setPart(o.key)}
            className={`kj-chip ${o.key === part ? "!bg-signal !text-ink !border-signal" : ""}`}>{o.label}</button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-4">
        <div className={`grid gap-3 ${swatch ? "grid-cols-5 sm:grid-cols-7" : "grid-cols-3 sm:grid-cols-4"}`} role="radiogroup" aria-label={opt.label}>
          {opt.names.map((name, i) => {
            const on = face[part] === i;
            return (
              <button key={name} type="button" role="radio" aria-checked={on} aria-label={name} onClick={() => setFace({ ...face, [part]: i })}
                className={`rounded-2xl grid place-items-center transition-transform active:scale-95 ${swatch ? "aspect-square" : "bg-secondary p-2"} ${on ? "ring-4 ring-signal" : ""}`}
                style={swatch ? { background: swatch[i] } : undefined}>
                {!swatch && <Face face={{ ...face, [part]: i }} size={84} />}
                {!swatch && <span className="text-xs mt-1 text-muted-foreground">{name}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {err && <p className="px-4 pb-1 text-sm text-destructive">{err}</p>}
      <div className="flex gap-2 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {start && <button type="button" disabled={busy} onClick={() => save(null)} className="kj-btn-outline">Remove face</button>}
        <button type="button" disabled={busy} onClick={() => save(face)} className="kj-btn flex-1">{busy ? "Saving…" : "Save my face"}</button>
      </div>
    </div>
  );
}

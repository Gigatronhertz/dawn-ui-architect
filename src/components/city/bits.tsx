import { useEffect, useState, type ReactNode } from "react";
import { BadgeCheck, Flag, MoreHorizontal, ShieldBan, X } from "lucide-react";
import { community, pic, type Person, type ReportReason } from "@/lib/community";
import { Face } from "@/components/city/Face";

/**
 * Someone's Karije face if they've made one, else their photo, else the
 * first letter on a colour picked from the name.
 */
export function Avatar({ person, size = 36, ring = false }: { person: Pick<Person, "name" | "photo" | "face"> | null; size?: number; ring?: boolean }) {
  const name = person?.name || "?";
  if (person?.face) {
    return (
      <span className={`inline-grid rounded-full overflow-hidden shrink-0 ${ring ? "ring-2 ring-signal" : ""}`} style={{ width: size, height: size }} aria-hidden="true">
        <Face face={person.face} size={size} />
      </span>
    );
  }
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  const src = pic(person?.photo);
  return (
    <span
      className={`inline-grid place-items-center rounded-full overflow-hidden shrink-0 font-semibold text-ink ${ring ? "ring-2 ring-signal" : ""}`}
      style={{ width: size, height: size, background: `hsl(${hue} 55% 72%)`, fontSize: size * 0.42 }}
      aria-hidden="true"
    >
      {src ? <img src={src} alt="" className="w-full h-full object-cover" loading="lazy" /> : name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function Name({ person, className = "" }: { person: Person | null; className?: string }) {
  if (!person) return <span className={className}>Someone</span>;
  return (
    <span className={`inline-flex items-center gap-1 min-w-0 ${className}`}>
      <span className="truncate">{person.name}</span>
      {person.verified && <BadgeCheck className="w-4 h-4 text-signal shrink-0" aria-label="Verified" />}
    </span>
  );
}

/** A bottom sheet on phones, a centred dialog on wider screens. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end md:items-center justify-center pointer-events-auto" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="kj-dark relative w-full md:max-w-md max-h-[90vh] overflow-y-auto bg-card text-foreground rounded-t-3xl md:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="font-display text-2xl">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full bg-secondary grid place-items-center"><X className="w-4 h-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

const REASONS: { value: ReportReason; label: string }[] = [
  { value: "harassment", label: "Harassment or threats" },
  { value: "unsafe", label: "Feels unsafe" },
  { value: "scam", label: "Scam or asking for money" },
  { value: "spam", label: "Spam" },
  { value: "inappropriate", label: "Sexual or offensive" },
  { value: "underage", label: "Looks under 18" },
  { value: "other", label: "Something else" },
];

/**
 * The "..." on every plan, message, status and person: report it, or block
 * the person. Blocking hides you from each other everywhere on Karije.
 */
export function SafetyMenu({ kind, id, person, onBlocked, light = false }: {
  kind: "post" | "message" | "status" | "user"; id: string; person: Person | null; onBlocked?: () => void; light?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"menu" | "report" | "done">("menu");
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [err, setErr] = useState("");
  const close = () => { setOpen(false); setStep("menu"); setReason(null); setDetails(""); setErr(""); };
  async function report() {
    if (!reason) return;
    try { await community.report(kind, id, reason, details || undefined); setStep("done"); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't send that."); }
  }
  async function block() {
    if (!person) return;
    try { await community.block(person.id); close(); onBlocked?.(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't block."); }
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Report or block"
        className={`w-8 h-8 rounded-full grid place-items-center shrink-0 ${light ? "text-muted-foreground hover:bg-secondary" : "text-white/70 hover:bg-white/10"}`}>
        <MoreHorizontal className="w-4 h-4" />
      </button>
      <Sheet open={open} onClose={close} title={step === "done" ? "Thanks for telling us" : step === "report" ? "What's wrong?" : "Options"}>
        {step === "menu" && (
          <div className="space-y-2">
            <button type="button" onClick={() => setStep("report")} className="w-full flex items-center gap-3 rounded-xl bg-secondary px-4 py-3 text-left">
              <Flag className="w-4 h-4" /> Report
            </button>
            {person && (
              <button type="button" onClick={block} className="w-full flex items-center gap-3 rounded-xl bg-secondary px-4 py-3 text-left">
                <ShieldBan className="w-4 h-4" /> Block {person.name}
                <span className="ml-auto text-xs text-muted-foreground">You won't see each other</span>
              </button>
            )}
          </div>
        )}
        {step === "report" && (
          <div className="space-y-2">
            {REASONS.map((r) => (
              <label key={r.value} className={`flex items-center gap-3 rounded-xl px-4 py-3 cursor-pointer ${reason === r.value ? "bg-signal text-ink" : "bg-secondary"}`}>
                <input type="radio" name="reason" className="sr-only" checked={reason === r.value} onChange={() => setReason(r.value)} />
                {r.label}
              </label>
            ))}
            <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={500} rows={2}
              placeholder="Anything else we should know? (optional)" className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />
            {err && <p className="text-sm text-destructive">{err}</p>}
            <button type="button" disabled={!reason} onClick={report} className="kj-btn w-full">Send report</button>
            <p className="text-xs text-muted-foreground">If you're in danger right now, call 112.</p>
          </div>
        )}
        {step === "done" && (
          <div className="space-y-3 text-sm">
            <p>We'll look at it. Things reported by several people are hidden straight away while we check.</p>
            {person && <button type="button" onClick={block} className="kj-btn-outline w-full">Also block {person.name}</button>}
            <button type="button" onClick={close} className="kj-btn w-full">Done</button>
          </div>
        )}
      </Sheet>
    </>
  );
}

/** Lagos-time date + time input pair, as a unix timestamp. */
export function WhenInput({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const [d, setD] = useState("");
  const [t, setT] = useState("19:00");
  useEffect(() => {
    if (!d) { onChange(null); return; }
    const ts = Math.floor(new Date(`${d}T${t || "19:00"}:00+01:00`).getTime() / 1000);
    onChange(Number.isFinite(ts) ? ts : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, t]);
  return (
    <div className="grid grid-cols-2 gap-2">
      <input type="date" value={d} onChange={(e) => setD(e.target.value)} aria-label="Date"
        className="rounded-xl bg-secondary px-4 py-3 text-sm outline-none [color-scheme:dark]" />
      <input type="time" value={t} onChange={(e) => setT(e.target.value)} aria-label="Time"
        className="rounded-xl bg-secondary px-4 py-3 text-sm outline-none [color-scheme:dark]" />
      {value === null && d && <span className="col-span-2 text-xs text-destructive">Pick a valid date.</span>}
    </div>
  );
}

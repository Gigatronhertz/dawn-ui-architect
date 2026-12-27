/**
 * Bookings and papers: everything for a trip in one place. Karije bookings
 * land here by themselves; anything else (a flight, a hotel, a bus ticket)
 * can be pasted in from its confirmation email, and visas or passports kept
 * as a photo. Private to the signed-in traveller.
 */
import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { Plane, BedDouble, Bus, Ticket, FileText, Shield, BookOpen, Paperclip, Trash2, Plus } from "lucide-react";
import { Nav } from "@/components/Nav";
import { useAuth } from "@/contexts/AuthContext";
import { wallet, type WalletItem, type WalletDraft, type WalletKind } from "@/lib/together";

const KINDS: { id: WalletKind; label: string; icon: typeof Plane }[] = [
  { id: "flight", label: "Flight", icon: Plane },
  { id: "stay", label: "Stay", icon: BedDouble },
  { id: "bus", label: "Bus", icon: Bus },
  { id: "ticket", label: "Ticket", icon: Ticket },
  { id: "booking", label: "Booking", icon: BookOpen },
  { id: "visa", label: "Visa", icon: FileText },
  { id: "passport", label: "Passport", icon: FileText },
  { id: "insurance", label: "Insurance", icon: Shield },
  { id: "other", label: "Other", icon: Paperclip },
];
const input = "tv-field";
const fmt = (s: string | null) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "");
const PAPERS: WalletKind[] = ["visa", "passport", "insurance"];

export default function Wallet() {
  const { user, loading } = useAuth();
  const [items, setItems] = useState<WalletItem[] | null>(null);
  const [mode, setMode] = useState<"none" | "paste" | "form">("none");
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<WalletDraft>({ kind: "flight", title: "" });
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { document.title = "Bookings and papers · Karije"; }, []);
  useEffect(() => { if (user) wallet.list().then((r) => setItems(r.items)).catch(() => setItems([])); }, [user]);

  if (loading) return <main className="min-h-screen bg-background" />;
  if (!user) return <Navigate to="/login?next=/wallet" replace />;

  async function read() {
    setErr(""); setBusy(true);
    try { const r = await wallet.parse(text); setDraft(r.draft); setMode("form"); }
    catch (e) { setErr(e instanceof Error ? e.message : "Could not read that."); }
    finally { setBusy(false); }
  }
  async function save() {
    setErr(""); setBusy(true);
    try {
      const r = await wallet.add(draft);
      if (file) await wallet.upload(r.item.id, file);
      setItems((await wallet.list()).items);
      setMode("none"); setText(""); setFile(null); setDraft({ kind: "flight", title: "" });
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not save it."); }
    finally { setBusy(false); }
  }
  async function remove(id: string) {
    await wallet.remove(id);
    setItems((items || []).filter((i) => i.id !== id));
  }

  const upcoming = (items || []).filter((i) => !PAPERS.includes(i.kind));
  const papers = (items || []).filter((i) => PAPERS.includes(i.kind));

  return (
    <main className="min-h-screen bg-background pb-24">
      <Nav />
      <div className="mx-auto max-w-3xl px-4 tv-page-head">
        <h1 className="font-display text-[40px] md:text-[52px] leading-none tracking-[-0.02em]">Bookings and papers</h1>
        <p className="text-[17px] mt-3 max-w-xl">Your Karije bookings show up here by themselves. Add flights, stays and tickets from their confirmation emails, and keep a photo of your visa or passport. Only you can see these.</p>

        {mode === "none" && (
          <div className="flex flex-wrap gap-2 mt-7">
            <button type="button" onClick={() => setMode("paste")} className="kj-btn text-sm"><Plus className="w-4 h-4" /> Paste a confirmation email</button>
            <button type="button" onClick={() => { setDraft({ kind: "visa", title: "" }); setMode("form"); }} className="kj-btn-outline text-sm">Add a visa or passport</button>
            <button type="button" onClick={() => { setDraft({ kind: "booking", title: "" }); setMode("form"); }} className="kj-btn-outline text-sm">Add by hand</button>
          </div>
        )}

        {mode === "paste" && (
          <div className="tv-panel p-5 lg:p-6 mt-7 space-y-3">
            <label className="tv-label !text-base font-display" htmlFor="paste">Paste the whole email</label>
            <textarea id="paste" rows={8} className={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Booking reference: QX7P2L&#10;Lagos to Abuja, 14 Feb 2027…" />
            <p className="text-sm text-muted-foreground">We pick out the airline or hotel, the reference and the dates. You check them before saving.</p>
            {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={read} className="kj-btn text-sm">Read it</button>
              <button type="button" onClick={() => setMode("none")} className="kj-btn-outline text-sm">Cancel</button>
            </div>
          </div>
        )}

        {mode === "form" && (
          <div className="tv-panel p-5 lg:p-6 mt-7 space-y-4">
            <div className="flex flex-wrap gap-2" role="group" aria-label="What is it">
              {KINDS.map((k) => (
                <button key={k.id} type="button" aria-pressed={draft.kind === k.id} onClick={() => setDraft({ ...draft, kind: k.id })} className={`kj-chip ${draft.kind === k.id ? "is-active" : ""}`}>{k.label}</button>
              ))}
            </div>
            <label className="block text-sm font-bold">Name<input className={`${input} mt-1`} value={draft.title || ""} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="e.g. Air Peace to Abuja" /></label>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block text-sm font-bold">Airline, hotel or company<input className={`${input} mt-1`} value={draft.provider || ""} onChange={(e) => setDraft({ ...draft, provider: e.target.value })} /></label>
              <label className="block text-sm font-bold">{PAPERS.includes(draft.kind as WalletKind) ? "Number" : "Reference"}<input className={`${input} mt-1`} value={draft.reference || ""} onChange={(e) => setDraft({ ...draft, reference: e.target.value })} /></label>
              <label className="block text-sm font-bold">{PAPERS.includes(draft.kind as WalletKind) ? "Issued" : "From"}<input type="date" className={`${input} mt-1`} value={draft.startsOn || ""} onChange={(e) => setDraft({ ...draft, startsOn: e.target.value })} /></label>
              <label className="block text-sm font-bold">{PAPERS.includes(draft.kind as WalletKind) ? "Expires" : "Until"}<input type="date" className={`${input} mt-1`} value={draft.endsOn || ""} onChange={(e) => setDraft({ ...draft, endsOn: e.target.value })} /></label>
            </div>
            <label className="block text-sm font-bold">Notes<textarea rows={2} className={`${input} mt-1`} value={draft.notes || ""} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></label>
            <label className="block text-sm font-bold">Photo or PDF (optional, up to 5 MB)
              <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="block mt-1 text-sm" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </label>
            {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={save} className="kj-btn text-sm">{busy ? "Saving…" : "Save"}</button>
              <button type="button" onClick={() => setMode("none")} className="kj-btn-outline text-sm">Cancel</button>
            </div>
          </div>
        )}

        <Section title="Bookings" empty="Nothing booked yet. Book a Karije trip, or paste a confirmation email." items={items} list={upcoming} onRemove={remove} />
        <Section title="Travel papers" empty="Keep your visa, passport or insurance here so they're on your phone at the border." items={items} list={papers} onRemove={remove} />

        <p className="tv-soft px-5 py-4 text-[15px] mt-12">Flying? <Link to="/flights" className="font-bold underline underline-offset-4">Ask Karije to find a flight</Link>, and pay small small if it's far enough away.</p>
      </div>
    </main>
  );
}

function Section({ title, empty, items, list, onRemove }: { title: string; empty: string; items: WalletItem[] | null; list: WalletItem[]; onRemove: (id: string) => void }) {
  return (
    <section className="mt-12" aria-labelledby={`h-${title}`}>
      <h2 id={`h-${title}`} className="font-display text-[26px] leading-tight mb-4">{title}{list.length > 0 && <span className="text-muted-foreground"> · {list.length}</span>}</h2>
      {items === null ? <p className="text-[15px] text-muted-foreground" role="status">Loading…</p> : list.length === 0 ? <p className="tv-soft px-5 py-4 text-[15px]">{empty}</p> : (
        <ul className="space-y-3">
          {list.map((i) => {
            const K = KINDS.find((k) => k.id === i.kind) || KINDS[KINDS.length - 1];
            const Icon = K.icon;
            return (
              <li key={i.id} className="tv-panel p-4 flex items-start gap-4">
                {i.startsOn ? (
                  <span className="w-14 shrink-0 rounded-[14px] bg-secondary py-2 text-center leading-none">
                    <span className="block font-display text-2xl tabular-nums">{new Date(`${i.startsOn}T12:00:00`).getDate()}</span>
                    <span className="block text-xs font-bold mt-1">{new Date(`${i.startsOn}T12:00:00`).toLocaleDateString("en-NG", { month: "short" })}</span>
                  </span>
                ) : (
                  <span className="w-14 shrink-0 grid place-items-center py-3 text-muted-foreground"><Icon className="w-5 h-5" aria-hidden="true" /></span>
                )}
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-1.5 text-sm text-muted-foreground"><Icon className="w-3.5 h-3.5" aria-hidden="true" /> {K.label}{i.fromKarije ? " · from Karije" : ""}</span>
                  <span className="block font-bold text-[16px] mt-0.5">{i.title}</span>
                  <span className="block text-sm text-muted-foreground">
                    {[i.provider, i.reference && `Ref ${i.reference}`, i.startsOn && fmt(i.startsOn), i.endsOn && `to ${fmt(i.endsOn)}`].filter(Boolean).join(" · ")}
                  </span>
                  {i.notes && <span className="block text-sm mt-1">{i.notes}</span>}
                  {i.hasFile && <button type="button" onClick={() => wallet.open(i.id)} className="text-sm font-semibold underline underline-offset-4 mt-1">Open the {i.fileMime === "application/pdf" ? "PDF" : "photo"}</button>}
                </span>
                {!i.fromKarije && <button type="button" aria-label={`Delete ${i.title}`} onClick={() => onRemove(i.id)} className="w-10 h-10 grid place-items-center rounded-full hover:bg-secondary shrink-0"><Trash2 className="w-4 h-4" /></button>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

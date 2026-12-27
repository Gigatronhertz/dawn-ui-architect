/**
 * Book a Karije trip straight away: pick a date and how many, pay, and get a
 * confirmation code at once. Shown on a Karije trip's detail next to "share
 * with the squad", for people who don't need to wait on anyone.
 */
import { useEffect, useState } from "react";
import { booking, money, type Bookable } from "@/lib/together";
import { loadTraveller } from "@/lib/traveller";

const input = "tv-field";
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

export default function BookNow({ experienceId }: { experienceId: string }) {
  const [info, setInfo] = useState<Bookable | null>(null);
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(day(7));
  const [qty, setQty] = useState(2);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { loadTraveller().then((t) => { setName((n) => n || t.name); setEmail((e) => e || t.email); }).catch(() => {}); }, []);
  useEffect(() => { booking.check(experienceId).then((r) => { setInfo(r); if (r.min) setQty(r.min); }).catch(() => setInfo(null)); }, [experienceId]);
  useEffect(() => { if (open && date) booking.check(experienceId, date).then(setInfo).catch(() => {}); }, [open, date, experienceId]);
  if (!info?.bookable || !info.price) return null;

  async function pay() {
    setErr(""); setBusy(true);
    try {
      const r = await booking.start({ id: experienceId, date, quantity: qty, name, email });
      window.location.href = r.authorization_url;
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not start the booking."); setBusy(false); }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="kj-btn-ink w-full !py-3.5">
        Book now · {money(info.price)} per person
      </button>
    );
  }
  return (
    <div className="tv-panel p-5 space-y-4">
      <div>
        <p className="font-display text-lg">Book now, confirmed straight away</p>
        <p className="text-sm text-muted-foreground mt-0.5">Pick a date and how many. You get a confirmation code as soon as you pay.</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-bold">Date<input type="date" min={day(1)} className={`${input} mt-1`} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="block text-sm font-bold">People
          <select className={`${input} mt-1`} value={qty} onChange={(e) => setQty(Number(e.target.value))}>
            {Array.from({ length: Math.max(0, (info.max || 1) - (info.min || 1) + 1) }, (_, i) => (info.min || 1) + i).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>
      {typeof info.left === "number" && info.left < (info.max || 0) && <p className="text-xs text-muted-foreground">{info.left} places left on that date.</p>}
      <label className="block text-sm font-bold">Your name<input className={`${input} mt-1`} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="block text-sm font-bold">Email for the confirmation<input type="email" className={`${input} mt-1`} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <button type="button" disabled={busy} onClick={pay} className="kj-btn w-full !py-3.5">{busy ? "Opening Paystack…" : `Pay ${money(info.price * qty)}`}</button>
      <button type="button" onClick={() => setOpen(false)} className="w-full text-sm underline underline-offset-4">Cancel</button>
    </div>
  );
}

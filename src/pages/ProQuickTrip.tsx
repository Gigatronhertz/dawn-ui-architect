import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Camera, Minus, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { api, session } from "@/lib/api";
import ProShell from "@/components/ProShell";
import { Premium } from "@/lib/premium";
import { fmtNGN, useFeePercent } from "@/lib/organiser";

/**
 * Create a trip or event, built for a phone: four short steps with the next
 * button always under your thumb. Name it and add a photo, price it (one
 * price, or men's and women's), say what's included, publish. The detailed
 * day-by-day builder is still there for multi-day itineraries.
 */

const CITY_SUGGESTIONS = ["Lagos", "Abuja", "Calabar", "Enugu", "Port Harcourt", "Ibadan", "Uyo", "Kano"];
const STEPS = ["The basics", "Price", "Details", "Publish"] as const;
type Kind = "trip" | "event";
type Row = { time: string; title: string };

const toNum = (s: string) => Math.max(0, Math.round(Number(String(s).replace(/[^\d.]/g, ""))) || 0);

function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (n: number) => void; label: string }) {
  return (
    <div className="inline-flex items-center rounded-full bg-background ring-1 ring-border">
      <button type="button" aria-label={`Fewer ${label}`} onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min}
        className="w-12 h-12 grid place-items-center rounded-full disabled:opacity-30"><Minus className="w-5 h-5" aria-hidden="true" /></button>
      <span className="min-w-[3ch] text-center text-lg font-bold tabular-nums" aria-live="polite">{value}</span>
      <button type="button" aria-label={`More ${label}`} onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max}
        className="w-12 h-12 grid place-items-center rounded-full disabled:opacity-30"><Plus className="w-5 h-5" aria-hidden="true" /></button>
    </div>
  );
}

function Choice({ on, onClick, title, sub }: { on: boolean; onClick: () => void; title: string; sub: string }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick}
      className={`flex-1 text-left rounded-2xl p-4 transition-colors ${on ? "bg-foreground text-background" : "bg-background ring-1 ring-border"}`}>
      <span className="block font-bold text-[17px]">{title}</span>
      <span className={`block text-[13px] mt-0.5 ${on ? "opacity-80" : "text-muted-foreground"}`}>{sub}</span>
    </button>
  );
}

export default function ProQuickTrip() {
  const { user, loading, getIdToken } = useAuth();
  const navigate = useNavigate();
  const feePercent = useFeePercent();
  const top = useRef<HTMLDivElement>(null);

  const [checking, setChecking] = useState(true);
  const [step, setStep] = useState(0);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  // Step 1
  const [kind, setKind] = useState<Kind>("event");
  const [title, setTitle] = useState("");
  const [city, setCity] = useState("Lagos");
  const [location, setLocation] = useState("");
  const [date, setDate] = useState("");
  const [days, setDays] = useState(1);
  const [summary, setSummary] = useState("");
  const [cover, setCover] = useState<File | null>(null);
  const coverUrl = useMemo(() => (cover ? URL.createObjectURL(cover) : null), [cover]);
  useEffect(() => () => { if (coverUrl) URL.revokeObjectURL(coverUrl); }, [coverUrl]);

  // Step 2
  const [split, setSplit] = useState(false);
  const [price, setPrice] = useState("");
  const [priceMale, setPriceMale] = useState("");
  const [priceFemale, setPriceFemale] = useState("");
  const [seats, setSeats] = useState(20);
  const [payBy, setPayBy] = useState("");
  const [monthly, setMonthly] = useState(false);

  // Step 3
  const [included, setIncluded] = useState("");
  const [rows, setRows] = useState<Row[]>([{ time: "", title: "" }]);

  // Step 4
  const [listed, setListed] = useState(true);
  const [verified, setVerified] = useState<boolean | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user) { navigate("/pro/login", { replace: true }); return; }
    const token = session.get();
    if (!token) { navigate("/pro/login", { replace: true }); return; }
    api.getProMe(token)
      .then((r) => {
        const a = (r as unknown as { agent?: { verification_status?: string } }).agent;
        setVerified(a?.verification_status === "verified");
        setChecking(false);
      })
      .catch(() => navigate("/pro/setup", { replace: true }));
  }, [user, loading, navigate]);

  const noun = kind === "event" ? "event" : "trip";
  const lowest = split ? Math.min(toNum(priceMale) || Infinity, toNum(priceFemale) || Infinity) : toNum(price);
  const youGet = (n: number) => Math.round(n * (100 - feePercent) / 100);

  function check(i: number): string {
    if (i === 0) {
      if (!title.trim()) return `Give your ${noun} a name.`;
      if (!city.trim()) return "Which city is it in?";
    }
    if (i === 1) {
      if (split ? !(toNum(priceMale) > 0 && toNum(priceFemale) > 0) : !(toNum(price) > 0)) return split ? "Set both the men's and the women's price." : "Set the price per person.";
      if (payBy && date && payBy > date) return "The pay-by date should be on or before the date of the " + noun + ".";
    }
    return "";
  }

  function go(n: number) {
    if (n > step) { const e = check(step); if (e) { setErr(e); return; } }
    setErr(""); setStep(n);
    top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function publish() {
    for (let i = 0; i < 3; i++) { const e = check(i); if (e) { setErr(e); setStep(i); return; } }
    setBusy(true); setErr("");
    try {
      const token = await getIdToken();
      if (!token) throw new Error("Please sign in again.");
      const res = await api.createAgencyTrip({
        title: title.trim(),
        summary: summary.trim() || undefined,
        city: city.trim(),
        squadSize: seats,
        days: [],
        dayCount: kind === "event" ? 1 : days,
        kind,
        location: location.trim() || undefined,
        schedule: rows.filter((r) => r.title.trim()),
        genderPrices: split ? { male: toNum(priceMale), female: toNum(priceFemale) } : undefined,
        listed,
        selectedDate: date || null,
        pricePerPerson: split ? Math.min(toNum(priceMale), toNum(priceFemale)) : toNum(price),
        included: included.split("\n").map((l) => l.trim()).filter(Boolean),
        payBy: payBy || null,
        installmentsEnabled: monthly,
        installmentMinMonths: 2,
        installmentMaxMonths: 12,
        installmentMinAmount: null,
      }, token);
      if (cover) { try { await api.uploadTripCover(res.tripId, cover, token); } catch { /* the trip exists; the photo can be added on its page */ } }
      navigate(`/pro/trips/${res.tripId}?created=1`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : `Could not create the ${noun}.`);
    } finally { setBusy(false); }
  }

  if (loading || checking) {
    return <main className="min-h-screen bg-background grid place-items-center"><div className="w-8 h-8 rounded-full border-2 border-signal border-t-transparent animate-spin" /></main>;
  }

  const label = "block text-[15px] font-bold mb-1.5";
  const input = "kp-input !h-[52px] !text-[16px]";

  return (
    <ProShell active="trips" backTo="/pro/dashboard?tab=trips" title={`New ${noun}`} subtitle="Four quick steps. You can change anything later.">
      <div ref={top} className="scroll-mt-24 max-w-xl pb-40">
        {/* progress */}
        <ol className="flex gap-1.5 mb-6" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s} className="flex-1">
              <button type="button" onClick={() => (i < step ? go(i) : undefined)} className="w-full text-left" aria-current={i === step ? "step" : undefined}>
                <span className={`block h-1.5 rounded-full ${i <= step ? "bg-foreground" : "bg-border"}`} />
                <span className={`block mt-1.5 text-[12px] font-bold ${i === step ? "text-foreground" : "text-muted-foreground"}`}>{s}</span>
              </button>
            </li>
          ))}
        </ol>

        {step === 0 && (
          <div className="space-y-5">
            <div role="radiogroup" aria-label="What are you creating?" className="flex gap-3">
              <Choice on={kind === "event"} onClick={() => setKind("event")} title="Event" sub="A party, show or one-day outing" />
              <Choice on={kind === "trip"} onClick={() => setKind("trip")} title="Trip" sub="Travel, one or more days" />
            </div>
            <div>
              <label htmlFor="q-title" className={label}>Name *</label>
              <input id="q-title" value={title} onChange={(e) => { setTitle(e.target.value); setErr(""); }} maxLength={140} className={input}
                placeholder={kind === "event" ? "Sunset Beach Party" : "Calabar Carnival Weekend"} />
            </div>
            <div>
              <span className={label}>Photo</span>
              <label className="relative block aspect-[16/9] rounded-2xl overflow-hidden bg-secondary ring-1 ring-border cursor-pointer">
                {coverUrl
                  ? <img src={coverUrl} alt="Your photo" className="absolute inset-0 w-full h-full object-cover" />
                  : <span className="absolute inset-0 grid place-items-center text-center text-muted-foreground"><span><Camera className="w-8 h-8 mx-auto" aria-hidden="true" /><span className="block mt-2 text-[15px] font-bold text-foreground">Add a photo</span><span className="block text-[13px]">A real photo of the place sells it</span></span></span>}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => setCover(e.target.files?.[0] || null)} />
              </label>
              {cover && <button type="button" onClick={() => setCover(null)} className="mt-2 text-sm font-bold underline underline-offset-4">Remove photo</button>}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="q-city" className={label}>City *</label>
                <input id="q-city" list="q-cities" value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} className={input} />
                <datalist id="q-cities">{CITY_SUGGESTIONS.map((c) => <option key={c} value={c} />)}</datalist>
              </div>
              <div>
                <label htmlFor="q-date" className={label}>Date</label>
                <input id="q-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} />
              </div>
            </div>
            <div>
              <label htmlFor="q-loc" className={label}>{kind === "event" ? "Venue" : "Meeting point"}</label>
              <input id="q-loc" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={140} className={input}
                placeholder={kind === "event" ? "Tarkwa Bay, Lagos" : "CMS Marina jetty"} />
            </div>
            {kind === "trip" && (
              <div className="flex items-center justify-between gap-3">
                <span className={label + " !mb-0"}>How many days?</span>
                <Stepper value={days} min={1} max={14} onChange={setDays} label="days" />
              </div>
            )}
            <div>
              <label htmlFor="q-sum" className={label}>One line about it</label>
              <input id="q-sum" value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={240} className={input}
                placeholder={kind === "event" ? "DJ, bonfire and the Atlantic" : "Three days of carnival, food and the Marina"} />
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-5">
            <div role="radiogroup" aria-label="How is it priced?" className="flex gap-3">
              <Choice on={!split} onClick={() => setSplit(false)} title="One price" sub="Everyone pays the same" />
              <Choice on={split} onClick={() => setSplit(true)} title="Men / women" sub="A different price for each" />
            </div>
            {!split ? (
              <div>
                <label htmlFor="q-price" className={label}>Price per person (₦) *</label>
                <input id="q-price" inputMode="numeric" value={price} onChange={(e) => { setPrice(e.target.value); setErr(""); }} className={input} placeholder="15000" />
                {toNum(price) > 0 && <p className="kp-help">Karije keeps {feePercent}%. You get {fmtNGN(youGet(toNum(price)))} per person.</p>}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="q-pm" className={label}>Men (₦) *</label>
                  <input id="q-pm" inputMode="numeric" value={priceMale} onChange={(e) => { setPriceMale(e.target.value); setErr(""); }} className={input} placeholder="15000" />
                </div>
                <div>
                  <label htmlFor="q-pf" className={label}>Women (₦) *</label>
                  <input id="q-pf" inputMode="numeric" value={priceFemale} onChange={(e) => { setPriceFemale(e.target.value); setErr(""); }} className={input} placeholder="10000" />
                </div>
                <p className="kp-help col-span-2">Each person picks male or female when they join and pays that price. Their ticket shows which. Karije keeps {feePercent}%.</p>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <span><span className={label + " !mb-0"}>Places</span><span className="block text-[13px] text-muted-foreground">How many people can come</span></span>
              <Stepper value={seats} min={1} max={2000} onChange={setSeats} label="places" />
            </div>
            <div>
              <label htmlFor="q-payby" className={label}>Pay by <span className="font-normal text-muted-foreground">(optional)</span></label>
              <input id="q-payby" type="date" value={payBy} onChange={(e) => { setPayBy(e.target.value); setErr(""); }} className={input} />
              <p className="kp-help">The last day people can pay.</p>
            </div>
            <Premium>
              <label className="flex items-start gap-3 rounded-2xl bg-background ring-1 ring-border p-4 cursor-pointer">
                <input type="checkbox" checked={monthly} onChange={(e) => setMonthly(e.target.checked)} className="mt-1 w-5 h-5 accent-primary shrink-0" />
                <span><span className="block font-bold">Allow monthly payments</span><span className="block text-[13px] text-muted-foreground">People can pay small small before the date. Karije holds it all until it's paid up.</span></span>
              </label>
            </Premium>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-6">
            <div>
              <label htmlFor="q-inc" className={label}>What's included</label>
              <textarea id="q-inc" value={included} onChange={(e) => setIncluded(e.target.value)} rows={4} className="kp-input !text-[16px]"
                placeholder={kind === "event" ? "Boat there and back\nTwo drinks\nDJ and bonfire" : "Return flights\n3 nights hotel\nCarnival tickets"} />
              <p className="kp-help">One item per line.</p>
            </div>
            <div>
              <span className={label}>Schedule <span className="font-normal text-muted-foreground">(optional)</span></span>
              <ul className="space-y-2.5">
                {rows.map((r, i) => (
                  <li key={i} className="flex gap-2">
                    <input aria-label={`Time ${i + 1}`} type="time" value={r.time} onChange={(e) => setRows((x) => x.map((y, j) => j === i ? { ...y, time: e.target.value } : y))}
                      className="kp-input !h-[52px] !text-[16px] !w-[8.75rem] shrink-0" />
                    <input aria-label={`What happens ${i + 1}`} value={r.title} onChange={(e) => setRows((x) => x.map((y, j) => j === i ? { ...y, title: e.target.value } : y))}
                      maxLength={140} placeholder={i === 0 ? "Boat leaves CMS jetty" : "What happens"} className="kp-input !h-[52px] !text-[16px] min-w-0 flex-1" />
                    {rows.length > 1 && (
                      <button type="button" aria-label="Remove this line" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} className="w-12 h-[52px] grid place-items-center shrink-0 text-muted-foreground"><Trash2 className="w-5 h-5" aria-hidden="true" /></button>
                    )}
                  </li>
                ))}
              </ul>
              {rows.length < 20 && <button type="button" onClick={() => setRows((x) => [...x, { time: "", title: "" }])} className="mt-3 rounded-full bg-secondary px-4 py-2.5 text-sm font-bold">+ Add a line</button>}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div className="rounded-2xl overflow-hidden bg-background ring-1 ring-border">
              {coverUrl && <img src={coverUrl} alt="" className="w-full aspect-[16/9] object-cover" />}
              <div className="p-4">
                <div className="text-[13px] font-bold text-muted-foreground">{kind === "event" ? "Event" : `Trip · ${days} day${days > 1 ? "s" : ""}`}</div>
                <div className="font-display text-2xl leading-tight mt-0.5">{title || "Untitled"}</div>
                <div className="text-sm text-muted-foreground mt-1">{[location, city, date && new Date(`${date}T12:00:00`).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })].filter(Boolean).join(" · ")}</div>
                <div className="mt-3 text-lg font-bold tabular-nums">{split ? `Men ${fmtNGN(toNum(priceMale))} · Women ${fmtNGN(toNum(priceFemale))}` : `${fmtNGN(toNum(price))} per person`}</div>
                <div className="text-sm text-muted-foreground">{seats} places{monthly ? " · monthly payments on" : ""}</div>
              </div>
            </div>
            <label className="flex items-start gap-3 rounded-2xl bg-background ring-1 ring-border p-4 cursor-pointer">
              <input type="checkbox" checked={listed} onChange={(e) => setListed(e.target.checked)} className="mt-1 w-5 h-5 accent-primary shrink-0" />
              <span>
                <span className="block font-bold">List it on Karije</span>
                <span className="block text-[13px] text-muted-foreground">
                  {verified ? "It shows in Explore for everyone." : "It shows in Explore once Karije verifies you. Your share link works straight away."}
                </span>
              </span>
            </label>
            <p className="text-[13px] text-muted-foreground">Everyone pays through Karije. We keep {feePercent}% and send the rest to your payout account. {lowest > 0 && Number.isFinite(lowest) ? `About ${fmtNGN(youGet(lowest) * seats)} if every place sells${split ? " at the lower price" : ""}.` : ""}</p>
          </div>
        )}

        {err && <p role="alert" className="mt-5 text-sm text-[#831c1e] bg-[#ffedea] rounded-xl px-4 py-3">{err}</p>}

        <p className="mt-8 text-sm text-muted-foreground">Running a multi-day trip with a full itinerary? <Link to="/pro/trips/new?detailed=1" className="font-bold underline underline-offset-4">Use the day-by-day builder</Link></p>
      </div>

      {/* Thumb bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 bg-background border-t border-border px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-xl mx-auto flex gap-3">
          {step > 0 && <button type="button" onClick={() => go(step - 1)} className="h-14 px-6 rounded-full bg-secondary font-bold text-[16px]">Back</button>}
          {step < 3
            ? <button type="button" onClick={() => go(step + 1)} className="kp-btn flex-1 !h-14 !text-[16px]">Next: {STEPS[step + 1]}</button>
            : <button type="button" onClick={publish} disabled={busy} className="kp-btn flex-1 !h-14 !text-[16px]">{busy ? "Publishing…" : `Publish ${noun}`}</button>}
        </div>
      </div>
    </ProShell>
  );
}

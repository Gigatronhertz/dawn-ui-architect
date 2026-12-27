import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { api, session, type TripTemplate } from "@/lib/api";
import ProShell from "@/components/ProShell";
import { BuildYourOwn } from "@/pages/Explore";
import { Premium } from "@/lib/premium";
import { feeSentence, fmtNGN, useFeePercent } from "@/lib/organiser";

/**
 * Where an agency authors a trip it owns.
 *
 * The day/stop builder is the same component the squad flow uses — only the
 * save is different. An agency trip carries a name, an optional catalog blurb,
 * the price the agency sells it at, and a choice: list it on Karije, or keep
 * it to the share link. Stop costs are the agency's own notes, not the price.
 */

// Suggestions, not a whitelist. An agency runs trips wherever it runs them, so
// the field below accepts anything typed into it — these just save typing for
// the cities we already have a venue library for.
const CITY_SUGGESTIONS = ["Lagos", "Abuja", "Calabar", "Enugu", "Port Harcourt", "Ibadan", "Uyo", "Kano"];

export default function ProTripBuilder() {
  const { user, loading, getIdToken } = useAuth();
  const navigate = useNavigate();
  const feePercent = useFeePercent();

  const [checking, setChecking] = useState(true);
  const [city, setCity]         = useState("Lagos");
  // What the builder actually sees — only catches up once typing settles.
  const [builderCity, setBuilderCity] = useState("Lagos");
  const [title, setTitle]       = useState("");
  const [summary, setSummary]   = useState("");
  const [date, setDate]         = useState("");
  const [listed, setListed]     = useState(true);
  const [price, setPrice]       = useState("");
  // One line per item — easier to type than a list editor.
  const [included, setIncluded] = useState("");
  const [payBy, setPayBy]       = useState("");
  const [err, setErr]           = useState("");

  // Monthly-payment settings — off by default; an agency opts a specific
  // trip in rather than every trip supporting it automatically.
  const [installmentsEnabled, setInstallmentsEnabled]   = useState(false);
  const [installmentMinMonths, setInstallmentMinMonths] = useState("2");
  const [installmentMaxMonths, setInstallmentMaxMonths] = useState("12");
  const [installmentMinAmount, setInstallmentMinAmount] = useState("");

  // Templates this agency has saved, and the one currently loaded.
  const [templates, setTemplates] = useState<TripTemplate[]>([]);
  const [seed, setSeed]           = useState<{ days: TripTemplate["days"]; squadSize?: number } | null>(null);
  const [usedTemplate, setUsedTemplate] = useState<string | null>(null);

  // Whether to keep this trip's shape for next time.
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [templateName, setTemplateName]     = useState("");

  useEffect(() => { document.title = "New trip · Karije for organisers"; }, []);

  useEffect(() => {
    const t = setTimeout(() => setBuilderCity(city.trim() || "Lagos"), 600);
    return () => clearTimeout(t);
  }, [city]);

  // An agency must exist before it can own a trip; the API answers 403 with
  // needsSetup, so send them to finish setting up rather than showing an error.
  useEffect(() => {
    if (loading) return;
    if (!user) { navigate("/pro/login", { replace: true }); return; }
    const token = session.get();
    if (!token) { navigate("/pro/login", { replace: true }); return; }
    api.getProMe(token)
      .then(() => {
        setChecking(false);
        // Not fatal if this fails — the builder works without templates.
        api.listTripTemplates(token)
          .then(d => {
            const list = d.templates ?? [];
            setTemplates(list);
            // Arriving from "Start a trip from this" on the dashboard: apply
            // that template straight away, so the intent survives the
            // navigation instead of making them pick it again here.
            const wanted = new URLSearchParams(window.location.search).get("template");
            const match  = wanted ? list.find(t => t.id === wanted) : null;
            if (match) applyTemplate(match);
          })
          .catch(() => setTemplates([]));
      })
      .catch(() => navigate("/pro/setup", { replace: true }));
  }, [user, loading, navigate]);

  async function save(payload: {
    city: string;
    squadSize: number;
    days: { activities: { time: string; title: string; cost_per_person: number }[] }[];
  }) {
    setErr("");
    if (!title.trim()) {
      const msg = "Give the trip a name — it's what travellers see on the link.";
      setErr(msg);
      throw new Error(msg);
    }
    const pricePerPerson = Math.round(Number(price));
    if (!Number.isFinite(pricePerPerson) || pricePerPerson <= 0) {
      const msg = "Set the price per person — it's what each traveller pays.";
      setErr(msg);
      throw new Error(msg);
    }
    if (payBy && date && payBy > date) {
      const msg = "The pay-by date should be on or before the start date.";
      setErr(msg);
      throw new Error(msg);
    }
    const token = await getIdToken();
    if (!token) throw new Error("Please sign in again.");

    const minMonths = Math.max(2, Math.round(Number(installmentMinMonths)) || 2);
    const maxMonths = Math.max(minMonths, Math.round(Number(installmentMaxMonths)) || 12);

    const res = await api.createAgencyTrip({
      title: title.trim(),
      summary: summary.trim() || undefined,
      city: city.trim() || payload.city,
      squadSize: payload.squadSize,
      days: payload.days,
      listed,
      selectedDate: date || null,
      pricePerPerson,
      included: included.split("\n").map(l => l.trim()).filter(Boolean),
      payBy: payBy || null,
      saveAsTemplate,
      templateName: saveAsTemplate ? (templateName.trim() || title.trim()) : undefined,
      installmentsEnabled,
      installmentMinMonths: minMonths,
      installmentMaxMonths: maxMonths,
      installmentMinAmount: installmentMinAmount.trim() ? Math.round(Number(installmentMinAmount)) : null,
    }, token);

    navigate(`/pro/trips/${res.tripId}`);
  }

  /** Load a saved shape into the builder. */
  function applyTemplate(t: TripTemplate) {
    if (t.city) setCity(t.city);
    if (t.perPerson > 0) setPrice(String(t.perPerson));
    if (t.included?.length) setIncluded(t.included.join("\n"));
    // A new object each time, so re-picking the same template reloads it.
    setSeed({ days: t.days, squadSize: t.squadSize });
    setUsedTemplate(t.id);
    setErr("");
  }

  async function removeTemplate(t: TripTemplate) {
    const token = await getIdToken();
    if (!token) return;
    try {
      await api.deleteTripTemplate(t.id, token);
      setTemplates(prev => prev.filter(x => x.id !== t.id));
      if (usedTemplate === t.id) setUsedTemplate(null);
    } catch { /* leave it listed; deleting again is harmless */ }
  }

  if (loading || checking) {
    return (
      <main className="min-h-screen bg-background grid place-items-center">
        <div className="w-8 h-8 rounded-full border-2 border-signal border-t-transparent animate-spin" />
      </main>
    );
  }

  const inputCls = "kp-input";
  const priceNum = Math.max(0, Math.round(Number(price)) || 0);
  const perTraveller = Math.round(priceNum * (100 - feePercent) / 100);

  return (
    <ProShell
      active="trips"
      backTo="/pro/dashboard?tab=trips"
      title="New trip"
      subtitle="Name it, price it, then add the days and stops travellers will see."
    >
      <div>
        {/* ── Start from a template ─────────────────────────────────────── */}
        {templates.length > 0 && (
          <div className="kp-settings-row">
            <div>
              <h2 className="kp-h2">Start from a template</h2>
              <p className="kp-help">A trip you've run before: the stops, price and inclusions load below.</p>
            </div>
            <div className="kp-well">
            <div className="flex flex-wrap gap-2">
              {templates.map(t => (
                <div
                  key={t.id}
                  className={`flex items-center gap-2 rounded-xl border bg-card px-3 py-2 transition-colors ${
 usedTemplate === t.id
 ? "border-foreground ring-2 ring-signal"
 : "border-border hover:border-foreground/50"
 }`}
                >
                  <button
                    type="button"
                    onClick={() => applyTemplate(t)}
                    className="text-left"
                  >
                    <div className="text-sm font-bold">{t.name}</div>
                    <div className="text-[13px] text-muted-foreground tabular-nums">
                      {t.city ? `${t.city} · ` : ""}{t.dayCount}{t.dayCount === 1 ? " day" : " days"}
                      {t.perPerson > 0 ? ` · ₦${t.perPerson.toLocaleString()}` : ""}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeTemplate(t)}
                    aria-label={`Delete the ${t.name} template`}
                    className="text-muted-foreground hover:text-destructive text-xs px-1 shrink-0"
                  ><X className="w-4 h-4" aria-hidden="true" /></button>
                </div>
              ))}
            </div>
            {usedTemplate && (
              <p className="kp-help mt-3">
                Loaded. Edit anything below; the template stays as it is.
              </p>
            )}
            </div>
          </div>
        )}

        {/* ── Trip identity ─────────────────────────────────────────────── */}
        <div className="kp-settings-row">
          <div>
            <h2 className="kp-h2">What travellers see</h2>
            <p className="kp-help">The name and line people read when you drop the link in a WhatsApp group.</p>
          </div>
          <div className="kp-well grid md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="trip-title" className="kp-label">
                Trip name *
              </label>
              <input
                id="trip-title"
                value={title}
                onChange={(e) => { setTitle(e.target.value); setErr(""); }}
                placeholder="Calabar Carnival Weekend"
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="trip-city" className="kp-label">
                City
              </label>
              <input
                id="trip-city"
                list="karije-city-suggestions"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Anywhere you run trips"
                maxLength={80}
                className={inputCls}
              />
              <datalist id="karije-city-suggestions">
                {CITY_SUGGESTIONS.map(c => <option key={c} value={c} />)}
              </datalist>
            </div>
            <div className="md:col-span-2">
              <label htmlFor="trip-summary" className="kp-label">
                One-line description
              </label>
              <input
                id="trip-summary"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Three days of carnival, food and the Marina."
                maxLength={240}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="trip-date" className="kp-label">
                Start date
              </label>
              <input
                id="trip-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>
        </div>

        {/* ── Price ─────────────────────────────────────────────────────── */}
        <div className="kp-settings-row">
          <div>
            <h2 className="kp-h2">Price</h2>
            <p className="kp-help">{feeSentence(feePercent)}</p>
            {priceNum > 0 && (
              <p className="mt-3 text-[15px]">
                Each traveller pays <b className="tabular-nums">{fmtNGN(priceNum)}</b>. Karije pays you <b className="tabular-nums">{fmtNGN(perTraveller)}</b> of it.
              </p>
            )}
          </div>
          <div className="kp-well grid md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="trip-price" className="kp-label">
                Price per person (₦) *
              </label>
              <input
                id="trip-price"
                type="number"
                inputMode="numeric"
                min={1}
                value={price}
                onChange={(e) => { setPrice(e.target.value); setErr(""); }}
                placeholder="650000"
                className={inputCls}
              />
              <p className="kp-help">
                What each traveller pays. It's fixed once anyone has paid.
              </p>
            </div>
            <div>
              <label htmlFor="trip-payby" className="kp-label">
                Pay by
              </label>
              <input
                id="trip-payby"
                type="date"
                value={payBy}
                onChange={(e) => { setPayBy(e.target.value); setErr(""); }}
                className={inputCls}
              />
              <p className="kp-help">
                The last day travellers can pay. Optional.
              </p>
            </div>
            <div className="md:col-span-2">
              <label htmlFor="trip-included" className="kp-label">
                What's included
              </label>
              <textarea
                id="trip-included"
                value={included}
                onChange={(e) => setIncluded(e.target.value)}
                rows={4}
                placeholder={"Return flights Lagos – Calabar\n3 nights hotel\nCarnival tickets"}
                className={inputCls}
              />
              <p className="kp-help">
                One item per line. Travellers see this list; they don't see your stop costs.
              </p>
            </div>
          </div>
        </div>

        {err && (
          <p role="alert" className="text-sm text-[#831c1e] bg-[#ffedea] rounded-xl px-4 py-3 mb-6">{err}</p>
        )}

        <div className="border-t border-border pt-7 mb-4">
          <h2 className="kp-h2">Days and stops</h2>
          <p className="kp-help">Add each day and what happens when. Stop costs are your own notes; travellers never see them.</p>
        </div>

        {/* ── The builder, shared with the squad flow ───────────────────── */}
        <BuildYourOwn
          city={builderCity}
          onSave={save}
          requireSignIn={false}
          allowCustomPlaces
          saveLabel="Create the trip →"
          seed={seed}
          agencyPrice={Math.max(0, Math.round(Number(price)) || 0)}
          extraFields={
            <>
              <label className="flex items-start gap-3 pb-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveAsTemplate}
                  onChange={(e) => setSaveAsTemplate(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-primary shrink-0"
                />
                <span className="text-xs font-jost font-light leading-relaxed">
                  <span className="text-foreground font-medium">Save as a template</span>
                  <span className="text-muted-foreground">
                    {" "}— keep this shape so your next run of it starts here.
                  </span>
                </span>
              </label>
              {saveAsTemplate && (
                <input
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  placeholder={title.trim() || "Template name"}
                  maxLength={120}
                  className="w-full border border-border bg-background px-3 py-2 text-xs font-jost focus:outline-none focus:ring-2 focus:ring-primary/30 placeholder:text-muted-foreground/60"
                />
              )}
            <label className="flex items-start gap-3 pb-1 cursor-pointer">
              <input
                type="checkbox"
                checked={listed}
                onChange={(e) => setListed(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-primary shrink-0"
              />
              <span className="text-xs font-jost font-light leading-relaxed">
                <span className="text-foreground font-medium">List on Karije</span>
                <span className="text-muted-foreground">
                  {" "}— show this trip in the Explore catalog under your agency name.
                  Leave it off and the trip lives only at its share link.
                </span>
              </span>
            </label>

            <Premium>
              <label className="flex items-start gap-3 pb-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={installmentsEnabled}
                  onChange={(e) => setInstallmentsEnabled(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-primary shrink-0"
                />
                <span className="text-xs font-jost font-light leading-relaxed">
                  <span className="text-foreground font-medium">Allow monthly payments</span>
                  <span className="text-muted-foreground">
                    {" "}— travellers can subscribe and pay their share off over several months
                    instead of all at once. Karije still holds every payment until the trip is
                    fully paid up.
                  </span>
                </span>
              </label>
            </Premium>
            {installmentsEnabled && (
              <div className="grid grid-cols-3 gap-3 pl-7 -mt-1 pb-1">
                <div>
                  <label htmlFor="inst-min-months" className="text-xs text-muted-foreground block mb-1">
                    Min. months
                  </label>
                  <input
                    id="inst-min-months" type="number" min={2} max={24}
                    value={installmentMinMonths}
                    onChange={(e) => setInstallmentMinMonths(e.target.value)}
                    className="w-full border border-border bg-background px-3 py-2 text-xs font-jost focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
                <div>
                  <label htmlFor="inst-max-months" className="text-xs text-muted-foreground block mb-1">
                    Max. months
                  </label>
                  <input
                    id="inst-max-months" type="number" min={2} max={24}
                    value={installmentMaxMonths}
                    onChange={(e) => setInstallmentMaxMonths(e.target.value)}
                    className="w-full border border-border bg-background px-3 py-2 text-xs font-jost focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
                <div>
                  <label htmlFor="inst-min-amount" className="text-xs text-muted-foreground block mb-1">
                    Min. ₦/month
                  </label>
                  <input
                    id="inst-min-amount" type="number" min={0} placeholder="No minimum"
                    value={installmentMinAmount}
                    onChange={(e) => setInstallmentMinAmount(e.target.value)}
                    className="w-full border border-border bg-background px-3 py-2 text-xs font-jost focus:outline-none focus:ring-2 focus:ring-primary/30 placeholder:text-muted-foreground/50"
                  />
                </div>
                <p className="col-span-3 text-xs text-muted-foreground -mt-1">
                  One month can't be split monthly, so the minimum is always at least 2 — and
                  a plan is never offered for longer than the time left before the trip.
                </p>
              </div>
            )}
            </>
          }
        />
      </div>
    </ProShell>
  );
}

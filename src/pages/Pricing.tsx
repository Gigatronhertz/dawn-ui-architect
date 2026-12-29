import { fromPrice } from "@/lib/experienceTypes";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Minus, Plus } from "lucide-react";
import { Nav } from "@/components/Nav";
import { SiteFooter } from "@/components/home/SiteFooter";
import { api } from "@/lib/api";
import { art } from "@/lib/community";
import { LAGOS_EXPERIENCES } from "@/data/experiences";
import { LAGOS_BEACH_PHOTO, OBUDU_PHOTO } from "@/lib/photos";
import { HILLTOP_GROUP_PHOTO, TARKWA_BAY_PHOTO } from "@/lib/organiserPhotos";
import { OrganiserCredits } from "@/components/OrganiserCredits";
import { useReveal } from "@/lib/reveal";

/**
 * /pricing — what Karije costs, shown rather than listed. The first screen
 * works out a real trip: pick one of Karije's trips, the days, the squad and
 * how you pay, and see each person's share. The rules behind every figure
 * here live in the backend (services/collection.js, aiCredits.js, ledger.js)
 * and the Terms. Organisers: free to list, no monthly fee; Karije keeps 2% of
 * what it collects when it pays them out.
 */

const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

type Trip = { id: string; name: string; location: string; perDay: number; maxDays: number; image: string | null };

const FAQ = [
  { q: "What counts as one AI plan?", a: "Each time the AI planner builds a new trip for you (a new place, new dates or a different squad) that's one plan. Changing a plan you already have is free." },
  { q: "Do monthly payments cost more?", a: "No. Your share is split into equal monthly payments, rounded up to the naira, and the last one lands before the trip. Trips we run can be paid over 2 to 6 months; organisers can allow up to 12." },
  { q: "Do travellers pay anything on top?", a: "No. On trips we run, the price is the price. On an organiser's trip you pay the organiser's price, nothing more; Karije keeps 2% of it (at most ₦30,000 a month per organiser) when it pays the organiser out." },
  { q: "What if I can't make the trip?", a: "Cancel at least 7 days before and you get everything back. Between 7 days and 48 hours before, you get half back. Later than that there's no refund, unless we resell your place." },
  { q: "How do we pay?", a: "Through Paystack: Nigerian cards, bank transfer, USSD and wallets. Each person pays from their own phone." },
  { q: "What does it cost to sell trips on Karije?", a: "Nothing to list and no monthly fee. When Karije pays you out, it keeps 2% of what it collected, and never more than ₦30,000 in a month: on 10 places at ₦150,000, that's ₦30,000 of ₦1,500,000, and you get ₦1,470,000." },
];

/** The live thing: a real Karije trip, worked out per person. */
function ShareCalculator({ trips, trip, setTrip }: { trips: Trip[]; trip: Trip; setTrip: (t: Trip) => void }) {
  const [days, setDays] = useState(Math.min(2, trip.maxDays));
  const [people, setPeople] = useState(6);
  const [monthly, setMonthly] = useState(false);
  const [months, setMonths] = useState(3);
  useEffect(() => { setDays((d) => Math.min(Math.max(1, d), trip.maxDays)); }, [trip]);

  const each = trip.perDay * days;
  const perMonth = Math.ceil(each / months);
  const step = (v: number, set: (n: number) => void, min: number, max: number, label: string, unit: string) => (
    <div className="pr-step">
      <span>{label}</span>
      <div>
        <button type="button" onClick={() => set(Math.max(min, v - 1))} disabled={v <= min} aria-label={`Fewer ${unit}`}><Minus className="w-4 h-4" /></button>
        <output aria-live="polite">{v}</output>
        <button type="button" onClick={() => set(Math.min(max, v + 1))} disabled={v >= max} aria-label={`More ${unit}`}><Plus className="w-4 h-4" /></button>
      </div>
    </div>
  );

  return (
    <div className="pr-calc" data-ui aria-label="Work out each person's share">
      <div className="pr-calc-pic">
        <img src={trip.image || TARKWA_BAY_PHOTO} alt={trip.name} loading="eager" onError={(e) => { if (!e.currentTarget.src.endsWith(TARKWA_BAY_PHOTO)) e.currentTarget.src = TARKWA_BAY_PHOTO; }} />
        <span><b>{trip.name}</b>{trip.location}</span>
      </div>
      <div className="pr-calc-body">
        <div className="pr-trips" role="radiogroup" aria-label="Trip">
          {trips.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={t.id === trip.id} onClick={() => setTrip(t)} className={t.id === trip.id ? "is-on" : ""}>{t.name}</button>
          ))}
        </div>
        <div className="pr-steps">
          {step(days, setDays, 1, trip.maxDays, "Days", "days")}
          {step(people, setPeople, 2, 30, "People", "people")}
        </div>
        <div className="pr-seg" role="radiogroup" aria-label="How each person pays">
          <button type="button" role="radio" aria-checked={!monthly} className={!monthly ? "is-on" : ""} onClick={() => setMonthly(false)}>In full</button>
          <button type="button" role="radio" aria-checked={monthly} className={monthly ? "is-on" : ""} onClick={() => setMonthly(true)}>Monthly</button>
        </div>
        {monthly && (
          <div className="pr-months" role="radiogroup" aria-label="Over how many months">
            {[2, 3, 4, 5, 6].map((m) => (
              <button key={m} type="button" role="radio" aria-checked={m === months} className={m === months ? "is-on" : ""} onClick={() => setMonths(m)}>{m} months</button>
            ))}
          </div>
        )}
        <div className="pr-result" aria-live="polite">
          <span>Each person pays</span>
          {monthly ? <b>{naira(perMonth)}<small> a month for {months} months</small></b> : <b>{naira(each)}</b>}
          <p>{people} people: {naira(each * people)} in total. Nothing on top.</p>
        </div>
        <Link to={`/start/explore?view=list&trip=${encodeURIComponent(trip.id)}`} className="kj-btn w-full">See this trip</Link>
      </div>
    </div>
  );
}

export default function Pricing() {
  const [trips, setTrips] = useState<Trip[]>(() => LAGOS_EXPERIENCES.slice(0, 4).map((e) => ({
    id: e.id, name: e.name, location: e.location, perDay: fromPrice(e), maxDays: Math.max(1, e.maxDays), image: art(e.imageId, 900, 600),
  })));
  const [trip, setTrip] = useState<Trip>(trips[0]);
  useReveal([trips.length]);

  useEffect(() => {
    document.title = "Pricing · Karije";
    api.getListings("Lagos").then((d) => {
      const live = (d.experiences ?? []).filter((e) => fromPrice(e) > 0).slice(0, 4).map((e) => ({
        id: e.id, name: e.name, location: e.location, perDay: fromPrice(e), maxDays: Math.max(1, e.maxDays), image: art(e.imageId, 900, 600),
      }));
      if (live.length) { setTrips(live); setTrip(live[0]); }
    }).catch(() => {});
  }, []);

  const example = useMemo(() => trip.perDay * Math.min(2, trip.maxDays), [trip]);

  return (
    <main className="home bg-background text-foreground">
      <Nav />

      {/* The answer, and a real trip worked out beside it */}
      <section className="hx pr-hero" aria-labelledby="h-top">
        <div className="hx-text">
          <h1 id="h-top" className="home-h1 home-load">Free to plan. Pay for your place.</h1>
          <p className="home-lead home-load">Joining a trip, planning with friends and paying your share cost nothing extra. Each person pays the trip's price for their own place, in full or monthly, and nothing on top.</p>
          <div className="flex flex-wrap items-center gap-3 mt-8 home-load">
            <Link to="/start" className="home-btn is-ink">Plan a trip</Link>
            <Link to="/pro" className="home-btn is-light">For organisers</Link>
          </div>
        </div>
        <ShareCalculator trips={trips} trip={trip} setTrip={setTrip} />
      </section>

      {/* What each thing costs */}
      <section className="home-wrap pr-sec" aria-labelledby="h-costs">
        <h2 data-rise id="h-costs" className="home-h2">What travellers pay</h2>
        <div className="pr-grid org-pr-grid">
          <article data-rise className="pr-field is-ink is-wide">
            <img src={LAGOS_BEACH_PHOTO} alt="Elegushi Beach, Lagos" loading="lazy" />
            <div>
              <h3>Trips we run</h3>
              <p className="pr-price">The trip's price</p>
              <p>Karije runs its own trips too, start to finish. What the trip page says is what each person pays, nothing on top, in full or monthly over 2 to 6 months.</p>
              <Link to="/start/explore?view=list&tab=trips" className="home-link">See trips we run</Link>
            </div>
          </article>
          <article data-rise className="pr-field is-card">
            <h3>Planning and joining</h3>
            <p className="pr-price">Free</p>
            <p>The map, building your own day out, Karije Connect (trip chats, open plans, who's free) and your first AI trip plan.</p>
            <Link to="/start/explore" className="home-link">Explore Lagos</Link>
          </article>
          <article data-rise className="pr-field is-yellow">
            <h3>AI trip plans</h3>
            <p className="pr-price">₦500 <small>for 3</small></p>
            <p>After your free one. A one-off payment, no subscription, and plans you've paid for never expire.</p>
            <Link to="/start/trip" className="home-link">Plan a trip with AI</Link>
          </article>
          <article data-rise className="pr-field is-card">
            <h3>Trips with friends</h3>
            <p className="pr-price">Free <small>or ₦1,000</small></p>
            <p>Plan together for free. Add reminders for ₦1,000 and Karije chases everyone for their share, or ask Karije to book it and we quote one price per person.</p>
            <Link to="/start" className="home-link">Start a trip</Link>
          </article>
        </div>
      </section>

      {/* What organisers pay: one band, photo to the edge */}
      <section className="org-pr-band" aria-labelledby="h-org">
        <div className="org-pr-band-text">
          <h2 data-rise id="h-org" className="org-h2">Organisers pay 2% when they sell, capped at ₦30,000 a month</h2>
          <p data-rise className="home-p">Free to list, no monthly fee. A trip page under your name, pay small small for your travellers, discount codes, sign-up questions, a flyer with a QR code, the group chat and payouts to your bank. Travellers pay your price, nothing on top.</p>
          <dl data-rise className="org-pr-eg">
            <div><dt>10 places at ₦150,000</dt><dd>₦1,500,000</dd></div>
            <div><dt>Karije keeps 2%</dt><dd>₦30,000</dd></div>
            <div className="is-you"><dt>You get</dt><dd>₦1,470,000</dd></div>
          </dl>
          <div data-rise className="flex flex-wrap items-center gap-x-6 gap-y-3 mt-8">
            <Link to="/pro" className="home-btn is-ink">Karije for organisers</Link>
            <Link to="/pro/setup" className="org-link">List a trip free</Link>
          </div>
        </div>
        <img src={HILLTOP_GROUP_PHOTO} alt="A group gathered on a hilltop in Nigeria, listening to their guide" loading="lazy" />
      </section>

      {/* Where the money goes, using the trip picked above */}
      <section className="pr-money kj-dark" aria-labelledby="h-money">
        <div className="home-wrap">
          <h2 data-rise id="h-money" className="home-h2">Where your money goes</h2>
          <p data-rise className="home-p">Take {trip.name}: {naira(example)} each for {Math.min(2, trip.maxDays)} day{Math.min(2, trip.maxDays) === 1 ? "" : "s"}.</p>
          <ol className="pr-flow">
            <li data-rise><b>{naira(example)}</b><span>You pay your own place from your phone, by card, transfer or USSD.</span></li>
            <li data-rise><b>Held</b><span>Karije holds it for the trip and keeps a record of every payment.</span></li>
            <li data-rise><b>{naira(example)}</b><span>On trips we run, all of it pays for the trip. On an organiser's trip, Karije pays the organiser and keeps 2%; you never pay more than the price.</span></li>
          </ol>
          <div className="pr-refunds" data-rise>
            <h3>If you can't make it</h3>
            <ul>
              <li><b>7 days or more before</b><span>Everything back</span></li>
              <li><b>7 days to 48 hours before</b><span>Half back</span></li>
              <li><b>Less than 48 hours</b><span>Nothing back, unless we resell your place</span></li>
            </ul>
          </div>
        </div>
      </section>

      {/* Side by side */}
      <section className="home-wrap pr-sec" aria-labelledby="h-table">
        <h2 data-rise id="h-table" className="home-h2">Side by side</h2>
        <div className="pr-table" data-rise>
          <table>
            <thead>
              <tr><th scope="col">You get</th><th scope="col">Free</th><th scope="col">AI plans</th><th scope="col">Trips we run</th><th scope="col">Organisers</th></tr>
            </thead>
            <tbody>
              {([
                ["What it costs", "₦0", "₦500 for 3", "The trip's price", "2%, max ₦30,000 a month"],
                ["AI trip plans", "1", "3 for ₦500", "", ""],
                ["The map and Karije Connect", true, true, true, true],
                ["Each person pays their own share", false, "If Karije books it", true, true],
                ["Pay monthly", false, "If Karije books it", "2–6 months", "Up to 12"],
                ["Payment reminders", "₦1,000 a trip", "₦1,000 a trip", true, true],
                ["Hotels and transport booked for you", false, "If Karije books it", true, false],
                ["Sell your own trips, under your name", false, false, false, true],
                ["Discount codes, sign-up questions, flyer", false, false, false, true],
                ["Payouts to your bank", false, false, false, true],
              ] as (string | boolean)[][]).map(([label, ...cells]) => (
                <tr key={label as string}>
                  <th scope="row">{label}</th>
                  {cells.map((c, i) => (
                    <td key={i}>{c === true ? <Check className="w-5 h-5 mx-auto" aria-label="Included" /> : c === false || c === "" ? <span className="sr-only">Not included</span> : c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Questions */}
      <section className="org-faq org-pr-faq" aria-labelledby="h-faq">
        <div className="org-faq-head"><h2 id="h-faq" className="org-h2 home-wrap">Questions people ask</h2></div>
        {FAQ.map((f) => (
          <div key={f.q} className="org-faq-band">
            <div className="home-wrap org-faq-grid">
              <h3 data-rise>{f.q}</h3>
              <p data-rise>{f.a}</p>
            </div>
          </div>
        ))}
      </section>

      <section className="home-wrap home-cta" aria-labelledby="h-cta">
        <div>
          <h2 data-rise id="h-cta" className="home-h2">Your first plan is free</h2>
          <p data-rise className="home-p">Tell the AI where the squad wants to go and what each person can spend. You'll have a trip in under a minute, with real places and prices.</p>
          <Link data-rise to="/start/trip" className="home-btn mt-6">Plan a trip</Link>
        </div>
        <img data-rise src={OBUDU_PHOTO} alt="The Obudu Mountains, Cross River" className="home-pic home-cta-pic" width={1600} height={1067} loading="lazy" />
      </section>

      <OrganiserCredits srcs={[HILLTOP_GROUP_PHOTO, TARKWA_BAY_PHOTO]} />
      <SiteFooter />
    </main>
  );
}

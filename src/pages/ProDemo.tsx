import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, Check, Minus, Plus } from "lucide-react";
import { Nav } from "@/components/Nav";
import { SiteFooter } from "@/components/home/SiteFooter";
import { OrganiserCredits } from "@/components/OrganiserCredits";
import { CARNIVAL_PHOTO, HERO_PHOTO, LAGOS_BEACH_PHOTO, LAGOS_SKYLINE_PHOTO, OBUDU_PHOTO } from "@/lib/photos";
import {
  CANOPY_WALK_PHOTO, HILLTOP_GROUP_PHOTO, IDANRE_SUMMIT_PHOTO, OLUMO_ROCK_PHOTO, TARKWA_BAY_PHOTO, WATERFALL_GROUP_PHOTO,
} from "@/lib/organiserPhotos";
import { useReveal } from "@/lib/reveal";

/**
 * /pro — Karije for organisers. Anyone who runs group trips (travel clubs,
 * hiking groups, promoters, church, school and office trips, small agencies)
 * sells them through Karije: a trip page, payment in full or small small,
 * reminders, a dashboard and payouts. Free to list, no monthly fee; Karije
 * keeps 2% of what it collects when it pays the organiser out.
 */

const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const FEE = 0.02;
const SIGNUP = "/pro/setup";
const LOGIN = "/pro/login";

/* ── How it works: four stages, dark to light ───────────────────────────── */
const STAGES = [
  {
    name: "Post the trip",
    text: "Dates, price, what's included, your photos and your logo. Ask what you need at sign-up, like allergies or T-shirt size. Share the link straight away; it goes on sale on Karije once we've verified the trip.",
    pic: CANOPY_WALK_PHOTO, alt: "The canopy walk at the Lekki Conservation Centre, Lagos",
  },
  {
    name: "Share the link",
    text: "Drop it in your WhatsApp groups and your Instagram bio, or print the flyer: its QR code opens the trip page. Add a discount code for early birds or your regulars.",
    pic: OLUMO_ROCK_PHOTO, alt: "Visitors at Olumo Rock, Abeokuta",
  },
  {
    name: "They pay small small",
    text: "Each person pays for their own place, in full or monthly, and every plan finishes before the trip. Karije sends the reminders and holds the money until the trip.",
    pic: LAGOS_BEACH_PHOTO, alt: "Elegushi Beach, Lagos, at sunset",
  },
  {
    name: "You get paid",
    text: "Watch who has paid on your dashboard, talk to everyone in the trip's group chat, and get the money in your bank account, less 2%.",
    pic: IDANRE_SUMMIT_PHOTO, alt: "A man celebrating on top of Idanre Hills, Ondo",
  },
];

function Stages() {
  const [open, setOpen] = useState(0);
  return (
    <div className="org-acc">
      {STAGES.map((s, i) => {
        const on = i === open;
        return (
          <div key={s.name} className={`org-acc-panel is-t${i}${on ? " is-open" : ""}`}>
            <h3>
              <button type="button" aria-expanded={on} aria-controls={`stage-${i}`} onClick={() => setOpen(i)} onMouseEnter={() => window.matchMedia("(hover: hover) and (min-width: 1024px)").matches && setOpen(i)}>
                {s.name}
              </button>
            </h3>
            <div id={`stage-${i}`} className="org-acc-body" hidden={!on}>
              <p>{s.text}</p>
              <img src={s.pic} alt={s.alt} loading="lazy" />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ── The product fragment: an organiser's trip, and what travellers see ─── */
const PRICE = 150000;
type Row = { name: string; hue: number; status: "paid" | "monthly" | "held"; note: string; paid: number };
const ROWS: Row[] = [
  { name: "Ada", hue: 280, status: "paid", note: "Paid in full", paid: 150000 },
  { name: "Bola", hue: 140, status: "monthly", note: "Small small · 2 of 3 paid", paid: 100000 },
  { name: "Chidi", hue: 25, status: "held", note: "Next payment due Friday", paid: 50000 },
  { name: "Dami", hue: 200, status: "paid", note: "Paid in full", paid: 150000 },
  { name: "Efe", hue: 330, status: "monthly", note: "Small small · 1 of 3 paid", paid: 50000 },
];

const Dot = ({ name, hue }: { name: string; hue: number }) => (
  <span className="pro-dot" style={{ background: `hsl(${hue} 60% 72%)` }} aria-hidden="true">{name[0]}</span>
);

function TripPreview() {
  const [view, setView] = useState<"organiser" | "traveller">("organiser");
  const [reminded, setReminded] = useState(false);
  const collected = ROWS.reduce((a, r) => a + r.paid, 0);
  const target = PRICE * 10;
  return (
    <div className="pro-preview org-preview" data-ui>
      <div className="pro-tabs" role="tablist" aria-label="Whose view">
        <button type="button" role="tab" aria-selected={view === "organiser"} className={view === "organiser" ? "is-on" : ""} onClick={() => setView("organiser")}>Your dashboard</button>
        <button type="button" role="tab" aria-selected={view === "traveller"} className={view === "traveller" ? "is-on" : ""} onClick={() => setView("traveller")}>Your trip page</button>
      </div>
      {view === "organiser" ? (
        <div className="pro-dash" role="tabpanel" aria-label="Your dashboard">
          <div className="pro-dash-head">
            <div><b>Tarkwa Bay weekend</b><span>Sat 14 Feb · {naira(PRICE)} each · 10 places</span></div>
            <span className="pro-example">Example</span>
          </div>
          <div className="pro-collected">
            <div className="flex items-end justify-between gap-3"><span>Collected so far</span><b>{naira(collected)} <small>of {naira(target)}</small></b></div>
            <span className="pro-bar"><i style={{ width: `${(collected / target) * 100}%` }} /></span>
          </div>
          <ul className="pro-rows">
            {ROWS.map((r) => (
              <li key={r.name}>
                <Dot name={r.name} hue={r.hue} />
                <span className="min-w-0 flex-1"><b>{r.name}</b><small>{r.status === "held" && reminded ? "Reminder sent just now" : r.note}</small></span>
                {r.status === "held" ? (
                  <button type="button" onClick={() => setReminded(true)} disabled={reminded} className="pro-remind">
                    {reminded ? <Check className="w-4 h-4" /> : <Bell className="w-4 h-4" />}{reminded ? "Sent" : "Remind"}
                  </button>
                ) : (
                  <span className={`pro-amt${r.status === "paid" ? " is-paid" : ""}`}>{naira(r.paid)}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="pro-page" role="tabpanel" aria-label="Your trip page">
          <div className="pro-page-pic">
            <img src={TARKWA_BAY_PHOTO} alt="Tarkwa Bay beach, Lagos" loading="lazy" />
            <span><b>Tarkwa Bay weekend</b>by your club, on Karije</span>
          </div>
          <div className="pro-page-body">
            <div className="flex items-end justify-between gap-3">
              <div><b className="pro-page-price">{naira(PRICE)}</b><small>each · 2 days, boat and camping</small></div>
              <span className="pro-example">Example</span>
            </div>
            <span className="kj-btn w-full">Pay in full</span>
            <span className="pro-page-monthly">Or pay small small: {naira(PRICE / 3)} a month for 3 months</span>
            <p>6 of 10 places taken. Each person pays for their own place.</p>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── What you get: the heading holds while the blocks pass ──────────────── */
const GETS: { title: string; lines: string[]; pic: string; alt: string }[] = [
  {
    title: "A trip page that sells",
    lines: ["Your name, logo and photos", "Price, dates and what's included", "Sign-up questions: allergies, T-shirt size, anything", "Discount codes for early birds and regulars", "One link for WhatsApp and Instagram"],
    pic: TARKWA_BAY_PHOTO, alt: "Tarkwa Bay beach, Lagos, with Eko Atlantic behind",
  },
  {
    title: "Pay small small, handled",
    lines: ["In full or monthly, you decide per trip", "Every plan finishes before the trip", "Karije sends the payment reminders", "Karije holds the money until the trip"],
    pic: OBUDU_PHOTO, alt: "The Obudu Mountains, Cross River",
  },
  {
    title: "Your group, in one place",
    lines: ["A dashboard of who has paid and who hasn't", "The trip's own group chat", "A printable flyer with a QR code", "Every payment recorded as it lands"],
    pic: CARNIVAL_PHOTO, alt: "Dancers at the Calabar Carnival, Cross River",
  },
  {
    title: "Paid to your bank",
    lines: ["Payouts to your Nigerian bank account", "Karije keeps 2%, never more than ₦30,000 a month", "Nothing to list, no monthly fee", "Travellers pay your price, nothing on top"],
    pic: HERO_PHOTO, alt: "The view across Idanre Hills, Ondo",
  },
];

/* ── The live thing: what you'd get for your own trip ───────────────────── */
function Payout() {
  const [people, setPeople] = useState(10);
  const [price, setPrice] = useState(150000);
  const collected = people * price;
  const fee = Math.round(collected * FEE);
  return (
    <div className="org-calc" data-ui aria-label="Work out your payout">
      <div className="org-calc-in">
        <div className="org-calc-row">
          <label htmlFor="org-price">Price per person</label>
          <output htmlFor="org-price">{naira(price)}</output>
        </div>
        <input id="org-price" type="range" className="kj-range" min={10000} max={1000000} step={5000} value={price}
          onChange={(e) => setPrice(Number(e.target.value))} aria-valuetext={naira(price)}
          style={{ "--pct": `${((price - 10000) / 990000) * 100}%` } as React.CSSProperties} />
        <div className="org-calc-row org-calc-people">
          <span id="org-people">People on the trip</span>
          <div role="group" aria-labelledby="org-people">
            <button type="button" onClick={() => setPeople((p) => Math.max(1, p - 1))} disabled={people <= 1} aria-label="One fewer person"><Minus className="w-4 h-4" /></button>
            <output aria-live="polite">{people}</output>
            <button type="button" onClick={() => setPeople((p) => Math.min(200, p + 1))} disabled={people >= 200} aria-label="One more person"><Plus className="w-4 h-4" /></button>
          </div>
        </div>
      </div>
      <dl className="org-calc-out" aria-live="polite">
        <div><dt>Karije collects</dt><dd>{naira(collected)}</dd></div>
        <div><dt>Karije keeps 2%</dt><dd>{naira(fee)}</dd></div>
        <div className="is-you"><dt>You get</dt><dd>{naira(collected - fee)}</dd></div>
      </dl>
    </div>
  );
}

const FAQ = [
  { q: "When do I get paid?", a: "Karije releases your payout to the bank account you add once the trip is full and paid, or on the schedule agreed for your trip. You can see every payment on your dashboard as it lands." },
  { q: "What if someone stops paying monthly?", a: "Karije reminds them before each payment is due. If they still miss it, their place is released so someone else can take it, and what they've already paid is handled under your trip's terms." },
  { q: "Do travellers pay extra?", a: "No. They pay the price you set, nothing on top. Karije's 2% comes out of your payout, not their pocket, and it never goes above ₦30,000 in a month." },
  { q: "Is there a monthly fee?", a: "No. Listing is free and there's no subscription or setup fee. Karije only earns when you sell." },
  { q: "When does my trip go on sale?", a: "Once Karije has verified it, travellers can find and book it on Karije. Before that you can already share its link with your own people." },
  { q: "Who is it for?", a: "Anyone who runs group trips: Instagram travel clubs, hiking groups, event promoters, church, school and office trips, and small agencies." },
];

const ProDemo = () => {
  useReveal([]);
  useEffect(() => { document.title = "Karije for organisers · Sell your trips"; }, []);

  return (
    <main className="home bg-background text-foreground">
      <Nav />

      {/* The deal, on a field of yellow, beside a group on a hill */}
      <section className="hx org-hero" aria-labelledby="h-top">
        <div className="org-hero-text">
          <h1 id="h-top" className="org-h1 home-load"><span>Sell the trip.</span> <span>We'll collect.</span></h1>
          <p className="home-lead org-lead home-load">Karije for organisers: a page for your trip, people pay in full or small small, and the money lands in your bank. <b>Free to list, 2% when you sell.</b></p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4 mt-8 home-load">
            <Link to={SIGNUP} className="home-btn is-ink">List your trip free</Link>
            <Link to={LOGIN} className="org-link">Organiser log in</Link>
          </div>
        </div>
        <figure className="org-hero-pic home-load">
          <div className="org-hero-frame"><img src={WATERFALL_GROUP_PHOTO} alt="A crowd laughing under the Erin-Ijesha waterfall, Osun" width={1600} height={1200} /></div>
          <div className="org-ping" data-ui aria-label="Example: payments coming in">
            <p><b>Bola paid {naira(50000)}</b><span>Tarkwa Bay weekend · 2 of 3</span></p>
            <p><b>Ada paid in full</b><span>{naira(150000)} · 6 of 10 places paid</span></p>
          </div>
        </figure>
      </section>

      {/* From post to payout */}
      <section id="how" className="home-wrap org-sec" aria-labelledby="h-how">
        <div className="org-intro">
          <h2 data-rise id="h-how" className="org-h2">From post to payout</h2>
          <p data-rise className="home-p">You run the trip. Karije runs the money: the page, the payments, the reminders and the payout, for Instagram travel clubs, hiking groups, promoters, church, school and office trips, and small agencies.</p>
        </div>
        <div data-rise><Stages /></div>
      </section>

      {/* What you get */}
      <section className="org-get" aria-labelledby="h-get">
        <div className="home-wrap org-get-grid">
          <div className="org-get-side">
            <h2 data-rise id="h-get" className="org-h2 org-get-head">What you get</h2>
            <p data-rise className="home-p">Your dashboard and your trip page, side by side. Tap through them.</p>
            <div data-rise className="org-get-ui"><TripPreview /></div>
          </div>
          <div className="org-get-list">
            {GETS.map((g, i) => (
              <article key={g.title} className={`org-get-block${i % 2 ? " is-flip" : ""}`}>
                <h3 data-rise>{g.title}</h3>
                <div className="org-get-row">
                  <img data-rise src={g.pic} alt={g.alt} loading="lazy" />
                  <ul data-rise>{g.lines.map((l) => <li key={l}><Check className="w-5 h-5 shrink-0" aria-hidden="true" />{l}</li>)}</ul>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* The fee, worked out */}
      <section className="org-fee" aria-labelledby="h-fee">
        <div className="home-wrap org-fee-grid">
          <div>
            <h2 data-rise id="h-fee" className="org-h2">Free to list. 2% when you sell.</h2>
            <p data-rise className="home-p">No subscription and no setup fee. When Karije pays you out, it keeps 2% of what it collected for your trip, and never more than ₦30,000 in a month across all your trips. Your travellers pay the price you set, nothing on top.</p>
            <ul data-rise className="org-fee-facts">
              <li><b>₦0</b><span>to list a trip</span></li>
              <li><b>₦0</b><span>a month</span></li>
              <li><b>2%</b><span>of each payout, max ₦30,000 a month</span></li>
            </ul>
            <p data-rise className="org-fee-eg">Ten people at {naira(150000)} each: Karije collects {naira(1500000)}, keeps {naira(30000)}, and you get {naira(1470000)}.</p>
          </div>
          <div data-rise><Payout /></div>
        </div>
      </section>

      {/* Questions, one band each */}
      <section className="org-faq" aria-labelledby="h-faq">
        <div className="org-faq-head"><h2 id="h-faq" className="org-h2 home-wrap">Questions organisers ask</h2></div>
        {FAQ.map((f) => (
          <div key={f.q} className="org-faq-band">
            <div className="home-wrap org-faq-grid">
              <h3 data-rise>{f.q}</h3>
              <p data-rise>{f.a}</p>
            </div>
          </div>
        ))}
      </section>

      {/* The close, over a group on a hill */}
      <section className="org-end" aria-labelledby="h-end">
        <img className="org-end-media" src={HILLTOP_GROUP_PHOTO} alt="" loading="lazy" />
        <div className="org-end-in home-wrap">
          <h2 data-rise id="h-end" className="org-end-h">Got a trip coming up?</h2>
          <div data-rise className="org-end-act">
            <Link to={SIGNUP} className="home-btn">List your trip free</Link>
            <span>or</span>
            <Link to={LOGIN} className="home-btn is-light">Log in</Link>
          </div>
          <p data-rise className="org-end-note">Set-up takes a few minutes. Share the link today; Karije verifies the trip, then it's on sale to everyone.</p>
        </div>
      </section>

      <section className="home-wrap org-also" aria-labelledby="h-also">
        <div>
          <h2 data-rise id="h-also" className="org-h2">Going, not organising?</h2>
          <p data-rise className="home-p">Browse trips run by verified organisers, or join one of the trips Karije runs itself. Joining and paying your share is free.</p>
          <div data-rise className="flex flex-wrap items-center gap-x-6 gap-y-3 mt-6">
            <Link to="/trips/organisers" className="home-btn">See organisers' trips</Link>
            <Link to="/start/explore?view=list&tab=trips" className="home-link">Trips we run</Link>
          </div>
        </div>
        <img data-rise src={LAGOS_SKYLINE_PHOTO} alt="Lagos Island skyline across the marina" loading="lazy" />
      </section>

      <OrganiserCredits srcs={[HILLTOP_GROUP_PHOTO, CANOPY_WALK_PHOTO, OLUMO_ROCK_PHOTO, WATERFALL_GROUP_PHOTO, IDANRE_SUMMIT_PHOTO, TARKWA_BAY_PHOTO]} />
      <SiteFooter />
    </main>
  );
};

export default ProDemo;

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, Check, Plus } from "lucide-react";
import { Nav } from "@/components/Nav";
import { SiteFooter } from "@/components/home/SiteFooter";
import { WalkthroughRow } from "@/components/home/Explainers";
import { BADAGRY_CLIP, BADAGRY_POSTER, HERO_PHOTO, LAGOS_BEACH_PHOTO, LAGOS_SKYLINE_PHOTO } from "@/lib/photos";
import { PREMIUM_LOCKED } from "@/lib/premium";
import { useReveal } from "@/lib/reveal";

/**
 * /pro — Karije Pro for travel agencies, shown rather than described. The
 * first screen is the agency's own view of a trip (sample data), with a
 * switch to the page its travellers see. Facts: ₦10,000 a month
 * (subscriptionBilling.js), no cut of what's collected (ledger.js), monthly
 * payments over 2–12 months (collection.js), verification and the supplier
 * agreement (Terms, section 9).
 */

const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const PRICE = 35000;

type Row = { name: string; hue: number; status: "paid" | "monthly" | "held"; note: string; paid: number };
const ROWS: Row[] = [
  { name: "Ada", hue: 280, status: "paid", note: "Paid in full", paid: 35000 },
  { name: "Bola", hue: 140, status: "monthly", note: "Monthly · 2 of 3 paid", paid: 23334 },
  { name: "Chidi", hue: 25, status: "held", note: "Place held until Friday", paid: 0 },
  { name: "Dami", hue: 200, status: "paid", note: "Paid in full", paid: 35000 },
  { name: "Efe", hue: 330, status: "monthly", note: "Monthly · 1 of 2 paid", paid: 17500 },
];

const FAQ = [
  { q: "How do we get paid?", a: "Karije sells your trip to travellers and pays your agency for it under our supplier agreement, to the business bank account you give us. Every payment and payout is in your books." },
  { q: "Do travellers pay anything on top?", a: "No. They pay the price you set for each place. Karije takes no cut of what you collect; you pay the monthly subscription instead." },
  { q: "Can travellers pay monthly?", a: "If you switch it on for a trip. You choose between 2 and 12 months and a smallest payment, and every plan finishes before the trip." },
  { q: "When do my trips go on sale?", a: "Once we've verified your agency. You can set up and build trips before that, so you're ready when we do." },
  { q: "Is there a contract?", a: "No. Pro is billed month to month. Cancel any time and it ends at the end of the month you've paid for." },
];

const Dot = ({ name, hue }: { name: string; hue: number }) => (
  <span className="pro-dot" style={{ background: `hsl(${hue} 60% 72%)` }} aria-hidden="true">{name[0]}</span>
);

/** The live thing: an agency's trip as they see it, and as their travellers do. */
function TripPreview() {
  const [view, setView] = useState<"agency" | "traveller">("agency");
  const [reminded, setReminded] = useState(false);
  const collected = ROWS.reduce((a, r) => a + r.paid, 0);
  const target = PRICE * 12;
  return (
    <div className="pro-preview" data-ui>
      <div className="pro-tabs" role="tablist" aria-label="Whose view">
        <button type="button" role="tab" aria-selected={view === "agency"} className={view === "agency" ? "is-on" : ""} onClick={() => setView("agency")}>Your dashboard</button>
        <button type="button" role="tab" aria-selected={view === "traveller"} className={view === "traveller" ? "is-on" : ""} onClick={() => setView("traveller")}>What travellers see</button>
      </div>

      {view === "agency" ? (
        <div className="pro-dash" role="tabpanel" aria-label="Your dashboard">
          <div className="pro-dash-head">
            <div><b>Tarkwa weekend</b><span>Sat 14 Feb · {naira(PRICE)} each · 12 places</span></div>
            <span className="pro-example">Example</span>
          </div>
          <div className="pro-collected">
            <div className="flex items-end justify-between gap-3"><span>Collected</span><b>{naira(collected)} <small>of {naira(target)}</small></b></div>
            <span className="pro-bar"><i style={{ width: `${(collected / target) * 100}%` }} /></span>
          </div>
          <ul className="pro-rows">
            {ROWS.map((r) => (
              <li key={r.name}>
                <Dot name={r.name} hue={r.hue} />
                <span className="min-w-0 flex-1"><b>{r.name}</b><small>{r.name === "Chidi" && reminded ? "Reminder sent just now" : r.note}</small></span>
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
        <div className="pro-page" role="tabpanel" aria-label="What travellers see">
          <div className="pro-page-pic">
            <img src={LAGOS_BEACH_PHOTO} alt="Elegushi Beach, Lagos" />
            <span><b>Tarkwa weekend</b>by Sunrise Tours</span>
          </div>
          <div className="pro-page-body">
            <div className="flex items-end justify-between gap-3">
              <div><b className="pro-page-price">{naira(PRICE)}</b><small>each · 2 days, boat and camping</small></div>
              <span className="pro-example">Example</span>
            </div>
            <span className="kj-btn w-full">Pay in full</span>
            <span className="pro-page-monthly">Or pay monthly, from {naira(Math.ceil(PRICE / 3))} a month</span>
            <p>7 of 12 places taken. Each person pays for their own place.</p>
          </div>
        </div>
      )}
    </div>
  );
}

const ProDemo = () => {
  useReveal([]);
  useEffect(() => { document.title = "Karije Pro · For travel agencies"; }, []);
  // The Badagry clip plays only while it's on screen, and never for reduced motion.
  const clip = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = clip.current;
    if (!v || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) v.play().catch(() => {}); else v.pause(); }, { threshold: 0.4 });
    io.observe(v);
    return () => io.disconnect();
  }, []);

  return (
    <main className="home bg-background text-foreground">
      <Nav />

      <section className="hx pro-hero" aria-labelledby="h-top">
        <div className="hx-text">
          <h1 id="h-top" className="home-h1 home-load">Stop chasing payments</h1>
          <p className="home-lead home-load">Put your trips on Karije. Travellers book and pay for their own place, in full or monthly, and Karije sends the reminders. ₦10,000 a month, and no cut of what you collect.</p>
          <div className="flex flex-wrap items-center gap-3 mt-8 home-load">
            <Link to="/pro/login?mode=signup" className="home-btn">Start Karije Pro</Link>
            <a href="#how" className="home-btn is-light">How it works</a>
          </div>
          <p className="pro-login home-load">Already on Pro? <Link to="/pro/login">Log in</Link></p>
        </div>
        <TripPreview />
      </section>

      <section id="how" className="home-wrap hw" aria-labelledby="h-how">
        <h2 data-rise id="h-how" className="home-h2 hw-title">How it works</h2>
        <WalkthroughRow id="pro" title="From posting to getting paid" cta="Start Karije Pro" to="/pro/login?mode=signup" flip={false}
          text="Everything after you post the trip, Karije does with you: the page, the payments, the reminders and the books." />
      </section>

      <section className="pro-get" aria-labelledby="h-get">
        <div className="home-wrap pro-get-grid">
          <img data-rise src={LAGOS_SKYLINE_PHOTO} alt="Lagos Island skyline across the marina" loading="lazy" />
          <div>
            <h2 data-rise id="h-get" className="home-h2">What you get</h2>
            <dl className="pro-list">
              {[
                ["Your trips on the Karije map", "Listed in Explore under your agency's name, next to Karije's own trips and the city's plans."],
                ["A page for every trip", "Your name, your price, your photos. Share its link on WhatsApp, Instagram or anywhere."],
                ["Monthly payments", "Let travellers pay over 2 to 12 months, with a smallest payment you choose."],
                ["Reminders, handled", "Karije chases anyone behind on their payments, so you never have to."],
                ["Bookkeeping, built in", "Every payment and payout recorded as it happens. Export it any time."],
                ["AI trip plans, free", "Draft a new itinerary in a minute, then make it your own."],
              ].map(([t, d]) => (
                <div key={t} data-rise><dt>{t}</dt><dd>{d}</dd></div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <section className="home-wrap pro-price-sec" aria-labelledby="h-price">
        <div className="pro-price">
          <div className="pro-price-text">
            <h2 data-rise id="h-price" className="home-h2">₦10,000 a month</h2>
            <p data-rise className="home-p">One price for every trip you run, and no cut of what your travellers pay.</p>
            <ul data-rise>
              {["Unlimited trips", "Monthly payments for travellers", "Listed on Karije Explore", "Reminders and chase-ups", "Bookkeeping", "Free AI trip plans"].map((f) => (
                <li key={f}><Check className="w-5 h-5 shrink-0" aria-hidden="true" />{f}</li>
              ))}
            </ul>
            <Link data-rise to="/pro/login?mode=signup" className="home-btn is-ink mt-8">Start Karije Pro</Link>
            <p data-rise className="pro-price-note">{PREMIUM_LOCKED ? "Free while we're in beta, no card needed." : "Set up and build trips for free; billing starts when you add your card. Your trips go on sale once we've verified your agency."}</p>
          </div>
          <img data-rise src={HERO_PHOTO} alt="Idanre Hills, Ondo" loading="lazy" />
        </div>
      </section>

      <section className="home-wrap pr-sec" aria-labelledby="h-faq">
        <h2 data-rise id="h-faq" className="home-h2">Questions agencies ask</h2>
        <div className="pr-faq">
          {FAQ.map((f) => (
            <details key={f.q} data-rise>
              <summary>{f.q}<Plus className="w-5 h-5 shrink-0" aria-hidden="true" /></summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="home-wrap home-cta pro-end" aria-labelledby="h-end">
        <div>
          <h2 data-rise id="h-end" className="home-h2">Put your next trip on Karije</h2>
          <p data-rise className="home-p">Set up your agency, build the trip and share its link. You'll see every payment as it lands.</p>
          <div data-rise className="flex flex-wrap items-center gap-3 mt-6">
            <Link to="/pro/login?mode=signup" className="home-btn">Start Karije Pro</Link>
            <Link to="/pricing" className="home-link">All of Karije's prices</Link>
          </div>
        </div>
        <video ref={clip} data-rise className="home-pic home-cta-pic" src={BADAGRY_CLIP} poster={BADAGRY_POSTER} muted loop playsInline preload="none" aria-label="The First Storey Building in Badagry" />
      </section>

      <SiteFooter />
    </main>
  );
};

export default ProDemo;

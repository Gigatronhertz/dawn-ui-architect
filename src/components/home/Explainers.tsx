import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Face, seedFace, type FaceConfig } from "@/components/city/Face";
import { Person } from "@/components/city/Person";
import { FREEDOM_PARK_PHOTO, LAGOS_SKYLINE_PHOTO, ELEGUSHI_RIDE_PHOTO, SURF_PHOTO } from "@/lib/photos";

/**
 * Short looping stories for the homepage, one per promise, each ending on
 * its payoff: the weekend you'd go on, the group all paid and the trip on,
 * the organiser's money in the bank. They're the app's own screens built in
 * code (no video files): sharp at any size, light to load, they play only
 * while on screen, and rest on their last, most telling frame for anyone who
 * prefers less motion.
 *
 * Names and prices in them are examples; the sums add up.
 */

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Steps through a little timeline while the element is on screen or under the
 * pointer, then starts over. `jump` moves to a step and plays on from there.
 * With reduced motion it rests on the last frame and only moves when asked.
 */
export function useLoop(times: number[]) {
  const ref = useRef<HTMLElement>(null);
  const last = times.length;
  const [step, setStep] = useState(0);
  const [seen, setSeen] = useState(false);
  const [hover, setHover] = useState(false);
  const [still, setStill] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced()) { setStill(true); setStep(last); return; }
    const enter = () => setHover(true), leave = () => setHover(false);
    el.addEventListener("pointerenter", enter); el.addEventListener("pointerleave", leave);
    let io: IntersectionObserver | null = null;
    if ("IntersectionObserver" in window) { io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.2 }); io.observe(el); }
    else setSeen(true);
    return () => { io?.disconnect(); el.removeEventListener("pointerenter", enter); el.removeEventListener("pointerleave", leave); };
  }, [last]);
  const playing = (seen || hover) && !still;
  useEffect(() => {
    if (!playing) return;
    const wait = step >= last ? 3200 : times[step];
    const t = setTimeout(() => setStep((s) => (s >= last ? 0 : s + 1)), wait);
    return () => clearTimeout(t);
  }, [playing, step, last, times]);
  return { ref, step, still, jump: setStep, playing };
}

/** Text that types itself out while `go` is true. */
function useTyped(text: string, go: boolean, full: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (full) { setN(text.length); return; }
    if (!go) { setN(0); return; }
    const t = setInterval(() => setN((k) => (k >= text.length ? k : k + 1)), 45);
    return () => clearInterval(t);
  }, [go, full, text]);
  return text.slice(0, n);
}

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** A phone frame. The screen is an interface fragment, not page copy. */
function Phone({ children, dark = false, label }: { children: ReactNode; dark?: boolean; label: string }) {
  return (
    <div className="xp-phone" data-ui role="img" aria-label={label}>
      <div className={cx("xp-screen", dark && "is-dark")}>{children}</div>
    </div>
  );
}

function XpFace({ name, hue, size = 40, ring = false }: { name: string; hue: number; size?: number; ring?: boolean }) {
  return (
    <span className={cx("xp-face", ring && "has-ring")} style={{ width: size, height: size, background: `hsl(${hue} 60% 72%)`, fontSize: size * 0.42 }}>
      {name[0]}
    </span>
  );
}

/* ── The crew in the stories: Karije faces, built in the face maker's own
   parts, so the group in each story looks like the people who use it. ── */
const crewFace = (seed: string, f: Partial<FaceConfig>): FaceConfig => ({ ...seedFace(seed), beard: 0, glasses: 0, earrings: 0, ...f });
export const CREW: { name: string; face: FaceConfig }[] = [
  { name: "Ada",   face: crewFace("ada",   { skin: 4, hair: 5, hairColor: 0, eyes: 1, mouth: 1, top: 3, bg: 1, outfit: 5, build: 3, bottom: 2, bottomColor: 1, earrings: 1, shoes: 1, shoeColor: 3 }) },
  { name: "Tunde", face: crewFace("tunde", { skin: 5, hair: 3, hairColor: 0, eyes: 0, mouth: 0, top: 4, bg: 2, outfit: 3, build: 1, bottom: 1, bottomColor: 0, beard: 1, shoes: 0, shoeColor: 0 }) },
  { name: "Bola",  face: crewFace("bola",  { skin: 6, hair: 8, hairColor: 0, eyes: 3, mouth: 1, top: 7, bg: 3, outfit: 7, build: 0, bottom: 0, bottomColor: 1, shoes: 1, shoeColor: 1 }) },
  { name: "Chidi", face: crewFace("chidi", { skin: 3, hair: 2, hairColor: 0, eyes: 1, mouth: 3, top: 2, bg: 0, outfit: 0, build: 2, bottom: 3, bottomColor: 6, glasses: 1, shoes: 0, shoeColor: 1 }) },
  { name: "Kemi",  face: crewFace("kemi",  { skin: 5, hair: 6, hairColor: 1, eyes: 2, mouth: 1, top: 5, bg: 5, outfit: 1, build: 1, bottom: 1, bottomColor: 2, shoes: 0, shoeColor: 4 }) },
  { name: "Seyi",  face: crewFace("seyi",  { skin: 4, hair: 9, hairColor: 0, eyes: 0, mouth: 1, top: 9, bg: 4, outfit: 2, build: 1, bottom: 0, bottomColor: 0, glasses: 3, shoes: 0, shoeColor: 3 }) },
];
const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

// ── Plan a trip with AI: one sentence becomes a trip worth going on ──────
const AI_ASK = "Beach weekend for 6 of us, about ₦50k each";
const AI_DAYS = [
  { when: "Saturday", what: "Cabana and a horse ride, Elegushi Beach", cost: 12000, img: ELEGUSHI_RIDE_PHOTO },
  { when: "Saturday night", what: "A shared apartment in Lekki", cost: 25000, img: LAGOS_SKYLINE_PHOTO },
  { when: "Sunday", what: "Live music at Freedom Park", cost: 8000, img: FREEDOM_PARK_PHOTO },
];
const AI_EACH = AI_DAYS.reduce((a, d) => a + d.cost, 0);
export function AiStory({ step }: { step: number }) {
  const typed = useTyped(AI_ASK, step >= 0, step >= 1);
  return (
    <div className="st-ai" data-ui role="img" aria-label={`You ask for "${AI_ASK}" and get a weekend in Lagos: a cabana at Elegushi Beach, a night in Lekki, live music at Freedom Park, ${naira(AI_EACH)} each for six friends`}>
      <img className="st-ai-pic" src={ELEGUSHI_RIDE_PHOTO} alt="" loading="lazy" />
      <p className={cx("st-ai-ask", step >= 2 && "is-gone")}>
        <span>{typed}<i className={cx("xp-caret", step >= 1 && "is-off")} /></span>
        <span className={cx("xp-think", step === 1 && "is-on")}><i /><i /><i /></span>
      </p>
      <div className={cx("st-ai-sheet", step === 2 && "is-half", step >= 3 && "is-on")}>
        <p className="st-ai-title"><b>Beach weekend in Lagos</b><span>Sat and Sun · 6 friends</span></p>
        <ul className="st-ai-days">
          {AI_DAYS.map((d, i) => (
            <li key={d.what} className={cx("xp-rise", step >= 2 && "is-on")} style={{ transitionDelay: step >= 2 ? `${350 + i * 260}ms` : "0ms" }}>
              <img src={d.img} alt="" loading="lazy" />
              <span><small>{d.when}</small><b>{d.what}</b></span>
              <span className="st-ai-cost">{naira(d.cost)}</span>
            </li>
          ))}
        </ul>
        <div className={cx("st-ai-share xp-rise", step >= 3 && "is-on")}>
          <span className="st-faces">{CREW.map((p) => <Face key={p.name} face={p.face} size={34} />)}</span>
          <span className="st-ai-each"><b>{naira(AI_EACH)}</b> each</span>
          <span className="st-chip">Send to the group</span>
        </div>
      </div>
    </div>
  );
}

// ── Everyone pays their own share: the group fills up and the trip is on ─
const PAY_PRICE = 45000;
const PAYERS = [
  { ...CREW[0], at: 1, how: "full" as const },
  { ...CREW[1], at: 2, how: "monthly" as const },
  { ...CREW[2], at: 2, how: "full" as const },
  { ...CREW[3], at: 3, how: "monthly" as const },
  { ...CREW[4], at: 3, how: "full" as const },
];
export function PayStory({ step }: { step: number }) {
  const on = step >= 4;
  const paidIn = PAYERS.reduce((a, p) => a + (step >= p.at ? (p.how === "full" ? PAY_PRICE : PAY_PRICE / 3) : 0), 0);
  return (
    <div className={cx("st-pay", on && "is-on")} data-ui role="img" aria-label="Five friends join a Tarkwa Bay weekend. Ada pays in full, Tunde pays monthly, Bola pays in full, Chidi pays monthly, Kemi pays in full, and the trip is on">
      <div className="st-pay-head">
        <span><b>Tarkwa Bay weekend</b><small>{naira(PAY_PRICE)} each, or {naira(PAY_PRICE / 3)} a month</small></span>
        <span className={cx("st-pay-on", on && "is-on")}>{on ? "The trip is on" : `${naira(paidIn)} in`}</span>
      </div>
      <ul className="st-crowd">
        {PAYERS.map((p) => {
          const paid = step >= p.at;
          return (
            <li key={p.name} className={cx(paid && "is-paid")}>
              <span className="st-person"><Person face={p.face} height={150} pose={on ? "thumbs" : paid ? "wave" : "stand"} expression={on ? "laugh" : paid ? "happy" : "normal"} ground={false} /></span>
              <b>{p.name}</b>
              <small>{paid ? (p.how === "full" ? "Paid in full" : "Monthly, 1 of 3") : "Place held"}</small>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ── Sell your trips: post it, share it, people pay, you get paid ─────────
const SELL_PRICE = 35000, SELL_SOLD = 12, SELL_FEE = 0.02;
const SELL_TOTAL = SELL_PRICE * SELL_SOLD, SELL_KEEP = Math.round(SELL_TOTAL * SELL_FEE);
export function SellStory({ step }: { step: number }) {
  const sold = step >= 4 ? SELL_SOLD : step >= 3 ? 7 : step >= 2 ? 3 : 0;
  return (
    <div className={cx("st-sell", step < 2 && "is-solo")} data-ui role="img" aria-label={`An organiser posts a Tarkwa Bay trip at ${naira(SELL_PRICE)}, shares the link, sells ${SELL_SOLD} places and is paid ${naira(SELL_TOTAL - SELL_KEEP)}: ${naira(SELL_TOTAL)} less Karije's 2%`}>
      <div className="st-sell-page">
        <img src={SURF_PHOTO} alt="" loading="lazy" />
        <div className="st-sell-body">
          <small>Wave Riders Club</small>
          <b>Surf weekend, Tarkwa Bay</b>
          <span>{naira(SELL_PRICE)} or {naira(Math.round(SELL_PRICE / 3))} a month</span>
          <span className="st-sell-bar"><i style={{ width: `${(sold / 14) * 100}%` }} /></span>
          <span className="st-sell-count">{sold} of 14 places sold</span>
          <span className={cx("st-chip", step >= 1 && "is-done")}>{step >= 1 ? "Link shared" : "Share the link"}</span>
        </div>
      </div>
      <ul className="st-sell-feed">
        <li className={cx("xp-rise", step >= 2 && "is-on")}><Face face={CREW[0].face} size={36} /><span><b>Ada booked</b>Paid in full · {naira(SELL_PRICE)}</span></li>
        <li className={cx("xp-rise", step >= 3 && "is-on")}><Face face={CREW[5].face} size={36} /><span><b>Seyi booked</b>Monthly · 1 of 3 paid</span></li>
        <li className={cx("st-sell-payout xp-rise", step >= 5 && "is-on")}>
          <span><small>Paid to your bank</small><b>{naira(SELL_TOTAL - SELL_KEEP)}</b></span>
          <span>{naira(SELL_TOTAL)} sold, less 2% ({naira(SELL_KEEP)})</span>
        </li>
      </ul>
    </div>
  );
}


// ── 6. An agency's trip, from posting to payout (Pro page) ───────────────
export function ProExplainer({ step }: { step: number }) {
  const rows = [
    { n: "Ada", h: 280, at: 2, pct: 100, note: "Paid in full", amt: "₦35,000" },
    { n: "Bola", h: 140, at: 3, pct: 34, note: "Monthly · 1 of 3", amt: "₦11,667" },
    { n: "Chidi", h: 25, at: 4, pct: 0, note: "Place held · reminder sent", amt: "₦0" },
  ];
  const inSoFar = (step >= 2 ? 35000 : 0) + (step >= 3 ? 11667 : 0);
  return (
    <div>
      <Phone label="An agency posts Tarkwa weekend at ₦35,000, shares its link; Ada pays in full, Bola monthly, Chidi gets a reminder; the money is paid to the agency's bank">
        <div className={cx("xp-banner", step >= 5 && "is-on")}>₦46,667 on its way to your bank</div>
        <div className="xp-pay-head"><b>Tarkwa weekend</b><span>Sunrise Tours · ₦35,000 each · 12 places</span></div>
        <div className="xp-link"><span>karije.com/plan/tarkwa-weekend</span><b>{step >= 1 ? "Shared" : "Share"}</b></div>
        <ul className="xp-pay">
          {rows.map((r) => (
            <li key={r.n}>
              <XpFace name={r.n} hue={r.h} size={32} />
              <span className="xp-pay-who"><b>{r.n}</b><small>{step >= r.at ? r.note : "Joined · not paid yet"}</small>
                <span className="xp-bar"><i style={{ width: step >= r.at ? `${r.pct}%` : "0%" }} /></span>
              </span>
              <span className={cx("xp-amt", step >= r.at && r.pct === 100 && "is-paid")}>{step >= r.at ? r.amt : ""}</span>
            </li>
          ))}
        </ul>
        <div className="xp-total is-on"><span>Collected</span><b>₦{inSoFar.toLocaleString("en-NG")}</b></div>
      </Phone>
    </div>
  );
}

/**
 * Each feature's walkthrough: how long each frame holds (ms), and the step
 * the words describe, from the frame where it starts.
 */
export type Walkthrough = { times: number[]; steps: { at: number; text: string }[]; Demo: (p: { step: number }) => JSX.Element };
export const WALKTHROUGHS: Record<string, Walkthrough> = {
  ai: {
    Demo: AiStory, times: [2300, 1300, 2400],
    steps: [
      { at: 0, text: "Say where, who's coming and what each can spend." },
      { at: 2, text: "Karije plans the days with real places and prices." },
      { at: 3, text: "Everyone sees the plan and their own share." },
    ],
  },
  pay: {
    Demo: PayStory, times: [1500, 1500, 1500, 1500, 1800],
    steps: [
      { at: 0, text: "Share one link. Each person opens it on their phone." },
      { at: 1, text: "Each pays their own share, in full or monthly." },
      { at: 4, text: "You can see who has paid. Karije sends the reminders, not you." },
    ],
  },
  sell: {
    Demo: SellStory, times: [1500, 1400, 1400, 1400, 1600],
    steps: [
      { at: 0, text: "Post your trip, with a monthly option if you like." },
      { at: 1, text: "Share its link on WhatsApp or Instagram." },
      { at: 2, text: "People book and pay their own share, in full or monthly." },
      { at: 5, text: "After the trip we pay you out, less 2%." },
    ],
  },
  pro: {
    Demo: ProExplainer, times: [1900, 1900, 1900, 1900, 2000, 2400],
    steps: [
      { at: 0, text: "Post your trip: where, when, the price per person, and whether travellers can pay monthly." },
      { at: 1, text: "Share its link anywhere. Travellers see your agency's name on the page." },
      { at: 2, text: "Each traveller pays for their own place by card, transfer or USSD, in full or monthly." },
      { at: 4, text: "Anyone behind gets reminders from Karije. You never type one." },
      { at: 5, text: "What's collected is paid to your bank, with every payment already in your books." },
    ],
  },
};

/**
 * One promise: its story playing, and the steps in words beside it (or above
 * it, for a wide story). The step on screen lights up and fills; tap any step
 * to see it. `flip` is the older way to put the story on the right.
 */
export function WalkthroughRow({ id, title, text, cta, to, flip = false, layout }: {
  id: string; title: string; text: string; cta: string; to: string; flip?: boolean; layout?: "left" | "right" | "wide";
}) {
  const place = layout ?? (flip ? "right" : "left");
  const w = WALKTHROUGHS[id];
  const { ref, step, still, jump, playing } = useLoop(w.times);
  const now = w.steps.reduce((k, s, i) => (step >= s.at ? i : k), 0);
  const holdOf = (i: number) => {
    const from = w.steps[i].at, to = w.steps[i + 1]?.at ?? w.times.length + 1;
    let ms = 0; for (let k = from; k < to; k++) ms += k < w.times.length ? w.times[k] : 3200;
    return ms;
  };
  const Demo = w.Demo;
  return (
    <article ref={ref as React.RefObject<HTMLElement>} className={`hw-row is-${place}`} data-story={id} aria-labelledby={`h-${id}`}>
      <div className="hw-demo"><Demo step={step} /></div>
      <div className="hw-text">
        <h3 data-rise id={`h-${id}`} className="home-h2">{title}</h3>
        <p data-rise className="home-p">{text}</p>
        <ol className="hw-steps" aria-label={`How ${title.toLowerCase()} works`}>
          {w.steps.map((s, i) => (
            <li key={s.at}>
              <button type="button" onClick={() => jump(s.at)} aria-current={i === now ? "step" : undefined}
                className={`hw-step${i === now ? " is-now" : ""}${i < now ? " is-done" : ""}`}>
                <span className="hw-step-bar" aria-hidden="true">
                  {i === now && !still && <i key={now} style={{ animationDuration: `${holdOf(i)}ms`, animationPlayState: playing ? "running" : "paused" }} />}
                </span>
                <span>{s.text}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 mt-6">
          <Link to={to} className="home-link">{cta}</Link>
        </div>
      </div>
    </article>
  );
}


import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Check, Plus } from "lucide-react";
import { BALOGUN_PHOTO, FREEDOM_PARK_PHOTO, LAGOS_BEACH_PHOTO, LAGOS_BRIDGE_PHOTO, LAGOS_SKYLINE_PHOTO, NIKE_GALLERY_PHOTO } from "@/lib/photos";

/**
 * Short looping explainers for the homepage, one per feature, each acted out
 * on a little phone. They're the app's own screens in miniature, built in
 * code (no video files): sharp at any size, light to load, they play only
 * while on screen, and show their last frame to anyone who prefers less motion.
 *
 * Names and prices in them are examples.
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

function Face({ name, hue, size = 40, ring = false }: { name: string; hue: number; size?: number; ring?: boolean }) {
  return (
    <span className={cx("xp-face", ring && "has-ring")} style={{ width: size, height: size, background: `hsl(${hue} 60% 72%)`, fontSize: size * 0.42 }}>
      {name[0]}
    </span>
  );
}

/** Roads on a dark map, drawn rather than tiled. */
function MiniMap() {
  return (
    <svg className="xp-map" viewBox="0 0 240 300" aria-hidden="true">
      <path d="M-10 210 C60 190 120 230 250 200" />
      <path d="M40 -10 C60 80 30 160 70 310" />
      <path d="M150 -10 C140 90 190 170 170 310" />
      <path d="M-10 90 C80 110 160 70 250 100" />
      <path className="xp-water" d="M-10 250 C70 235 150 270 250 245 L250 310 L-10 310 Z" />
    </svg>
  );
}

// ── 1. Who's free ─────────────────────────────────────────────────────────
export function FreeExplainer({ step }: { step: number }) {
  const people = [["Bola", 140], ["Chidi", 25], ["Ada", 280]] as const;
  return (
    <div>
      <Phone dark label="Faces of people who are free pop up across the top; you add 'free for suya' and Yaba shows four free">
        <MiniMap />
        <div className="xp-stories">
          <span className="xp-story">
            <Face name="You" hue={200} size={38} ring={step >= 4} />
            {step < 4 && <b className="xp-plus"><Plus className="w-3 h-3" strokeWidth={3.5} /></b>}
            <small>You</small>
          </span>
          {people.map(([n, h], i) => (
            <span key={n} className={cx("xp-story xp-pop", step >= i + 1 && "is-on")}>
              <Face name={n} hue={h} size={38} ring />
              <small>{n}</small>
            </span>
          ))}
        </div>
        <div className={cx("xp-bubble xp-pop", step >= 4 && "is-on")}>free for suya · Yaba</div>
        <div className={cx("xp-free xp-pop", step >= 5 && "is-on")} style={{ left: 64, top: 150 }}>
          <span className="xp-free-faces"><Face name="Bola" hue={140} size={22} /><Face name="Chidi" hue={25} size={22} /><Face name="You" hue={200} size={22} /></span>
          4 free in Yaba
        </div>
        <div className="xp-free is-on is-quiet" style={{ left: 118, top: 250 }}>2 free in Ikeja</div>
      </Phone>
    </div>
  );
}

// ── 2. Join a plan ────────────────────────────────────────────────────────
export function PlanExplainer({ step }: { step: number }) {
  return (
    <div>
      <Phone label="A plan, Karaoke at Insomnia, gets 'Ask to join'; the host lets you in and the plan's chat opens">
        <div className={cx("xp-banner", step >= 3 && "is-on")}>You're in: Karaoke at Insomnia</div>
        <article className="xp-post">
          <header><Face name="Hazzan" hue={350} size={28} ring /> <span><b>Hazzan</b> is hosting</span></header>
          <img src={LAGOS_BRIDGE_PHOTO} alt="" />
          <div className="xp-post-body">
            <b>Karaoke at Insomnia</b>
            <span>Fri 8 pm · Victoria Island · 3 spots left</span>
            <span className={cx("xp-btn", step >= 2 && "is-pressed", step >= 3 && "is-done")}>{step >= 3 ? "You're going" : "Ask to join"}</span>
          </div>
        </article>
        <div className="xp-chat">
          <p className={cx("xp-msg xp-rise", step >= 4 && "is-on")}><Face name="Hazzan" hue={350} size={22} /> <span>Welcome! We meet at the door, 8 pm</span></p>
          <p className={cx("xp-msg is-me xp-rise", step >= 5 && "is-on")}><span>On my way</span></p>
        </div>
      </Phone>
    </div>
  );
}

// ── 3. Plan a trip with AI ────────────────────────────────────────────────
const AI_ASK = "Beach weekend for 6, about ₦50k each";
export function AiExplainer({ step }: { step: number }) {
  const typed = useTyped(AI_ASK, step >= 1, step >= 2);
  const days = [
    ["Day 1", "Elegushi Beach cabana", "₦15,000", LAGOS_BEACH_PHOTO],
    ["Day 1", "A night in Lekki", "₦25,000", LAGOS_SKYLINE_PHOTO],
    ["Day 2", "Live music, Freedom Park", "₦5,000", FREEDOM_PARK_PHOTO],
  ];
  return (
    <div>
      <Phone label="You type 'Beach weekend for 6, about ₦50k each' and a day-by-day trip appears, ₦45,000 each">
        <div className="xp-ai-head"><b>Plan a trip</b><span>Where, who and roughly what each can spend</span></div>
        <div className="xp-ask">{typed ? <span>{typed}</span> : <span className="xp-ph">Where do you want to go?</span>}<i className={cx("xp-caret", step >= 2 && "is-off")} /></div>
        <div className={cx("xp-think", step === 2 && "is-on")}><i /><i /><i /></div>
        {step < 3 && (
          <div className={cx("xp-try", step === 2 && "is-quiet")} aria-hidden="true">
            <small>Other ideas</small>
            <span>Owambe weekend in Ibadan, 4 of us</span>
            <span>Obudu Ranch for a birthday, ₦120k each</span>
            <span>Day out in Badagry for the office</span>
          </div>
        )}
        <ul className="xp-days">
          {days.map(([d, t, p, img], i) => (
            <li key={t} className={cx("xp-rise", step >= i + 3 && "is-on")}><img src={img} alt="" loading="lazy" /><small>{d}</small><b>{t}</b><span>{p}</span></li>
          ))}
        </ul>
        <div className={cx("xp-total xp-pop", step >= 6 && "is-on")}><span>Each person</span><b>₦45,000</b></div>
      </Phone>
    </div>
  );
}

// ── 4. Everyone pays their own share ──────────────────────────────────────
export function PayExplainer({ step }: { step: number }) {
  const rows = [
    { n: "Ada", h: 280, at: 1, pct: 100, note: "Paid in full", amt: "₦90,000" },
    { n: "Bola", h: 140, at: 2, pct: 33, note: "Monthly · 1 of 3", amt: "₦30,000" },
    { n: "Chidi", h: 25, at: 3, pct: 0, note: "Place held · pay by Fri", amt: "₦0" },
  ];
  const inSoFar = (step >= 1 ? 90000 : 0) + (step >= 2 ? 30000 : 0);
  return (
    <div>
      <Phone label="Ada pays in full, Bola pays monthly, Chidi's place is held: ₦120,000 of ₦270,000 in">
        <div className="xp-photo-head"><img src={LAGOS_BEACH_PHOTO} alt="" loading="lazy" /><span><b>Beach weekend</b>3 people · ₦90,000 each</span></div>
        <ul className="xp-pay">
          {rows.map((r) => (
            <li key={r.n}>
              <Face name={r.n} hue={r.h} size={32} />
              <span className="xp-pay-who"><b>{r.n}</b><small>{step >= r.at ? r.note : "Opened the link"}</small>
                <span className="xp-bar"><i style={{ width: step >= r.at ? `${r.pct}%` : "0%" }} /></span>
              </span>
              <span className={cx("xp-amt", step >= r.at && r.pct === 100 && "is-paid")}>{step >= r.at ? r.amt : ""}</span>
            </li>
          ))}
        </ul>
        <div className={cx("xp-total xp-pop", step >= 4 && "is-on")}><span>Paid so far</span><b>₦{inSoFar / 1000}k of ₦270k</b></div>
      </Phone>
    </div>
  );
}

// ── 5. Build your own day out ─────────────────────────────────────────────
export function BuildExplainer({ step }: { step: number }) {
  const spots = [
    { name: "Freedom Park", cost: 2000, img: FREEDOM_PARK_PHOTO },
    { name: "Nike Art Gallery", cost: 0, img: NIKE_GALLERY_PHOTO },
    { name: "Balogun Market, with a guide", cost: 5000, img: BALOGUN_PHOTO },
  ];
  const picked = spots.filter((_, i) => step >= i + 1);
  const total = picked.reduce((a, s) => a + s.cost, 0);
  return (
    <div>
      <Phone label="Tap Freedom Park, Nike Art Gallery and Balogun Market to add them to your day; it costs ₦7,000 each">
        <div className="xp-ai-head"><b>Your day in Lagos</b><span>Tap a place to add it</span></div>
        <div className="xp-places">
          {spots.map((s, i) => (
            <span key={s.name} className={cx("xp-place", step >= i + 1 && "is-on")}>
              <img src={s.img} alt="" loading="lazy" />
              <b>{step >= i + 1 ? <Check className="w-4 h-4" strokeWidth={3} /> : <Plus className="w-4 h-4" strokeWidth={3} />}</b>
              <small>{s.name}</small>
            </span>
          ))}
        </div>
        <div className="xp-tray">
          <ul>{picked.map((s) => <li key={s.name} className="xp-rise is-on"><span>{s.name}</span><span>{s.cost ? `₦${s.cost.toLocaleString("en-NG")}` : "Free"}</span></li>)}</ul>
          <div className="xp-tray-foot"><span>Day 1 · each</span><b>₦{total.toLocaleString("en-NG")}</b></div>
          <span className={cx("xp-btn", step >= 4 && "is-pulse")}>Share with the squad</span>
        </div>
      </Phone>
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
              <Face name={r.n} hue={r.h} size={32} />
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
  free: {
    Demo: FreeExplainer, times: [1100, 500, 500, 600, 2400, 2600],
    steps: [
      { at: 0, text: "Open the map. The faces across the top are people who are free right now." },
      { at: 4, text: "Tap your own face and say what you're up for, like suya in Yaba. It lasts 24 hours." },
      { at: 5, text: "Your area lights up with everyone free there. People see the area, never your exact spot." },
    ],
  },
  plan: {
    Demo: PlanExplainer, times: [2200, 1300, 1800, 1900, 1400, 1500],
    steps: [
      { at: 0, text: "Scroll the plans people near you have posted: the place, the time and how many spots are left." },
      { at: 2, text: "Tap Ask to join and add a line about yourself." },
      { at: 3, text: "The host picks who comes. When they let you in, you get a notification." },
      { at: 4, text: "You're added to the plan's own group chat to sort out the details." },
    ],
  },
  ai: {
    Demo: AiExplainer, times: [900, 2400, 1600, 900, 900, 1000, 1400],
    steps: [
      { at: 0, text: "Say where you want to go, how many of you, and roughly what each person can spend." },
      { at: 2, text: "Karije plans it with real places and their prices." },
      { at: 3, text: "You get the trip day by day: what you'll do and what each part costs." },
      { at: 6, text: "It works out each person's share, ready to send to the group." },
    ],
  },
  pay: {
    Demo: PayExplainer, times: [1900, 1900, 1900, 1900, 2000],
    steps: [
      { at: 0, text: "Share one link with the group. Each person opens it on their own phone." },
      { at: 1, text: "Ada pays her whole share by card." },
      { at: 2, text: "Bola chooses monthly and pays the first third now." },
      { at: 3, text: "Chidi's place is held until Friday while he sorts out his money." },
      { at: 4, text: "You can see who has paid at a glance. Karije sends the reminders, not you." },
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
  build: {
    Demo: BuildExplainer, times: [1700, 1400, 1400, 1800, 2000],
    steps: [
      { at: 0, text: "Look through places around Lagos: parks, galleries, markets, beaches." },
      { at: 1, text: "Tap a place to add it to your day. Tap again to take it off." },
      { at: 3, text: "The total updates as you go, so you see what the day costs each person." },
      { at: 4, text: "Share the day with the squad, and everyone can see the plan and the price." },
    ],
  },
};

/**
 * One feature: its phone acting it out, and the steps in words beside it.
 * The step being shown lights up and fills; tap any step to see it.
 */
export function WalkthroughRow({ id, title, text, cta, to, flip }: { id: string; title: string; text: string; cta: string; to: string; flip: boolean }) {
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
    <article ref={ref as React.RefObject<HTMLElement>} className={`hw-row${flip ? " is-flip" : ""}`} aria-labelledby={`h-${id}`}>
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


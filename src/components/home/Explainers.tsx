import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Plus } from "lucide-react";
import { LAGOS_BRIDGE_PHOTO } from "@/lib/photos";

/**
 * Short looping explainers for the homepage, one per feature, each acted out
 * on a little phone. They're the app's own screens in miniature, built in
 * code (no video files): sharp at any size, light to load, they play only
 * while on screen, and show their last frame to anyone who prefers less motion.
 *
 * Names and prices in them are examples.
 */

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Steps through a little timeline while the element is on screen, then starts over. */
function useLoop(times: number[]) {
  const ref = useRef<HTMLDivElement>(null);
  const last = times.length;
  const [step, setStep] = useState(0);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced() || !("IntersectionObserver" in window)) { setStep(last); return; }
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, [last]);
  useEffect(() => {
    if (!on) return;
    const wait = step >= last ? 2600 : times[step];
    const t = setTimeout(() => setStep((s) => (s >= last ? 0 : s + 1)), wait);
    return () => clearTimeout(t);
  }, [on, step, last, times]);
  return { ref, step };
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
const FREE_T = [700, 450, 450, 450, 900, 900];
export function FreeExplainer() {
  const { ref, step } = useLoop(FREE_T);
  const people = [["Bola", 140], ["Chidi", 25], ["Ada", 280]] as const;
  return (
    <div ref={ref}>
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
const PLAN_T = [600, 1100, 700, 900, 800, 900];
export function PlanExplainer() {
  const { ref, step } = useLoop(PLAN_T);
  return (
    <div ref={ref}>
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
const AI_T = [500, 2000, 900, 500, 500, 500, 700];
const AI_ASK = "Beach weekend for 6, about ₦50k each";
export function AiExplainer() {
  const { ref, step } = useLoop(AI_T);
  const typed = useTyped(AI_ASK, step >= 1, step >= 7);
  const days = [
    ["Day 1", "Boat to Tarkwa Bay", "₦12,000"],
    ["Day 1", "Beach hut, one night", "₦25,000"],
    ["Day 2", "Lekki Conservation Centre", "₦8,000"],
  ];
  return (
    <div ref={ref}>
      <Phone label="You type 'Beach weekend for 6, about ₦50k each' and a day-by-day trip appears, ₦45,000 each">
        <div className="xp-ai-head"><b>Plan a trip</b><span>Where, who and roughly what each can spend</span></div>
        <div className="xp-ask">{typed ? <span>{typed}</span> : <span className="xp-ph">Where do you want to go?</span>}<i className={cx("xp-caret", step >= 2 && "is-off")} /></div>
        <div className={cx("xp-think", step === 2 && "is-on")}><i /><i /><i /></div>
        <ul className="xp-days">
          {days.map(([d, t, p], i) => (
            <li key={t} className={cx("xp-rise", step >= i + 3 && "is-on")}><small>{d}</small><b>{t}</b><span>{p}</span></li>
          ))}
        </ul>
        <div className={cx("xp-total xp-pop", step >= 6 && "is-on")}><span>Each person</span><b>₦45,000</b></div>
      </Phone>
    </div>
  );
}

// ── 4. Everyone pays their own share ──────────────────────────────────────
const PAY_T = [600, 900, 900, 900, 900];
export function PayExplainer() {
  const { ref, step } = useLoop(PAY_T);
  const rows = [
    { n: "Ada", h: 280, at: 1, pct: 100, note: "Paid in full", amt: "₦90,000" },
    { n: "Bola", h: 140, at: 2, pct: 33, note: "Monthly · 1 of 3", amt: "₦30,000" },
    { n: "Chidi", h: 25, at: 3, pct: 0, note: "Place held · pay by Fri", amt: "₦0" },
  ];
  const inSoFar = (step >= 1 ? 90000 : 0) + (step >= 2 ? 30000 : 0);
  return (
    <div ref={ref}>
      <Phone label="Ada pays in full, Bola pays monthly, Chidi's place is held: ₦120,000 of ₦270,000 in">
        <div className="xp-pay-head"><b>Tarkwa weekend</b><span>3 people · ₦90,000 each</span></div>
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
const BUILD_T = [600, 800, 800, 800, 900];
export function BuildExplainer() {
  const { ref, step } = useLoop(BUILD_T);
  const spots = [
    { name: "Freedom Park", cost: 2000, x: 60, y: 70 },
    { name: "Nike Art Gallery", cost: 0, x: 160, y: 110 },
    { name: "Tarkwa Bay boat", cost: 6000, x: 100, y: 175 },
  ];
  const picked = spots.filter((_, i) => step >= i + 1);
  const total = picked.reduce((a, s) => a + s.cost, 0);
  return (
    <div ref={ref}>
      <Phone dark label="Tap Freedom Park, Nike Art Gallery and the Tarkwa Bay boat on the map; the day costs ₦8,000 each">
        <MiniMap />
        {spots.map((s, i) => (
          <span key={s.name} className={cx("xp-spot", step >= i + 1 && "is-on")} style={{ left: s.x, top: s.y }}>
            <b>{step >= i + 1 ? <Check className="w-4 h-4" strokeWidth={3} /> : <Plus className="w-4 h-4" strokeWidth={3} />}</b><small>{s.name}</small>
          </span>
        ))}
        <div className="xp-tray">
          <ul>{picked.map((s) => <li key={s.name} className="xp-rise is-on"><span>{s.name}</span><span>{s.cost ? `₦${s.cost.toLocaleString("en-NG")}` : "Free"}</span></li>)}</ul>
          <div className="xp-tray-foot"><span>Day 1 · each</span><b>₦{total.toLocaleString("en-NG")}</b></div>
          <span className={cx("xp-btn", step >= 4 && "is-pulse")}>Share with the squad</span>
        </div>
      </Phone>
    </div>
  );
}

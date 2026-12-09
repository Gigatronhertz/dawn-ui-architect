/**
 * Karije faces: a cartoon face each person builds for themselves, drawn in
 * SVG so it stays sharp from a 24px chat dot to a full sticker.
 *
 * A face is a handful of small numbers (skin, hair, eyes…). The server keeps
 * the same keys and limits (backend/routes/community.js, FACE_LIMITS) and
 * drops anything else, so a face can never carry markup.
 */
import { useId } from "react";

export type FaceConfig = {
  skin: number; shape: number; hair: number; hairColor: number; eyes: number; brows: number;
  mouth: number; beard: number; glasses: number; top: number; bg: number; earrings: number;
  /** The rest of the person. Faces saved before bodies existed read these as 0. */
  build: number; outfit: number; bottom: number; bottomColor: number; shoes: number; shoeColor: number;
};

export type Expression = "normal" | "happy" | "laugh" | "wow" | "wink" | "cool" | "love";

export const SKIN = ["#FBE0CB", "#F1C3A1", "#E0A77E", "#C68858", "#A8693F", "#8A5230", "#6B3D22", "#4E2B17"];
export const HAIR_COLOR = ["#17110D", "#3B2416", "#6A3E1F", "#A8652E", "#D9B26A", "#9A9A9A", "#C2412D"];
export const TOP = ["#F5C518", "#110F0D", "#FF7A45", "#FF5C8A", "#3FA7D6", "#2E9E6A", "#F6F3EC", "#7A2E2E", "#1F3B73", "#FFFFFF"];
export const BOTTOM_COLOR = ["#2F4A7A", "#110F0D", "#C9B79C", "#F6F3EC", "#4A5E3A", "#7A2E2E", "#6B7480"];
export const SHOE_COLOR = ["#F6F3EC", "#110F0D", "#8A5A2B", "#F5C518", "#FF5C8A", "#3FA7D6"];
export const BG = ["#F5C518", "#FFD7C2", "#CDE8F6", "#D6F0DA", "#F6F3EC", "#FFC9DA"];

/** Every option, with a name for the picker. The counts are the limits. */
export const OPTIONS: { key: keyof FaceConfig; label: string; names: string[]; group: "face" | "body" }[] = [
  { key: "skin", label: "Skin", names: SKIN.map((_, i) => `Tone ${i + 1}`), group: "face" },
  { key: "shape", label: "Face", names: ["Oval", "Round", "Long"], group: "face" },
  { key: "hair", label: "Hair", names: ["Bald", "Short", "Afro", "Low cut", "Long", "Braids", "Locs", "Bun", "Gele", "Face cap"], group: "face" },
  { key: "hairColor", label: "Hair colour", names: ["Black", "Dark brown", "Brown", "Auburn", "Blonde", "Grey", "Red"], group: "face" },
  { key: "eyes", label: "Eyes", names: ["Dots", "Bright", "Smiling", "Lashes"], group: "face" },
  { key: "brows", label: "Brows", names: ["Straight", "Arched", "Thick"], group: "face" },
  { key: "mouth", label: "Mouth", names: ["Smile", "Big smile", "Calm", "Smirk"], group: "face" },
  { key: "beard", label: "Beard", names: ["None", "Stubble", "Full beard", "Moustache"], group: "face" },
  { key: "glasses", label: "Glasses", names: ["None", "Round", "Square", "Shades"], group: "face" },
  { key: "earrings", label: "Earrings", names: ["None", "Gold studs"], group: "face" },
  { key: "build", label: "Body", names: ["Slim", "Regular", "Broad", "Curvy"], group: "body" },
  { key: "outfit", label: "Top", names: ["T-shirt", "Shirt", "Hoodie", "Jersey", "Kaftan", "Ankara", "Vest", "Dress"], group: "body" },
  { key: "top", label: "Top colour", names: ["Yellow", "Black", "Orange", "Pink", "Blue", "Green", "Cream", "Wine", "Navy", "White"], group: "body" },
  { key: "bottom", label: "Bottoms", names: ["Trousers", "Shorts", "Skirt", "Joggers"], group: "body" },
  { key: "bottomColor", label: "Bottoms colour", names: ["Denim", "Black", "Khaki", "Cream", "Olive", "Wine", "Grey"], group: "body" },
  { key: "shoes", label: "Shoes", names: ["Sneakers", "Sandals", "Boots", "Heels"], group: "body" },
  { key: "shoeColor", label: "Shoe colour", names: ["White", "Black", "Brown", "Yellow", "Pink", "Blue"], group: "body" },
  { key: "bg", label: "Background", names: ["Yellow", "Peach", "Sky", "Mint", "Cream", "Rose"], group: "body" },
];

export const LIMITS: Record<keyof FaceConfig, number> = Object.fromEntries(OPTIONS.map((o) => [o.key, o.names.length])) as Record<keyof FaceConfig, number>;

/** A pleasant face from any string, used to start the builder. */
export function seedFace(seed: string): FaceConfig {
  let h = 2166136261;
  for (const c of seed || "karije") h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const pick = (n: number) => { h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return h % n; };
  return {
    skin: 2 + pick(6), shape: pick(3), hair: 1 + pick(8), hairColor: pick(3), eyes: pick(2), brows: pick(3),
    mouth: pick(2), beard: 0, glasses: 0, top: pick(10), bg: pick(6), earrings: 0,
    build: pick(4), outfit: pick(6), bottom: pick(2) ? 0 : 3, bottomColor: pick(7), shoes: 0, shoeColor: pick(6),
  };
}

export function validFace(f: unknown): FaceConfig | null {
  if (!f || typeof f !== "object") return null;
  const out = {} as FaceConfig;
  for (const k of Object.keys(LIMITS) as (keyof FaceConfig)[]) {
    const v = Number((f as Record<string, unknown>)[k]);
    out[k] = Number.isInteger(v) && v >= 0 && v < LIMITS[k] ? v : 0;
  }
  return out;
}

/** Darken a #rrggbb colour by a fraction. */
function shade(hex: string, by: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.round(c * (1 - by)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

const CX = 50;
const SHAPES: [number, number, number][] = [[21, 25, 46], [23, 23, 47], [20, 26, 46]]; // rx, ry, cy

/**
 * The head in its own 100×100 box (centre x 50): the hair behind it, the
 * shoulders and neck for a bust, and the head itself with everything on it.
 * The bust (Face) and the whole person (Person) are both built from these.
 */
export function headParts(face: FaceConfig, expression: Expression = "normal") {
  const skin = SKIN[face.skin] || SKIN[3];
  const skinDark = shade(skin, 0.18);
  const line = shade(skin, 0.62);
  const hair = HAIR_COLOR[face.hairColor] || HAIR_COLOR[0];
  const top = TOP[face.top] || TOP[0];
  const [rx, ry, cy] = SHAPES[face.shape] || SHAPES[0];
  const crown = cy - ry;
  const ey = cy + 2;
  const my = cy + 13;
  const glasses = expression === "cool" ? 3 : face.glasses;

  /* Hair behind the head. */
  const back = (() => {
    switch (face.hair) {
      case 2: return <circle cx={CX} cy={crown + 16} r={rx + 11} fill={hair} />;
      case 4: return <path d={`M${CX - rx - 3},${cy - 4} C${CX - rx - 6},${cy + 20} ${CX - rx - 4},${cy + 32} ${CX - rx + 2},${cy + 36} L${CX + rx - 2},${cy + 36} C${CX + rx + 4},${cy + 32} ${CX + rx + 6},${cy + 20} ${CX + rx + 3},${cy - 4} Z`} fill={hair} />;
      case 5: return (
        <g fill={hair}>
          {[-1, 1].flatMap((s) => [0, 1, 2].map((i) => (
            <rect key={`${s}${i}`} x={CX + s * (rx - 1 + i * 3.2) - 2.2} y={cy - 6} width={4.4} height={34 + i * 3} rx={2.2} />
          )))}
          <path d={`M${CX - rx - 3},${cy - 2} Q${CX},${crown - 8} ${CX + rx + 3},${cy - 2} Z`} />
        </g>
      );
      case 6: return (
        <g fill={hair}>
          {[-1, 1].flatMap((s) => [0, 1, 2].map((i) => (
            <rect key={`${s}${i}`} x={CX + s * (rx - 2 + i * 3.6) - 2.6} y={cy - 10} width={5.2} height={30 - i * 2} rx={2.6} />
          )))}
        </g>
      );
      case 7: return <circle cx={CX} cy={crown - 4} r={9} fill={hair} />;
      default: return null;
    }
  })();

  /* Hair, wrap or cap over the top of the head. */
  const front = (() => {
    const cap = (lift: number, dip: number) =>
      `M${CX - rx - 1},${cy - 2} C${CX - rx - 2},${crown - lift} ${CX + rx + 2},${crown - lift} ${CX + rx + 1},${cy - 2} ` +
      `C${CX + rx - 4},${crown + dip} ${CX + 8},${crown + dip + 2} ${CX - 2},${crown + dip} C${CX - 12},${crown + dip} ${CX - rx + 3},${crown + dip + 4} ${CX - rx - 1},${cy - 2} Z`;
    switch (face.hair) {
      case 1: return <path d={cap(6, 9)} fill={hair} />;
      case 2: return <path d={cap(8, 8)} fill={hair} />;
      case 3: return <path d={cap(3, 6)} fill={hair} opacity={0.88} />;
      case 4: return <path d={`M${CX - rx - 2},${cy + 4} C${CX - rx - 3},${crown - 8} ${CX + rx + 3},${crown - 8} ${CX + rx + 2},${cy + 4} C${CX + rx - 3},${crown + 10} ${CX + 4},${crown + 6} ${CX - 4},${crown + 12} C${CX - 10},${crown + 16} ${CX - rx + 1},${crown + 16} ${CX - rx - 2},${cy + 4} Z`} fill={hair} />;
      case 5: case 7: return <path d={cap(4, 7)} fill={hair} />;
      case 6: return <path d={cap(6, 8)} fill={hair} />;
      case 8: return (
        <g fill={top}>
          <path d={`M${CX - rx - 6},${crown + 12} C${CX - rx - 10},${crown - 12} ${CX + rx + 10},${crown - 16} ${CX + rx + 8},${crown + 10} C${CX + 6},${crown + 4} ${CX - 8},${crown + 6} ${CX - rx - 6},${crown + 12} Z`} />
          <path d={`M${CX + 4},${crown - 6} C${CX + 18},${crown - 22} ${CX + 30},${crown - 10} ${CX + 22},${crown} Z`} fill={shade(top, 0.15)} />
          <path d={`M${CX - 2},${crown - 6} C${CX - 16},${crown - 24} ${CX - 30},${crown - 10} ${CX - 20},${crown} Z`} fill={shade(top, 0.08)} />
        </g>
      );
      case 9: return (
        <g fill={top}>
          <path d={`M${CX - rx - 1},${cy - 6} C${CX - rx - 1},${crown - 8} ${CX + rx + 1},${crown - 8} ${CX + rx + 1},${cy - 6} Z`} />
          <path d={`M${CX - rx - 2},${cy - 7} L${CX + rx + 14},${cy - 7} C${CX + rx + 14},${cy - 3} ${CX + rx},${cy - 3} ${CX - rx - 2},${cy - 4} Z`} fill={shade(top, 0.2)} />
        </g>
      );
      default: return null;
    }
  })();

  const eye = (x: number, side: -1 | 1) => {
    const closed = expression === "laugh" || expression === "happy" && face.eyes === 2 || (expression === "normal" && face.eyes === 2) || (expression === "wink" && side === 1);
    if (expression === "love") {
      return <path key={x} d={`M${x},${ey + 3} l-3.6,-3.6 a2.1,2.1 0 0 1 3.6,-2.6 a2.1,2.1 0 0 1 3.6,2.6 Z`} fill="#E5484D" />;
    }
    if (expression === "wow") {
      return <g key={x}><circle cx={x} cy={ey} r={4.2} fill="#fff" /><circle cx={x} cy={ey} r={2.3} fill="#17110D" /></g>;
    }
    if (closed) return <path key={x} d={`M${x - 3.4},${ey + 1} Q${x},${ey - 3.4} ${x + 3.4},${ey + 1}`} stroke="#17110D" strokeWidth={2} fill="none" strokeLinecap="round" />;
    if (face.eyes === 1) return <g key={x}><ellipse cx={x} cy={ey} rx={4} ry={2.9} fill="#fff" /><circle cx={x} cy={ey} r={2.1} fill="#17110D" /><circle cx={x + 0.8} cy={ey - 0.8} r={0.6} fill="#fff" /></g>;
    return (
      <g key={x}>
        <ellipse cx={x} cy={ey} rx={2.3} ry={2.9} fill="#17110D" />
        <circle cx={x + 0.7} cy={ey - 0.9} r={0.6} fill="#fff" />
        {face.eyes === 3 && <path d={`M${x + side * 2},${ey - 2.2} l${side * 2.2},-1.6`} stroke="#17110D" strokeWidth={1.2} strokeLinecap="round" />}
      </g>
    );
  };

  const brow = (x: number, side: -1 | 1) => {
    const y = ey - 6.5 - (expression === "wow" ? 2 : 0);
    const w = face.brows === 2 ? 2.6 : 1.6;
    const d = face.brows === 1 ? `M${x - 3.6},${y + 0.8} Q${x},${y - 2} ${x + 3.6},${y + 0.8}` : `M${x - 3.6},${y + side * -0.2} L${x + 3.6},${y + side * 0.6}`;
    return <path key={`b${x}`} d={d} stroke={face.hair === 0 || face.hair === 8 || face.hair === 9 ? "#2a1d14" : hair} strokeWidth={w} strokeLinecap="round" fill="none" />;
  };

  const mouth = (() => {
    if (expression === "wow") return <ellipse cx={CX} cy={my + 1} rx={3} ry={3.6} fill="#5a1d1d" />;
    if (expression === "laugh") return <g><path d={`M${CX - 7},${my - 1} Q${CX},${my + 11} ${CX + 7},${my - 1} Z`} fill="#5a1d1d" /><path d={`M${CX - 5.5},${my - 0.6} L${CX + 5.5},${my - 0.6} L${CX + 5},${my + 1.6} L${CX - 5},${my + 1.6} Z`} fill="#fff" /></g>;
    const m = expression === "happy" || expression === "love" ? 1 : expression === "wink" || expression === "cool" ? 3 : face.mouth;
    if (m === 1) return <g><path d={`M${CX - 6},${my - 1} Q${CX},${my + 8} ${CX + 6},${my - 1} Z`} fill="#5a1d1d" /><path d={`M${CX - 4.8},${my - 0.6} L${CX + 4.8},${my - 0.6} L${CX + 4.3},${my + 1.4} L${CX - 4.3},${my + 1.4} Z`} fill="#fff" /></g>;
    if (m === 2) return <path d={`M${CX - 4},${my + 1} Q${CX},${my + 3} ${CX + 4},${my + 1}`} stroke={line} strokeWidth={2} fill="none" strokeLinecap="round" />;
    if (m === 3) return <path d={`M${CX - 4.5},${my + 1.5} Q${CX + 1},${my + 4.5} ${CX + 5.5},${my - 0.5}`} stroke={line} strokeWidth={2.2} fill="none" strokeLinecap="round" />;
    return <path d={`M${CX - 5.5},${my} Q${CX},${my + 6} ${CX + 5.5},${my}`} stroke={line} strokeWidth={2.2} fill="none" strokeLinecap="round" />;
  })();

  const beard = (() => {
    const jaw = `M${CX - rx + 1},${cy + 2} C${CX - rx + 2},${cy + ry + 2} ${CX + rx - 2},${cy + ry + 2} ${CX + rx - 1},${cy + 2} C${CX + rx - 6},${my + 8} ${CX - rx + 6},${my + 8} ${CX - rx + 1},${cy + 2} Z`;
    if (face.beard === 1) return <path d={jaw} fill={hair} opacity={0.3} />;
    if (face.beard === 2) return <g><path d={jaw} fill={hair} /><path d={`M${CX - 7},${my - 3} Q${CX},${my - 6} ${CX + 7},${my - 3} Q${CX},${my - 1} ${CX - 7},${my - 3} Z`} fill={hair} /></g>;
    if (face.beard === 3) return <path d={`M${CX - 8},${my - 2} Q${CX},${my - 6.5} ${CX + 8},${my - 2} Q${CX},${my - 2.5} ${CX - 8},${my - 2} Z`} fill={hair} />;
    return null;
  })();

  const specs = (() => {
    if (!glasses) return null;
    const xs = [CX - 8.5, CX + 8.5];
    if (glasses === 3) return <g fill="#17110D">{xs.map((x) => <rect key={x} x={x - 6} y={ey - 4.5} width={12} height={8.5} rx={3.5} />)}<rect x={CX - 3} y={ey - 3} width={6} height={1.6} /></g>;
    return (
      <g fill="none" stroke="#17110D" strokeWidth={1.6}>
        {xs.map((x) => glasses === 1 ? <circle key={x} cx={x} cy={ey} r={5.4} /> : <rect key={x} x={x - 6} y={ey - 4.6} width={12} height={9.2} rx={2} />)}
        <path d={`M${CX - 3},${ey - 0.5} Q${CX},${ey - 2} ${CX + 3},${ey - 0.5}`} />
      </g>
    );
  })();

  const bust = (
    <>
      <path d={`M14,104 C15,86 30,${cy + ry + 9} ${CX},${cy + ry + 9} C70,${cy + ry + 9} 85,86 86,104 Z`} fill={top} />
      <rect x={CX - 7} y={cy + ry - 8} width={14} height={14} rx={5} fill={skinDark} />
      <path d={`M${CX - 7},${cy + ry + 8} L${CX},${cy + ry + 15} L${CX + 7},${cy + ry + 8} Z`} fill={skinDark} />
    </>
  );
  const head = (
    <>
      {[-1, 1].map((s) => <ellipse key={s} cx={CX + s * (rx - 0.5)} cy={cy + 3} rx={4} ry={5.4} fill={skinDark} />)}
      {face.earrings === 1 && [-1, 1].map((s) => <circle key={`e${s}`} cx={CX + s * (rx - 0.5)} cy={cy + 9.5} r={1.8} fill="#E8B923" />)}
      <ellipse cx={CX} cy={cy} rx={rx} ry={ry} fill={skin} />
      {beard}
      {(expression === "happy" || expression === "laugh" || expression === "love") && [-1, 1].map((s) => <ellipse key={`c${s}`} cx={CX + s * 12} cy={my - 3} rx={3.4} ry={2.2} fill="#FF7A7A" opacity={0.35} />)}
      {brow(CX - 8.5, -1)}{brow(CX + 8.5, 1)}
      {eye(CX - 8.5, -1)}{eye(CX + 8.5, 1)}
      <path d={`M${CX - 0.5},${ey + 3} Q${CX - 3.2},${ey + 8} ${CX + 1},${ey + 8.6}`} stroke={skinDark} strokeWidth={1.8} fill="none" strokeLinecap="round" />
      {mouth}
      {specs}
      {front}
    </>
  );
  return { back, bust, head, skin, skinDark, cy, ry };
}

/**
 * The face as a round bust. `framed` draws the round background; leave it off
 * and the face sits on the page like a cut-out.
 */
export function Face({ face, size = 64, expression = "normal", framed = true, title }: {
  face: FaceConfig; size?: number; expression?: Expression; framed?: boolean; title?: string;
}) {
  const clip = useId().replace(/:/g, "");
  const p = headParts(face, expression);
  return (
    <svg viewBox={framed ? "11 8 78 78" : "0 0 100 100"} width={size} height={size} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true} className="block shrink-0">
      <defs><clipPath id={clip}><circle cx="50" cy="47" r="39" /></clipPath></defs>
      <g clipPath={framed ? `url(#${clip})` : undefined}>
        {framed && <rect width="100" height="100" fill={BG[face.bg] || BG[0]} />}
        {p.back}{p.bust}{p.head}
      </g>
    </svg>
  );
}

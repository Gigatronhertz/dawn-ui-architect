/**
 * A whole Karije person: the face from Face.tsx on a body with an outfit,
 * drawn in SVG (120 × 240). Small avatars keep using the round face; the
 * person shows on profiles, in the maker and as chat stickers, posed.
 */
import { useId } from "react";
import { BOTTOM_COLOR, SHOE_COLOR, TOP, headParts, type Expression, type FaceConfig } from "@/components/city/Face";

export type Pose = "stand" | "wave" | "up" | "point" | "thumbs" | "shrug" | "hips" | "head";

type Pt = [number, number];
const BUILD = [
  { sw: 21, ww: 16, hw: 17 }, // slim
  { sw: 24, ww: 19, hw: 19 }, // regular
  { sw: 28, ww: 24, hw: 23 }, // broad
  { sw: 23, ww: 17, hw: 25 }, // curvy
];

function shade(hex: string, by: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(by < 0 ? c + (255 - c) * -by : c * (1 - by))));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
const light = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150;
};
const along = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const line = (pts: Pt[]) => pts.map((p) => p.join(",")).join(" ");

/** Where the elbow and hand go, for one side (s = -1 left, 1 right), from the shoulder. */
function armFor(pose: Pose, s: -1 | 1, sh: Pt, ww: number): { e: Pt; h: Pt } {
  const rel = (dx: number, dy: number): Pt => [sh[0] + s * dx, sh[1] + dy];
  const right = s === 1;
  switch (pose) {
    case "wave": return right ? { e: rel(18, -10), h: rel(16, -36) } : { e: rel(5, 27), h: rel(6, 52) };
    case "up": return { e: rel(14, -18), h: rel(8, -44) };
    case "point": return right ? { e: rel(22, 2), h: rel(44, -4) } : { e: rel(5, 27), h: rel(6, 52) };
    case "thumbs": return right ? { e: rel(8, 26), h: rel(-8, 14) } : { e: rel(5, 27), h: rel(6, 52) };
    case "shrug": return { e: rel(14, 20), h: rel(28, 6) };
    case "hips": return { e: rel(18, 24), h: [60 + s * (ww + 2), 132] };
    case "head": return { e: rel(20, -14), h: [60 + s * 19, 26] };
    default: return { e: rel(5, 27), h: rel(6, 52) };
  }
}

export function Person({ face, height = 240, pose = "stand", expression = "normal", title, ground = true }: {
  face: FaceConfig; height?: number; pose?: Pose; expression?: Expression; title?: string; ground?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const p = headParts(face, expression);
  const { sw, ww, hw } = BUILD[face.build] || BUILD[0];
  const top = TOP[face.top] || TOP[0];
  const topDark = shade(top, 0.22);
  const accent = light(top) ? "#110F0D" : "#F5C518";
  const bc = BOTTOM_COLOR[face.bottomColor] || BOTTOM_COLOR[0];
  const sc = SHOE_COLOR[face.shoeColor] || SHOE_COLOR[0];
  const outfit = face.outfit || 0;
  const dress = outfit === 7, kaftan = outfit === 4, vest = outfit === 6;
  const k = 1.08, head = `translate(${60 - 50 * k} ${42 - p.cy * k}) scale(${k})`;

  // Legs: hips to ankles, feet a little apart.
  const hips: Pt[] = [[60 - hw * 0.5 - 1, 140], [60 + hw * 0.5 + 1, 140]];
  const knees: Pt[] = [[hips[0][0] - 1, 181], [hips[1][0] + 1, 181]];
  const ankles: Pt[] = [[hips[0][0] - 2, 221], [hips[1][0] + 2, 221]];

  const legs = [0, 1].map((i) => <polyline key={`l${i}`} points={line([hips[i], knees[i], ankles[i]])} fill="none" stroke={p.skin} strokeWidth={12} strokeLinecap="round" strokeLinejoin="round" />);

  const bottoms = (() => {
    if (dress) return null;
    const pelvis = <path d={`M${60 - ww - 1},134 L${60 + ww + 1},134 L${60 + hw + 1},152 L${60 - hw - 1},152 Z`} fill={bc} />;
    if (face.bottom === 2) return <path d={`M${60 - ww - 1},132 L${60 + ww + 1},132 L${60 + hw + 10},186 Q60,191 ${60 - hw - 10},186 Z`} fill={bc} />;
    if (face.bottom === 1) return <g>{pelvis}{[0, 1].map((i) => <polyline key={i} points={line([hips[i], along(hips[i], knees[i], 0.85)])} fill="none" stroke={bc} strokeWidth={18} strokeLinecap="butt" />)}</g>;
    return (
      <g>
        {pelvis}
        {[0, 1].map((i) => <polyline key={i} points={line([hips[i], knees[i], along(knees[i], ankles[i], 0.96)])} fill="none" stroke={bc} strokeWidth={face.bottom === 3 ? 15 : 14.5} strokeLinejoin="round" />)}
        {face.bottom === 3 && ankles.map(([x], i) => <rect key={`c${i}`} x={x - 7} y={209} width={14} height={6} rx={2} fill={shade(bc, 0.25)} />)}
        {face.bottom === 0 && <line x1={60} y1={136} x2={60} y2={150} stroke={shade(bc, 0.25)} strokeWidth={1.2} />}
      </g>
    );
  })();

  const shoes = ankles.map(([x, y], i) => {
    const out = i === 0 ? -1 : 1;
    const toe = x + out * 3;
    switch (face.shoes) {
      case 1: return (
        <g key={`s${i}`}>
          <ellipse cx={toe} cy={y + 2} rx={7.5} ry={4} fill={p.skin} />
          <rect x={toe - 8} y={y + 4.5} width={16} height={3} rx={1.5} fill={sc} />
          <rect x={toe - 6} y={y - 1} width={12} height={3} rx={1.5} fill={sc} />
        </g>
      );
      case 2: return (
        <g key={`s${i}`} fill={sc}>
          <rect x={x - 7} y={y - 16} width={14} height={22} rx={3} />
          <ellipse cx={toe} cy={y + 3} rx={9} ry={4.5} />
          <rect x={toe - 9} y={y + 5} width={18} height={2.5} rx={1} fill={shade(sc, 0.35)} />
        </g>
      );
      case 3: return (
        <g key={`s${i}`} fill={sc}>
          <path d={`M${toe - out * 7},${y - 1} L${toe + out * 8},${y + 4} L${toe + out * 8},${y + 7} L${toe - out * 7},${y + 7} Z`} />
          <rect x={toe - out * 7 - 1} y={y + 6} width={2.5} height={5} />
        </g>
      );
      default: return (
        <g key={`s${i}`}>
          <path d={`M${toe - 8},${y + 5} C${toe - 8},${y - 5} ${toe - 3},${y - 5} ${toe},${y - 4} C${toe + 6},${y - 3} ${toe + 9},${y + 1} ${toe + 9},${y + 5} Z`} fill={sc} />
          <rect x={toe - 8.5} y={y + 4} width={18} height={3.5} rx={1.5} fill={light(sc) ? "#C9C2B6" : "#F6F3EC"} />
        </g>
      );
    }
  });

  // The top: shoulders to waist, longer for a kaftan, flared for a dress.
  const shoulderIn = vest ? 7 : 0;
  const hem = kaftan ? 186 : 140;
  const flare = kaftan ? 7 : 1;
  const torso = `M${60 - sw + shoulderIn},88 C${60 - sw + shoulderIn},79 ${60 - sw + shoulderIn + 5},76 ${60 - sw + 12},76 L${60 + sw - 12},76 C${60 + sw - shoulderIn - 5},76 ${60 + sw - shoulderIn},79 ${60 + sw - shoulderIn},88 L${60 + ww + flare},${hem} L${60 - ww - flare},${hem} Z`;
  const fill = outfit === 5 ? `url(#ank${uid})` : top;

  const shoulders: Pt[] = [[60 - sw + 5, 84], [60 + sw - 5, 84]];
  const arms = ([-1, 1] as const).map((s, i) => {
    const sh = shoulders[i];
    const { e, h } = armFor(pose, s, sh, ww);
    const sleeve: Pt[] | null = vest ? null
      : outfit === 1 || outfit === 2 || outfit === 4 ? [sh, e, along(e, h, 0.82)]
      : [sh, along(sh, e, 0.48)];
    return (
      <g key={`a${i}`}>
        <polyline points={line([sh, e, h])} fill="none" stroke={p.skin} strokeWidth={9.5} strokeLinecap="round" strokeLinejoin="round" />
        {sleeve && <polyline points={line(sleeve)} fill="none" stroke={outfit === 5 ? top : top} strokeWidth={13} strokeLinecap="round" strokeLinejoin="round" />}
        {sleeve && outfit === 3 && <polyline points={line([along(sleeve[0], sleeve[1], 0.75), sleeve[1]])} fill="none" stroke={accent} strokeWidth={13} strokeLinecap="butt" />}
        <circle cx={h[0]} cy={h[1]} r={5.2} fill={p.skin} />
        {pose === "thumbs" && s === 1 && <rect x={h[0] - 1.8} y={h[1] - 10} width={3.6} height={8} rx={1.8} fill={p.skin} />}
        {(pose === "wave" && s === 1) && <path d={`M${h[0] - 5},${h[1] - 3} l-1,-6 M${h[0] - 1.5},${h[1] - 5} l0,-6.5 M${h[0] + 2},${h[1] - 5} l1,-6 M${h[0] + 5},${h[1] - 3} l2,-5`} stroke={p.skin} strokeWidth={2.6} strokeLinecap="round" />}
      </g>
    );
  });

  const details = (() => {
    switch (outfit) {
      case 1: return (
        <g>
          <path d={`M53,76 L60,85 L56,89 Z M67,76 L60,85 L64,89 Z`} fill={shade(top, -0.5)} />
          {[96, 106, 116, 126].map((y) => <circle key={y} cx={60} cy={y} r={1.1} fill={topDark} />)}
        </g>
      );
      case 2: return (
        <g>
          <path d={`M50,76 Q60,90 70,76`} fill="none" stroke={topDark} strokeWidth={4} strokeLinecap="round" />
          <path d={`M57,82 L56,96 M63,82 L64,96`} stroke={shade(top, -0.6)} strokeWidth={1.4} strokeLinecap="round" />
          <rect x={48} y={114} width={24} height={14} rx={5} fill={topDark} />
        </g>
      );
      case 3: return <text x={60} y={118} textAnchor="middle" fontFamily="Fredoka, Nunito, sans-serif" fontWeight={600} fontSize={20} fill={accent}>10</text>;
      case 4: return (
        <g fill="#E8B923">
          {[0, 1, 2, 3, 4, 5].map((i) => <circle key={`k${i}`} cx={54 + i * 1.2} cy={80 + i * 4} r={1.1} />)}
          {[0, 1, 2, 3, 4, 5].map((i) => <circle key={`m${i}`} cx={66 - i * 1.2} cy={80 + i * 4} r={1.1} />)}
          <rect x={59.2} y={100} width={1.6} height={30} />
        </g>
      );
      case 7: return <rect x={60 - ww - 1} y={128} width={2 * ww + 2} height={4} fill={topDark} />;
      default: return <path d={`M53,76 Q60,83 67,76`} fill="none" stroke={topDark} strokeWidth={2.4} />;
    }
  })();

  return (
    <svg viewBox="0 -10 120 250" width={height * 0.48} height={height} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true} className="block shrink-0 overflow-visible">
      {outfit === 5 && (
        <defs>
          <pattern id={`ank${uid}`} width="12" height="12" patternUnits="userSpaceOnUse">
            <rect width="12" height="12" fill={top} />
            <circle cx="6" cy="6" r="3.2" fill={accent} />
            <circle cx="6" cy="6" r="1.4" fill={top} />
            <path d="M0,0 L3,0 L0,3 Z M12,12 L9,12 L12,9 Z M12,0 L12,3 L9,0 Z M0,12 L0,9 L3,12 Z" fill={light(top) ? "#FF7A45" : "#FF5C8A"} />
          </pattern>
        </defs>
      )}
      {ground && <ellipse cx={60} cy={231} rx={30} ry={4} fill="#000" opacity={0.12} />}
      <g transform={head}>{p.back}</g>
      <rect x={54} y={54} width={12} height={24} rx={5} fill={p.skinDark} />
      {legs}
      {bottoms}
      {shoes}
      {dress && <path d={`M${60 - ww - 1},132 L${60 + ww + 1},132 L${60 + hw + 14},192 Q60,198 ${60 - hw - 14},192 Z`} fill={top} />}
      <path d={torso} fill={fill} />
      {details}
      {arms}
      <g transform={head}>{p.head}</g>
    </svg>
  );
}

/** Stickers for chat: the sender's own person, posed, with a few words. */
export const STICKERS: { id: string; text: string; expression: Expression; pose: Pose }[] = [
  { id: "omw", text: "On my way", expression: "happy", pose: "wave" },
  { id: "omo", text: "Omo!", expression: "wow", pose: "head" },
  { id: "lol", text: "LOL", expression: "laugh", pose: "hips" },
  { id: "buying", text: "Who's buying?", expression: "wink", pose: "point" },
  { id: "letsgo", text: "Let's go!", expression: "cool", pose: "up" },
  { id: "love", text: "Love it", expression: "love", pose: "thumbs" },
  { id: "nowahala", text: "No wahala", expression: "happy", pose: "shrug" },
  { id: "here", text: "I'm here", expression: "normal", pose: "wave" },
];

export function Sticker({ face, id, height = 180 }: { face: FaceConfig; id: string; height?: number }) {
  const s = STICKERS.find((x) => x.id === id) || STICKERS[0];
  return (
    <figure className="kj-sticker" style={{ width: height / 2 + 40, fontSize: Math.max(13, height / 9) }} aria-label={`Sticker: ${s.text}`} role="img">
      <span className="flex justify-center"><Person face={face} height={height} expression={s.expression} pose={s.pose} ground={false} /></span>
      <figcaption aria-hidden="true">{s.text}</figcaption>
    </figure>
  );
}

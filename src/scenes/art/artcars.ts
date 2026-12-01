import * as THREE from "three";
import { dustBlend } from "./dust/dust.glsl";

/**
 * The art cars of the Tanit world, of our own design, made only of light: points of LED and lines of EL wire (wire
 * that glows all along), on low platforms whose LED strips chase round them. Drawn as THREE.Points over a shader scene
 * (defineShaderScene's overlay), each car placed by the scene; their shapes move on the graphics card (the lotus
 * opens, the jellyfish beats, the whale's tail sways, the sails breathe).
 *  - La Lune de Tanit: a great crescent, horns up, an LED matrix in gold, the moon's disc above it, turning, haloed.
 *  - La Baleine: a whale of ribs, spine, throat grooves and long fins; its blowhole shoots fire.
 *  - Le Lotus: two rings of petals that open through the build, a seed pod of gold in their heart.
 *  - La Méduse: a bell of light beating slowly, strings of LEDs trailing under it.
 *  - Le Galion: a hull of lines, three masts and their sails of LEDs, lanterns at its stern, fire from its mast tops.
 */

export type V3 = [number, number, number];

export const LUNE = 0;
export const BALEINE = 1;
export const LOTUS = 2;
export const MEDUSE = 3;
export const GALION = 4;

/** Each car's colours (linear light): its main one, its second. */
export const CAR_COLORS: [V3, V3][] = [
  [
    [1, 0.7, 0.3],
    [0.75, 0.85, 1],
  ],
  [
    [0.2, 0.6, 1],
    [0.35, 1, 0.9],
  ],
  [
    [1, 0.25, 0.62],
    [1, 0.72, 0.45],
  ],
  [
    [0.62, 0.3, 1],
    [0.25, 0.95, 1],
  ],
  [
    [1, 0.58, 0.24],
    [1, 0.86, 0.6],
  ],
];

/** Each car's length (m, along its way: its front toward -z) and height. */
export const CAR_LEN = [7, 11.5, 7, 7, 15];
export const CAR_HEIGHT = [7.6, 4.8, 4.6, 7.4, 13];

/** Where each car's flame cannons stand (local: x across, y up, z along, its front toward -z). */
export const CAR_JETS: V3[][] = [[], [[0, 4.25, -3.5]], [], [], [[0, 12.05, -3.6], [0, 13.05, 0.2], [0, 10.7, 3.8]]];

/**
 * The kinds of light: EL wire; LEDs on a strip, a chase running along it; bulbs; LEDs mapped over a surface, waves of
 * colour running over it (its pattern's phase at each point in `s`).
 */
const EL = 0, LED = 1, BULB = 2, MAP = 3;
/** How far apart the points along an EL wire are (m). */
const WIRE = 0.035;

const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mixC = (a: V3, b: V3, t: number): V3 => lerp(a, b, t);
const curve = (n: number, f: (t: number) => V3): V3[] => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Points every `spacing` metres along a polyline, with how far along it each one is. */
function walk(pts: V3[], spacing: number, fn: (q: V3, s: number) => void) {
  let carry = 0, s = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], L = dist(a, b);
    let t = carry;
    for (; t <= L; t += spacing) fn(L > 0 ? lerp(a, b, t / L) : a, s + t);
    carry = t - L;
    s += L;
  }
}

/** The points of the cars, as they are built: their attributes. */
class Build {
  pos: number[] = [];
  p: number[] = [];
  c: number[] = [];
  x: number[] = [];
  car = 0;

  /** One point: where (or its shape's parameters), how it moves, where along its strip, its colour and kind. */
  pt(q: V3, mode: number, s: number, col: V3, type: number, x: number[] = [0, 0, 0, 0], spacing = WIRE) {
    this.pos.push(q[0], q[1], q[2]);
    this.p.push(this.car, mode, s, spacing);
    this.c.push(col[0], col[1], col[2], type);
    this.x.push(x[0], x[1], x[2], x[3]);
  }

  /** EL wire along a polyline (mode: how it moves, x: its parameters for each point). */
  wire(pts: V3[], col: V3, s0 = 0, mode = 0, x?: (q: V3) => number[]) {
    walk(pts, WIRE, (q, s) => this.pt(q, mode, s0 + s, col, EL, x?.(q)));
  }

  /** LEDs (or bulbs) along a polyline, every `spacing` metres. */
  dots(pts: V3[], col: V3, spacing: number, type = LED, s0 = 0, mode = 0, x?: (q: V3) => number[]) {
    walk(pts, spacing, (q, s) => this.pt(q, mode, s0 + s, col, type, x?.(q), spacing));
  }

  /** Mapped LEDs along a polyline every `spacing` metres, each with its pattern's phase. */
  map(pts: V3[], col: V3, spacing: number, phase: (q: V3) => number, mode = 0, x?: (q: V3) => number[]) {
    walk(pts, spacing, (q) => this.pt(q, mode, phase(q), col, MAP, x?.(q), spacing));
  }

  /** The platform: a rounded rectangle of LED strip at deck height and a dimmer one under it. */
  deck(L: number, W: number, y: number, col: V3) {
    const r = Math.min(W, L) * 0.3;
    const ring = (yy: number, k: number) => {
      const pts: V3[] = [];
      const corners: [number, number, number][] = [
        [W / 2 - r, -L / 2 + r, -Math.PI / 2],
        [W / 2 - r, L / 2 - r, 0],
        [-W / 2 + r, L / 2 - r, Math.PI / 2],
        [-W / 2 + r, -L / 2 + r, Math.PI],
      ];
      for (const [cx, cz, a0] of corners) for (let i = 0; i <= 8; i++) {
        const a = a0 + (i / 8) * (Math.PI / 2);
        pts.push([cx + Math.cos(a) * r * k, yy, cz + Math.sin(a) * r * k]);
      }
      pts.push(pts[0]);
      return pts;
    };
    this.dots(ring(y, 1), col, 0.09);
    this.dots(ring(y - 0.45, 0.9), mixC(col, [0.3, 0.3, 0.3], 0.3), 0.14);
  }
}

/** La Lune de Tanit: the crescent horns up (an LED matrix on both faces, wire round it), the disc above, turning. */
function lune(b: Build) {
  const [c1, c2] = CAR_COLORS[LUNE];
  b.deck(6.5, 3.4, 1.1, c1);
  const R = 2.8, cy = 4.4, r = 2.4, iy = 5.3;
  const outer = (f: number): V3 => [0, cy - R * Math.cos(f), R * Math.sin(f)];
  const inner = (f: number): V3 => [0, iy - r * Math.cos(f), r * Math.sin(f)];
  const fo = 2.181, fi = 1.869;
  for (const x of [-0.12, 0.12]) {
    const o = curve(90, (t) => outer(-fo + 2 * fo * t)).map((q): V3 => [x, q[1], q[2]]);
    const i = curve(80, (t) => inner(fi - 2 * fi * t)).map((q): V3 => [x, q[1], q[2]]);
    b.wire([...o, ...i, o[0]], mixC(c1, [1, 1, 1], 0.45));
    // the matrix: LEDs filling the crescent
    for (let y = 1.6; y < 6.1; y += 0.13)
      for (let z = -2.8; z <= 2.8; z += 0.13) {
        const inO = z * z + (y - cy) * (y - cy) < (R - 0.06) * (R - 0.06);
        const outI = z * z + (y - iy) * (y - iy) > (r + 0.06) * (r + 0.06);
        // (ripples of light spreading from the crescent's heart)
        if (inO && outI) b.pt([x, y, z], 0, Math.hypot(z, y - iy) * 4, [c1[0] * 1.6, c1[1] * 1.6, c1[2] * 1.6], MAP, [0, 0, 0, 0], 0.13);
      }
  }
  // its edge, joining the faces at the tips and the bottom
  for (const f of [-fo, 0, fo]) b.wire([[-0.12, ...outer(f).slice(1)] as V3, [0.12, ...outer(f).slice(1)] as V3], c1);
  // the disc above: a globe of LEDs, turning slowly; a halo of rays round it
  const C: V3 = [0, 6.45, 0];
  const n = 520;
  for (let k = 0; k < n; k++) {
    const y = 1 - (2 * (k + 0.5)) / n, rr = Math.sqrt(1 - y * y), a = k * 2.39996;
    b.pt([rr * Math.cos(a) * 0.95, y * 0.95, rr * Math.sin(a) * 0.95], 6, y * 4, mixC(c2, [1, 1, 1], 0.4), LED, [C[0], C[1], C[2], 0.25], 0.16);
  }
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const d: V3 = [0, Math.cos(a), Math.sin(a)];
    b.wire([[0, C[1] + d[1] * 1.2, d[2] * 1.2], [0, C[1] + d[1] * (k % 2 ? 1.6 : 1.9), d[2] * (k % 2 ? 1.6 : 1.9)]], c2, k);
  }
}

/** La Baleine: ribs, spine, belly, throat grooves, mouth, eye, long fins, flukes; its tail sways (mode 4). */
function baleine(b: Build) {
  const [c1, c2] = CAR_COLORS[BALEINE];
  b.deck(9, 3.2, 0.9, c1);
  const z0 = -5.2, z1 = 4.2;
  const zs = (s: number) => z0 + (z1 - z0) * s;
  // the body's radius along it: a blunt, rounded head, the body tapering to the tail's stock
  const rad = (s: number) => {
    const u = Math.min(Math.max(s, 0), 1);
    if (u < 0.3) return Math.max(0.05, 1.55 * Math.sqrt(1 - ((0.3 - u) / 0.3) ** 2) ** 0.8);
    return Math.max(0.16, 1.55 * Math.pow(1 - Math.pow((u - 0.3) / 0.7, 1.7), 0.75));
  };
  const yc = (s: number) => 2.7 + 0.25 * Math.sin(Math.PI * s);
  // how much a point sways with the tail: none at the head, all of it on the flukes
  const flex = (q: V3) => [Math.min(1, Math.pow(smooth(0.5, 1, (q[2] - z0) / (z1 - z0)), 2) + Math.max(0, q[2] - z1) * 0.6), 0, 0, 0];
  const at = (s: number, phi: number, k = 1): V3 => [rad(s) * 0.82 * Math.sin(phi) * k, yc(s) + rad(s) * Math.cos(phi) * k, zs(s)];
  // the ribs: rings round the body
  // the ribs: rings of mapped LEDs, waves of colour running down the body from the head to the tail
  for (let i = 0; i < 13; i++) {
    const s = 0.12 + (0.7 * i) / 12;
    b.map(curve(64, (t) => at(s, t * Math.PI * 2)), c1, 0.07, (q) => -q[2] * 1.1 + Math.abs(q[1] - yc(s)) * 0.6, 4, flex);
  }
  // the spine, the belly, the flanks
  b.wire(curve(120, (t) => at(t, 0)), mixC(c2, [1, 1, 1], 0.4), 0, 4, flex);
  b.dots(curve(120, (t) => at(t, 0, 1.04)), [1, 1, 1], 0.26, LED, 0, 4, flex);
  b.wire(curve(120, (t) => at(t, Math.PI)), c2, 0, 4, flex);
  // the throat grooves, under the head
  for (let k = -2; k <= 2; k++) b.wire(curve(50, (t) => at(0.04 + 0.42 * t, Math.PI + k * 0.22, 1.01)), c2, k * 3);
  // the mouth along each side, the eye
  for (const side of [-1, 1]) {
    b.wire(curve(40, (t) => at(0.01 + 0.3 * t, side * (Math.PI * 0.62 + 0.15 * t), 1.01)), mixC(c2, [1, 1, 1], 0.5));
    const e = at(0.3, side * Math.PI * 0.55, 1.02);
    for (let k = 0; k < 10; k++) b.pt([e[0] + (Math.random() - 0.5) * 0.08, e[1] + (Math.random() - 0.5) * 0.08, e[2] + (Math.random() - 0.5) * 0.08], 0, k, [1, 1, 1], BULB, [0, 0, 0, 0], 0.1);
    // the long fin: from the lower flank, out, down and back
    const r0 = at(0.32, side * Math.PI * 0.7, 1), r1 = at(0.42, side * Math.PI * 0.72, 1);
    const tip: V3 = [r0[0] + side * 2.6, r0[1] - 1.3, r0[2] + 2];
    const fin = [r0, ...curve(20, (t) => lerp(lerp(r0, [r0[0] + side * 1.6, r0[1] - 0.4, r0[2] + 0.5], t), lerp([r0[0] + side * 1.6, r0[1] - 0.4, r0[2] + 0.5], tip, t), t)), ...curve(20, (t) => lerp(lerp(tip, [r1[0] + side * 1.3, r1[1] - 1, r1[2] + 1.4], t), lerp([r1[0] + side * 1.3, r1[1] - 1, r1[2] + 1.4], r1, t), t))];
    b.wire(fin, c1);
  }
  // the dorsal fin, the flukes (swaying with the tail)
  const d0 = at(0.68, 0), d1 = at(0.78, 0);
  b.wire([d0, [0, d0[1] + 0.55, d0[2] + 0.55], d1], c1, 0, 4, flex);
  const yt = yc(1);
  const fl: V3[] = [];
  for (const side of [-1, 1]) {
    const half: V3[] = [
      [0, yt, z1 - 0.2],
      [side * 1.0, yt, z1 + 0.45],
      [side * 2.0, yt + 0.05, z1 + 1.0],
      [side * 2.4, yt + 0.12, z1 + 1.45],
      [side * 1.6, yt + 0.05, z1 + 1.3],
      [side * 0.35, yt, z1 + 1.05],
      [0, yt, z1 + 1.2],
    ];
    fl.push(...(side < 0 ? half : half.reverse()));
  }
  b.wire(fl, mixC(c1, c2, 0.4), 0, 4, flex);
}

/** Le Lotus: two rings of petals (mode 1: they open with the car's own uOpen), the seed pod, the stamens. */
function lotus(b: Build) {
  const [c1, c2] = CAR_COLORS[LOTUS];
  b.deck(6, 5, 1.0, c1);
  const rings = [
    { n: 8, len: 2.3, w: 0.55, off: 0, col: mixC(c1, [1, 0.9, 0.95], 0.55) },
    { n: 10, len: 3.0, w: 0.75, off: Math.PI / 10, col: c1 },
  ];
  rings.forEach((ring, ri) => {
    for (let k = 0; k < ring.n; k++) {
      const az = ring.off + (k / ring.n) * Math.PI * 2;
      const half = (t: number) => ring.w * Math.pow(Math.sin(Math.PI * t), 0.75) * (1 - 0.35 * t);
      const outline: V3[] = [...curve(40, (t) => [half(t), t * ring.len, 0] as V3), ...curve(40, (t) => [-half(1 - t), (1 - t) * ring.len, 0] as V3)];
      // (each point's place on its petal: across it, along it; the shader stands the petal up and opens it)
      b.wire(outline, ring.col, k, 1, (q) => [q[0], q[1], az, ri]);
      b.wire(curve(20, (t) => [0, t * ring.len * 0.9, 0]), c2, k, 1, (q) => [q[0], q[1], az, ri]);
      b.pt([0, 0, 0], 1, k, [1, 0.85, 0.5], BULB, [0, ring.len, az, ri], 0.1);
    }
  });
  // the seed pod: a dome of gold LEDs; the stamens round it
  for (let k = 0; k < 160; k++) {
    const y = k / 160, rr = Math.sqrt(1 - y * y), a = k * 2.39996;
    b.pt([rr * Math.cos(a) * 0.5, 1.35 + y * 0.45, rr * Math.sin(a) * 0.5], 0, y * 5, mixC(c2, [0.8, 1, 0.4], 0.3), LED, [0, 0, 0, 0], 0.12);
  }
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2;
    b.wire([[Math.cos(a) * 0.55, 1.4, Math.sin(a) * 0.55], [Math.cos(a) * 0.78, 2.15, Math.sin(a) * 0.78]], c2, k);
  }
}

/** La Méduse: its bell (mode 2: meridians of wire, rings of LEDs, bulbs on its rim), its strings (mode 3), its arms. */
function meduse(b: Build) {
  const [c1, c2] = CAR_COLORS[MEDUSE];
  b.deck(6, 3.6, 1.0, c1);
  const R = 2.4, yb = 5.6, PH = 1.45;
  const bell = (th: number, ph: number) => [th, ph, R, yb];
  for (let k = 0; k < 24; k++) {
    const th = (k / 24) * Math.PI * 2;
    b.map(curve(50, (t) => [th, t * PH, 0] as V3), c1, 0.03, (q) => q[1] * 7, 2, (q) => bell(q[0], q[1]));
  }
  b.wire(curve(160, (t) => [t * Math.PI * 2, PH, 0] as V3), c1, 0, 2, (q) => bell(q[0], q[1]));
  [0.5, 0.85, 1.15].forEach((ph, i) => {
    b.dots(curve(120, (t) => [t * Math.PI * 2, ph, 0] as V3), c2, 0.05, LED, i * 4, 2, (q) => bell(q[0], q[1]));
  });
  b.dots(curve(160, (t) => [t * Math.PI * 2, PH, 0] as V3), [0.9, 0.95, 1], 0.025, BULB, 0, 2, (q) => bell(q[0], q[1]));
  // the strings of LEDs hanging from the rim, trailing
  const rim = R * Math.sin(PH);
  for (let k = 0; k < 28; k++) {
    const th = ((k + 0.5) / 28) * Math.PI * 2;
    const len = 3.6 + 0.8 * ((k * 7) % 5) / 4;
    const seed = k * 1.7;
    b.dots(curve(40, (t) => [th, t * len, 0] as V3), k % 2 ? c1 : c2, 0.12, LED, 0, 3, (q) => [q[0], q[1], rim * 0.97, seed]);
  }
  // the arms under its heart: frilled ribbons of wire, down to the platform
  for (let k = 0; k < 4; k++) {
    const th = (k / 4) * Math.PI * 2 + 0.4;
    b.wire(curve(60, (t) => [th + 0.6 * Math.sin(t * 9 + k), t * 4.4, 0] as V3), mixC(c1, [0.1, 0.1, 0.2], 0.55), k, 3, (q) => [q[0], q[1], 0.35 + 0.1 * Math.sin(q[1] * 6 + k), k * 3.1]);
  }
}

/** Le Galion: hull of lines, gunports, bowsprit, masts and yards, sails of LEDs (mode 5), rigging, stern lanterns. */
function galion(b: Build) {
  const [c1, c2] = CAR_COLORS[GALION];
  const zb = -6.2, ze = 5.6;
  const zs = (s: number) => zb + (ze - zb) * s;
  const W = (s: number) => 1.9 * Math.pow(Math.min(1, s / 0.38), 0.55) - 0.45 * smooth(0.82, 1, s);
  const sheer = (s: number) => 2.4 + 1.0 * Math.pow(1 - s, 3) + 1.3 * smooth(0.76, 0.96, s);
  const yk = 0.75;
  const hull = (s: number, f: number, side: number): V3 => [side * W(s) * Math.pow(Math.sin((Math.PI / 2) * f), 0.6), yk + (sheer(s) - yk) * f, zs(s)];
  for (const side of [-1, 1]) {
    [0.3, 0.55, 0.8].forEach((f, i) => b.wire(curve(100, (t) => hull(t, f, side)), c1, i * 2));
    b.wire(curve(100, (t) => hull(t, 1, side)), mixC(c1, [1, 1, 1], 0.4));
    // the gunports
    b.dots(curve(100, (t) => hull(0.12 + 0.7 * t, 0.66, side)), [1, 0.75, 0.4], 0.85, BULB, side * 7);
  }
  b.wire(curve(100, (t) => hull(t, 0, 1)), c1);
  // stem and transom
  for (const s of [0, 1]) b.wire(curve(30, (t) => (t < 0.5 ? hull(s, 1 - t * 2, -1) : hull(s, (t - 0.5) * 2, 1))), c1);
  // the stern castle's rail and lanterns
  b.wire(curve(40, (t) => [W(0.86) * (t * 2 - 1), sheer(0.95) + 0.9, zs(0.9)] as V3), c2);
  for (const x of [-1.1, 0, 1.1]) for (let k = 0; k < 8; k++) b.pt([x + (Math.random() - 0.5) * 0.1, sheer(0.97) + 1.4 + (Math.random() - 0.5) * 0.15, ze + 0.15], 0, k, [1, 0.7, 0.35], BULB, [0, 0, 0, 0], 0.1);
  // the bowsprit
  const bow = hull(0, 1, 1);
  const bsp: V3 = [0, bow[1] + 1.6, zb - 3.2];
  b.wire([[0, bow[1], bow[2]], bsp], c2);
  // the masts, their yards and sails
  const masts = [
    { z: -3.6, h: 9.0 },
    { z: 0.2, h: 10.4 },
    { z: 3.8, h: 7.6 },
  ];
  const tops: V3[] = [];
  masts.forEach((m, mi) => {
    const s = (m.z - zb) / (ze - zb);
    const deck = sheer(s) - 0.1;
    const top: V3 = [0, deck + m.h, m.z];
    tops.push(top);
    b.wire([[0, deck, m.z], top], mixC(c2, [1, 1, 1], 0.3));
    const levels = mi === 2 ? [0.25, 0.62, 0.92] : [0.18, 0.5, 0.76, 0.95];
    for (let l = 0; l + 1 < levels.length; l++) {
      const ya = deck + m.h * levels[l + 1], yb = deck + m.h * levels[l] + 0.3;
      const wa = (mi === 2 ? 1.9 : 2.6) * (1 - 0.18 * l), wb = (mi === 2 ? 2.2 : 3.1) * (1 - 0.18 * l);
      b.wire([[-wa - 0.2, ya, m.z], [wa + 0.2, ya, m.z]], c2, l);
      // the sail: bellied forward, an LED grid
      const sail = (u: number, v: number): V3 => {
        const w = wa + (wb - wa) * v;
        return [u * w, ya + (yb - ya) * v, m.z - 0.75 * (1 - u * u) * Math.sin(Math.PI * (0.15 + 0.85 * v))];
      };
      const bel = (q: V3) => [Math.max(0, m.z - q[2]), 0, 0, 0];
      // (ripples of light blowing across it like the wind)
      for (let v = 0; v <= 1.001; v += 0.055) for (let u = -1; u <= 1.001; u += 0.05) b.pt(sail(u, v), 5, u * 2.5 + v * 4 + mi * 2 + l * 1.3, [c2[0] * 0.55, c2[1] * 0.55, c2[2] * 0.55], MAP, bel(sail(u, v)), 0.15);
      b.wire([...curve(16, (t) => sail(-1, t)), ...curve(16, (t) => sail(-1 + 2 * t, 1)), ...curve(16, (t) => sail(1, 1 - t))], mixC(c2, c1, 0.3), l, 5, bel);
    }
    // the shrouds down to the rails
    for (const side of [-1, 1]) for (const dz of [-0.6, 0.6]) b.wire([[0, deck + m.h * 0.78, m.z], hull(Math.min(1, Math.max(0, s + dz / (ze - zb))), 1, side)], [0.16, 0.13, 0.1]);
  });
  // the stays: bowsprit to the fore top, top to top
  b.wire([bsp, tops[0]], [0.16, 0.13, 0.1]);
  b.wire([tops[0], tops[1]], [0.16, 0.13, 0.1]);
  b.wire([tops[1], tops[2]], [0.16, 0.13, 0.1]);
  b.wire([tops[2], [0, sheer(1) + 0.9, ze]], [0.16, 0.13, 0.1]);
}

const SHAPES = [lune, baleine, lotus, meduse, galion];

const VERT = (n: number) => /* glsl */ `
#define NCAR ${n}
uniform float uTime;
uniform float uHat;
uniform vec2 uRes;
/** Each car: where it is (x, z), its heading, how lit it is; its own motion (the lotus open, the bell's beat). */
uniform vec4 uCarT[NCAR];
uniform vec4 uCarS[NCAR];
uniform vec3 uCarC2[NCAR];
/** Since the last kick (s); the drop's flash (1 → 0); the chase's speed; the colours' drift (the hats); brightness. */
uniform float uKickT;
uniform float uFlash;
uniform float uChase;
uniform float uHue;
uniform float uGain;
attribute vec4 aP;
attribute vec4 aC;
attribute vec4 aX;
out vec3 vCol;
float hashU(uint x) {
  x ^= x >> 16; x *= 0x7feb352dU; x ^= x >> 15; x *= 0x846ca68bU; x ^= x >> 16;
  return float(x) / 4294967295.;
}
void main() {
  int car = int(aP.x + .5);
  int mode = int(aP.y + .5);
  vec4 T = uCarT[car];
  vec4 S = uCarS[car];
  if (T.w <= .001) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; vCol = vec3(0.); return; }
  vec3 p = position;
  if (mode == 1) {
    // a lotus petal: stood up on its ring and tilted out as it opens
    float ring = aX.w;
    float th = mix(mix(.1, .3, ring), mix(.8, 1.25, ring), S.x);
    vec2 ru = vec2(sin(th), cos(th)) * aX.y + vec2(cos(th), -sin(th)) * .35 * aX.x * aX.x;
    vec3 rad = vec3(cos(aX.z), 0., sin(aX.z)), tng = vec3(-sin(aX.z), 0., cos(aX.z));
    p = rad * (mix(.35, .75, ring) + ru.x) + vec3(0., 1.3 + ru.y, 0.) + tng * aX.x;
  } else if (mode == 2) {
    // the bell, beating: its rim draws in and up
    float sq = 1. - .14 * S.y * smoothstep(.4, 1.45, aX.y);
    p = vec3(aX.z * sin(aX.y) * cos(aX.x) * sq, aX.w + aX.z * .75 * cos(aX.y) + .25 * S.y * smoothstep(.6, 1.45, aX.y), aX.z * sin(aX.y) * sin(aX.x) * sq);
  } else if (mode == 3) {
    // its strings: hanging from the rim, swaying, trailing behind as it goes
    float l = position.y, k = l / 4.4;
    float r = aX.z * (1. - .14 * S.y);
    float sw = sin(uTime * 1.1 - l * 1.3 + aX.w) * .3 * pow(k, 1.3);
    float sw2 = cos(uTime * .8 - l * 1.1 + aX.w * 1.7) * .2 * pow(k, 1.3);
    p = vec3(r * cos(aX.x) + sw, 5.75 - l + .25 * S.y * (1. - k), r * sin(aX.x) + sw2 + .4 * k * k);
  } else if (mode == 4) {
    // the whale's tail, beating slowly
    p.y += aX.x * .5 * sin(uTime * .9 + float(car));
  } else if (mode == 5) {
    // a sail breathing in the wind
    p.z -= aX.x * .2 * (1. + sin(uTime * .7 + float(car) + p.y * .3));
  } else if (mode == 6) {
    // a globe turning round its axis
    float a = uTime * aX.w, c = cos(a), s = sin(a);
    p = aX.xyz + vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
  }
  // the car rocking over the crust
  p.y += .025 * sin(uTime * 2.3 + float(car) * 1.7);
  float ch = cos(T.z), sh = sin(T.z);
  vec3 w = vec3(T.x + p.x * ch - p.z * sh, p.y, T.y + p.x * sh + p.z * ch);

  uint id = uint(gl_VertexID);
  float h1 = hashU(id);
  float type = aC.w, s = aP.z;
  // the kick: a band of light running along the car, front to back
  float wave = exp(-pow(p.z + 7. - uKickT * 22., 2.) * .5) * exp(-uKickT * 1.2);
  vec3 col = aC.rgb;
  // the car's second colour, as bright as this point's own
  vec3 col2 = uCarC2[car] * max(max(col.r, col.g), col.b);
  float b;
  if (type < .5) {
    // EL wire: a slow swell of light running along the car
    b = .45 + .7 * pow(.5 + .5 * sin(p.z * .55 + p.y * .2 - uTime * 1.6), 2.);
  } else if (type > 2.5) {
    // mapped LEDs: waves of colour running over the surface
    float wv = .5 + .5 * sin(s - uTime * (1.2 + .25 * uChase));
    b = .25 + 1.5 * wv * wv * wv;
    col = mix(col, col2, smoothstep(.2, .9, .5 + .5 * sin(s * .37 + uHue)));
    b *= 1. + 1.2 * step(.96, fract(h1 * 13. + floor(uTime * 8.) * .31)) * uHat;
  } else if (type < 1.5) {
    // LEDs: a chase along their strip, the colours gliding on the hats, a glint here and there
    float run = pow(.5 + .5 * sin(s * 5. - uTime * uChase), 6.);
    b = .3 + 1.5 * run;
    col = mix(col, col2, .5 + .5 * sin(s * 1.3 + uHue));
    b *= 1. + 1.5 * step(.94, fract(h1 * 13. + floor(uTime * 8.) * .31)) * uHat;
  } else {
    // bulbs: warm, flickering a little
    b = 1.8 + .25 * sin(uTime * 7. + h1 * 30.);
  }
  b += 2. * wave;
  // the drop: everything flashes, chasing fast
  b *= 1. + uFlash * (.6 + 2. * pow(.5 + .5 * sin(s * 3. - uTime * 14.), 2.));
  vec4 vp = viewMatrix * vec4(w, 1.);
  float z = max(-vp.z, .05);
  float pxm = projectionMatrix[1][1] * .5 * uRes.y / z;
  float size, k;
  if (type < .5) {
    // a wire: its points overlap into a line whose light per pixel stays the same near and far
    float sp = aP.w * pxm;
    size = max(1.6, 1.7 * sp);
    k = 1.7 * sp / size;
  } else {
    // points of light, never under two pixels: a surface of them keeps its light per pixel of it, a strip per pixel
    // along it, near and far (near, bright dots with the dark between them; far, they merge, each giving less); a
    // bulb keeps its own light, less where they crowd together on the screen
    // (a point's own light, the integral of its spot: .26 × size²)
    float sp = aP.w * pxm;
    if (type > 2.5) {
      size = max(2.2, .07 * pxm);
      k = .32 * (sp / size) * (sp / size) / .26;
    } else if (type > 1.5) {
      size = max(2.2, .12 * pxm);
      k = 4. * max((2.2 / size) * (2.2 / size), .25) * min(1., sp / size);
    } else {
      size = max(2.2, .07 * pxm);
      k = .9 * (sp / size) / .26;
    }
  }
  vCol = col * b * k * T.w * uGain;
  gl_PointSize = size;
  gl_Position = projectionMatrix * vp;
}
`;

const FRAG = /* glsl */ `
in vec3 vCol;
void main() {
  vec2 c = gl_PointCoord - .5;
  gl_FragColor = vec4(vCol * exp(-dot(c, c) * 12.), 1.);
}
`;

/**
 * Art cars of light: build them once (their kinds, in order), then place each every frame (where, heading, how lit)
 * and drive their motion (open: the lotus; beat: the jellyfish).
 */
export class ArtCars {
  readonly object: THREE.Points;
  readonly uniforms: Record<string, THREE.IUniform>;
  private readonly at: { x: number; z: number; h: number }[];

  constructor(
    readonly kinds: number[],
    scene: Record<string, THREE.IUniform>,
    opts: { depth?: boolean } = {},
  ) {
    const b = new Build();
    kinds.forEach((k, i) => {
      b.car = i;
      SHAPES[k](b);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(b.pos), 3));
    geo.setAttribute("aP", new THREE.BufferAttribute(new Float32Array(b.p), 4));
    geo.setAttribute("aC", new THREE.BufferAttribute(new Float32Array(b.c), 4));
    geo.setAttribute("aX", new THREE.BufferAttribute(new Float32Array(b.x), 4));
    const n = kinds.length;
    this.at = kinds.map(() => ({ x: 0, z: 0, h: 0 }));
    this.uniforms = {
      ...scene,
      uCarT: { value: Array.from({ length: n }, () => new THREE.Vector4()) },
      uCarS: { value: Array.from({ length: n }, () => new THREE.Vector4()) },
      uCarC2: { value: kinds.map((k) => new THREE.Vector3(...CAR_COLORS[k][1])) },
      uKickT: { value: 9 },
      uFlash: { value: 0 },
      uChase: { value: 4 },
      uHue: { value: 0 },
      uGain: { value: 1 },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT(n), fragmentShader: FRAG, ...dustBlend(opts.depth) });
    this.object = new THREE.Points(geo, mat);
    this.object.frustumCulled = false;
  }

  /** How many points of light the cars hold. */
  get points() {
    return this.object.geometry.getAttribute("position").count;
  }

  /** Car i: where (x, z), its heading (0: its front toward -z), how lit (0: gone). */
  place(i: number, x: number, z: number, heading: number, on: number) {
    (this.uniforms.uCarT.value as THREE.Vector4[])[i].set(x, z, heading, on);
    Object.assign(this.at[i], { x, z, h: heading });
  }

  /** Car i's own motion: the lotus open (0..1), the jellyfish's beat (0..1). */
  motion(i: number, open: number, beat: number) {
    (this.uniforms.uCarS.value as THREE.Vector4[])[i].set(open, beat, 0, 0);
  }

  /** A point of car i (local) where it stands now. */
  world(i: number, q: V3): V3 {
    const { x, z, h } = this.at[i];
    const c = Math.cos(h), s = Math.sin(h);
    return [x + q[0] * c - q[2] * s, q[1], z + q[0] * s + q[2] * c];
  }

  dispose() {
    this.object.geometry.dispose();
    (this.object.material as THREE.Material).dispose();
  }
}

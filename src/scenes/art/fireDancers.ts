import * as THREE from "three";
import { defineShaderScene } from "../shader/defineShaderScene";
import { paletteParam } from "../palettes";
import { num } from "../utils";
import { ART_LIB } from "./lib.glsl";
import { CAMERA_GLSL, type Framing } from "./camera";
import { wantCloudNoise } from "./cloudnoise";
import { PLAYA_GLSL } from "./playa.glsl";
import { FIRE_GLSL } from "./fire.glsl";
import { Embers, emberUniforms, Jet } from "./tanit";

/** The dancers, the most flames one of them carries, the points along each flame's trail. */
const ND = 7;
const NH = 4;
const K = 32;
/** What each one spins: poi, a staff, a hoop with four wicks, and the fire breather's torch. */
const POI = 0, STAFF = 1, HOOP = 2, BREATH = 3;
const HEADS = [2, 2, 4, 1];
const PATTERNS = [5, 4, 3, 1];
/** The patterns each prop swaps to on the drop: the big ones. */
const BIG = [[0, 1], [0], [2], [0]];

/**
 * Framings round the circle (metres; the fire breather in its middle, the dancers round him 3-4.5 m out, one of them
 * always in front on +z at 3.6 m; the crowd standing in two rows at 12 and 12.9 m).
 */
const FRAMINGS: Framing[] = [
  // inside the crowd, at eye level
  { az: 0.2, el: 0.02, dist: 10.5, target: [0, 1.5, 0], focal: 1.45, weight: 3 },
  // low, looking up at the fire
  { az: -0.6, el: -0.07, dist: 8.5, target: [0, 1.9, 0], focal: 1.4, weight: 2 },
  // close on the dancer in front
  { az: 0.35, el: 0.04, dist: 3.4, target: [0, 1.5, 3.6], focal: 1.55, weight: 2 },
  { az: -0.5, el: -0.05, dist: 3, target: [0, 1.7, 3.6], focal: 1.45, weight: 1 },
  // from behind the crowd, a longer lens: their heads dark against the fire
  { az: 1.2, el: 0.012, dist: 18, target: [0, 1.6, 0], focal: 1.8, weight: 2 },
  // high over the circle
  { az: -0.2, el: 0.38, dist: 14, target: [0, 0.8, 0], focal: 1.5, weight: 1 },
  // the drop: wide and low, the fire breather's ball over them
  { az: 0, el: -0.02, dist: 10, target: [0, 2.6, 0], focal: 1.35, weight: 2, tag: "drop" },
];

type Dancer = {
  x: number;
  z: number;
  kind: number;
  pat: number;
  prev: number;
  mix: number;
  th: number;
  seed: number;
  lit: number;
  sway: number;
};
type State = {
  seed: number;
  ds: Dancer[];
  order: number[];
  embers: Embers;
  jet: Jet;
  beats: number;
  clock: number;
  lastPhase: number;
  bar4: number;
  flare: number;
  trail: number;
  calmN: number;
};
const states = new WeakMap<object, State>();
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
/** Wrap an angle to (-π, π]. */
const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

/**
 * Where a dancer's flames and hands are at the phase th of its spin, in the plane of its body (x across, y up, metres
 * from its feet). H: up to four flames (x, y), hand: left (x, y), right (x, y).
 */
function pose(kind: number, pat: number, th: number, H: number[], hand: number[]) {
  const cx = 0, cy = 1.32;
  const { cos, sin, PI } = Math;
  hand[0] = cx - 0.32;
  hand[1] = cy - 0.3;
  if (kind === POI) {
    const L = 0.6;
    for (let h = 0; h < 2; h++) {
      const sx = h ? 1 : -1;
      let hx: number, hy: number, a: number;
      if (pat === 0) {
        // circles, both at the same time: two wheels of fire side by side
        a = th;
        hx = cx + sx * 0.14 + 0.3 * cos(a);
        hy = cy + 0.3 * sin(a);
      } else if (pat === 1) {
        // split time: the two half a turn apart
        a = th + h * PI;
        hx = cx + sx * 0.14 + 0.3 * cos(a);
        hy = cy + 0.3 * sin(a);
      } else if (pat === 2) {
        // the butterfly: hands at the chest, the two mirrored, crossing in front
        a = h ? PI - th : th;
        hx = cx + sx * 0.07;
        hy = cy - 0.04;
      } else if (pat === 3) {
        // the antispin flower: the hands circle slowly one way, the poi the other, four petals
        const b = th * 0.25 + h * PI;
        hx = cx + sx * 0.1 + 0.36 * cos(b);
        hy = cy + 0.36 * sin(b);
        a = -3 * b;
      } else {
        // the weave: the hands swaying from side to side while the poi turn
        a = th + h * PI * 0.5;
        hx = cx + sx * 0.08 + 0.28 * sin(th * 0.5);
        hy = cy + 0.05 * cos(th);
      }
      H[h * 2] = hx + L * cos(a);
      H[h * 2 + 1] = hy + L * sin(a);
      hand[h * 2] = hx;
      hand[h * 2 + 1] = hy;
    }
  } else if (kind === STAFF) {
    let hx: number, hy: number, psi: number;
    if (pat === 0) {
      // the propeller
      hx = cx + 0.06 * cos(th);
      hy = cy + 0.05 + 0.06 * sin(th);
      psi = th * 0.5;
    } else if (pat === 1) {
      // a figure of eight across the body
      hx = cx + 0.42 * sin(th * 0.25);
      hy = cy + 0.12 * sin(th * 0.5);
      psi = th * 0.5;
    } else if (pat === 2) {
      // the flower: the hand circling, the staff turning back against it
      hx = cx + 0.3 * cos(th * 0.25);
      hy = cy + 0.3 * sin(th * 0.25);
      psi = -th * 0.5;
    } else {
      // over the head, both hands up
      hx = cx + 0.05;
      hy = cy + 0.62;
      psi = th * 0.5;
      hand[0] = hx - 0.12;
      hand[1] = hy;
    }
    H[0] = hx + 0.72 * cos(psi);
    H[1] = hy + 0.72 * sin(psi);
    H[2] = hx - 0.72 * cos(psi);
    H[3] = hy - 0.72 * sin(psi);
    hand[2] = hx;
    hand[3] = hy;
  } else if (kind === HOOP) {
    const R = 0.45;
    const psi = th * 0.5;
    let hx: number, hy: number, ox: number, oy: number, w0: number;
    if (pat === 0) {
      // turning round the hand that holds it
      hx = cx + 0.22 + 0.06 * cos(psi);
      hy = cy + 0.05 + 0.06 * sin(psi);
      ox = hx + R * cos(psi);
      oy = hy + R * sin(psi);
      w0 = psi + PI + PI / 4;
    } else if (pat === 1) {
      // the isolation: the hoop still in the air, turning in place round the hand that travels round it
      ox = cx;
      oy = cy + 0.1;
      hx = ox + R * cos(psi + PI);
      hy = oy + R * sin(psi + PI);
      w0 = psi + PI / 4;
      hand[0] = ox - R * cos(psi);
      hand[1] = oy - R * sin(psi) * 0.4;
    } else {
      // the extension: the hoop thrown out round the body, turning back against the arm
      hx = cx + 0.3 * cos(psi);
      hy = cy + 0.3 * sin(psi);
      ox = hx + R * cos(psi);
      oy = hy + R * sin(psi);
      w0 = -psi + PI / 4;
    }
    for (let k = 0; k < 4; k++) {
      H[k * 2] = ox + R * cos(w0 + (k * PI) / 2);
      H[k * 2 + 1] = oy + R * sin(w0 + (k * PI) / 2);
    }
    hand[2] = hx;
    hand[3] = hy;
  } else {
    // the fire breather's torch, held up by the face
    hand[2] = cx + 0.24;
    hand[3] = cy + 0.22;
    H[0] = hand[2] + 0.02;
    H[1] = hand[3] + 0.17;
  }
}

/** Keep a hand within an arm's reach of its shoulder. */
function reachHand(hand: number[], i: number, sx: number, sy: number) {
  const dx = hand[i] - sx, dy = hand[i + 1] - sy;
  const d = Math.hypot(dx, dy);
  if (d > 0.58) {
    hand[i] = sx + (dx / d) * 0.58;
    hand[i + 1] = sy + (dy / d) * 0.58;
  }
}

const HA = [0, 0, 0, 0, 0, 0, 0, 0], HB = [0, 0, 0, 0, 0, 0, 0, 0];
const NA = [0, 0, 0, 0], NB = [0, 0, 0, 0];

/**
 * Les Danseurs de feu: a fire conclave on the night playa. A ring of dancers round a fire breather, spinning poi, staffs
 * and hoops of fire, a crowd standing round them in the dark. Every flame leaves its trail like a long exposure; their
 * spins lock to the tempo (the poi pass over the top on the kick), sparks fly on the kick. Through the build the
 * dancers light up one after another, spin faster, their trails lengthen; on the drop they all burst into their biggest
 * figures and the fire breather blows a ball of fire into the night.
 * Each dancer is drawn in an upright plane turned toward the camera: the figures of fire stay whole from any framing.
 */
export const fireDancers = defineShaderScene({
  id: "tanit-firedancers",
  name: "Les Danseurs de feu",
  energy: "intense",
  hdr: true,
  renderScale: 0.75,
  camera: { framings: FRAMINGS, glideBars: 3 },
  description:
    "Un cercle de danseurs de feu dans la nuit de la playa, autour d'un cracheur de feu, la foule debout dans le noir : poi, bâtons et cerceaux de feu, chaque flamme laissant sa traînée comme une pose longue. Les figures tournent sur le tempo, les étincelles volent au kick ; à la montée les danseurs s'allument un à un et accélèrent ; au drop, tous lancent leurs grandes figures et le cracheur souffle une boule de feu.",
  params: [paletteParam("tanitNuit"), { type: "range", key: "night", label: "Nuit", min: 0, max: 1, step: 0.05, default: 1 }],
  uniforms: () => ({
    ...wantCloudNoise(),
    ...emberUniforms(),
    uNight: { value: 1 },
    uDa: { value: Array.from({ length: ND }, () => new THREE.Vector4(0, 0, 1, 0)) },
    uDb: { value: Array.from({ length: ND }, () => new THREE.Vector4()) },
    uHand: { value: Array.from({ length: ND }, () => new THREE.Vector4()) },
    uTr: { value: Array.from({ length: (ND * NH * K) / 2 }, () => new THREE.Vector4()) },
    uTrB: { value: Array.from({ length: ND * NH }, () => new THREE.Vector4()) },
    uHd: { value: Array.from({ length: ND * NH }, () => new THREE.Vector4()) },
    uFire: { value: new THREE.Vector4(1, 1, 0, 0) },
    uJet: { value: new THREE.Vector4(0, 1.75, 0, 99) },
    uJetOn: { value: new THREE.Vector2(0.8, 4) },
    uJetL: { value: 0 },
  }),
  update(u, f, p, dt, ctx) {
    let s = states.get(u);
    if (!s || s.seed !== u.uSeed.value) {
      const kinds = [POI, POI, STAFF, HOOP, STAFF].sort(() => Math.random() - 0.5);
      const ds: Dancer[] = [];
      for (let i = 0; i < ND; i++) {
        let x = 0, z = 0;
        if (i === 1) z = 3.6;
        else if (i > 1) {
          const a = ((i - 1) / 6) * Math.PI * 2 + rnd(-0.22, 0.22);
          const r = rnd(3.2, 4.4);
          x = Math.sin(a) * r;
          z = Math.cos(a) * r;
        }
        const kind = i === 0 ? BREATH : i === 1 ? POI : kinds[i - 2];
        const pat = Math.floor(Math.random() * PATTERNS[kind]);
        ds.push({ x, z, kind, pat, prev: pat, mix: 1, th: Math.random() * 6, seed: Math.random() * 10, lit: 0, sway: Math.random() * 6 });
      }
      // who lights up first: the dancer in front, then the others in turn, the fire breather last
      const order = [1, ...[2, 3, 4, 5, 6].sort(() => Math.random() - 0.5), 0];
      states.set(u, (s = { seed: u.uSeed.value as number, ds, order, embers: new Embers(), jet: new Jet(), beats: 0, clock: 0, lastPhase: f.beatPhase, bar4: -1, flare: 0, trail: 0.32, calmN: 3 }));
    }
    u.uNight.value = num(p.night, 1);
    const bpm = f.bpm > 0 ? f.bpm : 120;
    const build = f.section === "build" ? f.buildProgress : 0;
    const drop = f.section === "drop";
    // the musical clock in beats (the spins lock onto it)
    if (f.bpm > 0) {
      let dp = f.beatPhase - s.lastPhase;
      if (dp < -0.5) dp += 1;
      if (dp > 0.5) dp -= 1;
      s.clock += dp;
    } else s.clock += (dt * bpm) / 60;
    s.lastPhase = f.beatPhase;

    // ---- the drop: everyone lit, their biggest figures, the fire breather's ball of fire
    if (f.drop) {
      ctx.camera?.request("drop");
      s.flare = 1;
      s.jet.fire(0.9, 4.2);
      for (const d of s.ds) {
        d.prev = d.pat;
        d.pat = pick(BIG[d.kind]);
        d.mix = 0;
      }
    }
    s.flare = Math.max(0, s.flare - dt * 0.8);
    // ---- the kick: sparks off a few flames; through a drop the breather blows again every two bars
    if (f.beat && !f.drop) {
      s.beats++;
      if (drop && s.beats % 8 === 0) s.jet.fire(0.45, 3);
    }
    // ---- a new figure now and then: every four bars a few of them change
    const bar4 = Math.floor(f.bar / 4);
    if (f.bpm > 0 && bar4 !== s.bar4) {
      if (s.bar4 >= 0)
        for (const d of s.ds)
          if (d.kind !== BREATH && Math.random() < 0.55) {
            d.prev = d.pat;
            d.pat = Math.floor(Math.random() * PATTERNS[d.kind]);
            d.mix = 0;
          }
      // in a long calm the circle slowly fills
      if (!drop && f.section !== "build" && s.bar4 >= 0 && bar4 % 2 === 0) s.calmN = Math.min(5, s.calmN + 1);
      s.bar4 = bar4;
    }
    const litN = drop ? ND : f.section === "build" ? Math.max(s.calmN, Math.round(3 + 4 * build)) : s.calmN;
    // ---- the trails: short at rest, a long exposure through the build and the drop
    const trailGoal = drop ? 0.65 : 0.32 + 0.33 * build;
    s.trail += (trailGoal - s.trail) * (1 - Math.exp(-dt * 1.5));
    const T = s.trail;
    // one turn a beat (half as fast at rest), passing over the top on the beat
    const m = drop || f.section === "build" ? 1 : 0.5;
    const om = Math.PI * 2 * m * (bpm / 60);
    // (the camera the frame was drawn from: the framing's, or any camera a test put there)
    const cam = u.uCamPos.value as THREE.Vector3;
    const cx = cam.x, cz = cam.z || 10;

    const da = u.uDa.value as THREE.Vector4[];
    const db = u.uDb.value as THREE.Vector4[];
    const dh = u.uHand.value as THREE.Vector4[];
    const tr = u.uTr.value as THREE.Vector4[];
    const trb = u.uTrB.value as THREE.Vector4[];
    const hd = u.uHd.value as THREE.Vector4[];
    let amb = 0;
    const litHeads: [number, number, number][] = [];
    s.ds.forEach((d, i) => {
      const rank = s!.order.indexOf(i);
      const on = rank < litN ? 1 : 0;
      d.lit += (on - d.lit) * (1 - Math.exp(-dt * (on > d.lit ? 5 : 1.2)));
      d.mix = Math.min(1, d.mix + (dt * bpm) / 60);
      d.th += om * dt;
      const target = Math.PI * 2 * m * s!.clock + Math.PI / 2;
      d.th += wrap(target - d.th) * Math.min(1, dt * 3);
      d.sway += (dt * bpm * Math.PI) / 60 / 4;
      // its plane: turned toward the camera
      const vx = cx - d.x, vz = cz - d.z;
      const vl = Math.hypot(vx, vz) || 1;
      const rx = vz / vl, rz = -vx / vl;
      const shift = d.kind === BREATH ? 0 : 0.12 * Math.sin(d.sway * 0.5 + d.seed);
      const ox = d.x + rx * shift, oz = d.z + rz * shift;
      da[i].set(ox, oz, rx, rz);
      const lean = d.kind === BREATH ? 0.02 * Math.sin(d.sway) : 0.05 * Math.sin(d.sway + d.seed);
      db[i].set(d.kind, d.lit, d.seed, lean);
      const nH = HEADS[d.kind];
      const w = smooth(d.mix);
      // its trail, from the flame now back over T seconds
      const bounds = Array.from({ length: nH }, () => [1e9, 1e9, -1e9, -1e9]);
      for (let k = 0; k < K; k++) {
        const th = d.th - om * T * (k / (K - 1));
        pose(d.kind, d.pat, th, HB, NB);
        if (w < 1) {
          pose(d.kind, d.prev, th, HA, NA);
          for (let j = 0; j < nH * 2; j++) HB[j] = HA[j] + (HB[j] - HA[j]) * w;
          for (let j = 0; j < 4; j++) NB[j] = NA[j] + (NB[j] - NA[j]) * w;
        }
        for (let h = 0; h < nH; h++) {
          const x = HB[h * 2] + lean * 0.5, y = HB[h * 2 + 1];
          const idx = (i * NH + h) * K + k;
          const v = tr[idx >> 1];
          if (idx & 1) v.set(v.x, v.y, x, y);
          else v.set(x, y, v.z, v.w);
          const b = bounds[h];
          b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
          if (k === 0) {
            // the flame now, in the world: what lights the ground, the dancers, the air
            const flick = 0.85 + 0.15 * Math.random();
            const I = d.lit * flick * (1 + 0.45 * f.beatPulse + 0.2 * f.onsetPulse + 0.8 * s!.flare) * (d.kind === HOOP ? 0.7 : 1);
            const wx = ox + rx * x, wz = oz + rz * x;
            hd[i * NH + h].set(wx, y, wz, I);
            amb += I;
            if (d.lit > 0.5) litHeads.push([wx, y, wz]);
          }
        }
        if (k === 0) {
          reachHand(NB, 0, -0.18 + lean, 1.4);
          reachHand(NB, 2, 0.18 + lean, 1.4);
          dh[i].set(NB[0] + lean * 0.5, NB[1], NB[2] + lean * 0.5, NB[3]);
        }
      }
      for (let h = 0; h < NH; h++) {
        if (h >= nH) {
          hd[i * NH + h].set(0, 0, 0, 0);
          trb[i * NH + h].set(0, 0, 0, 0);
          continue;
        }
        const b = bounds[h];
        trb[i * NH + h].set((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, Math.hypot(b[2] - b[0], b[3] - b[1]) / 2, 0);
      }
    });
    // sparks: off a few flames on the kick, off all of them on the drop
    if (litHeads.length) {
      if (f.drop) for (const h of litHeads) s.embers.spawn(h[0], h[1], h[2], 1, 0.15, 2.5);
      else if (f.beat) for (let n = 0; n < 2; n++) {
        const h = pick(litHeads);
        s.embers.spawn(h[0], h[1], h[2], 2, 0.12, 2);
      }
    }
    s.embers.step(u, dt, 0.8, 0.3);
    // the fire breather's ball, from his mouth
    s.jet.step(dt);
    const br = s.ds[0];
    (u.uJet.value as THREE.Vector4).set(br.x + 0.12 * da[0].z, 1.72, br.z + 0.12 * da[0].w, s.jet.age);
    (u.uJetOn.value as THREE.Vector2).set(s.jet.on, s.jet.h);
    u.uJetL.value = s.jet.light;
    (u.uFire.value as THREE.Vector4).set(1, 1 + 0.4 * s.flare, s.flare, amb);
  },
  fragment: /* glsl */ `
#define DN ${ND}
#define DH ${NH}
#define DK ${K}
uniform float uNight;
uniform vec4 uDa[DN];
uniform vec4 uDb[DN];
uniform vec4 uHand[DN];
uniform vec4 uTr[${(ND * NH * K) / 2}];
uniform vec4 uTrB[${ND * NH}];
uniform vec4 uHd[${ND * NH}];
uniform vec4 uFire;
uniform vec4 uJet;
uniform vec2 uJetOn;
uniform float uJetL;
${ART_LIB}
${CAMERA_GLSL}
${PLAYA_GLSL}
${FIRE_GLSL}

/** A light's reach: falling as 1 / (1 + d²/r²), and gone by 3 r. */
float reach(float d2, float r) { float w = max(1. - d2 / (9. * r * r), 0.); return w * w / (1. + d2 / (r * r)); }
float sdSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.)); }
/** A point of a flame's trail (in its dancer's plane). */
vec2 trP(int idx) { vec4 v = uTr[idx >> 1]; return (idx & 1) == 0 ? v.xy : v.zw; }

/** The elbow between a shoulder and a hand (upper arm and forearm .3 m each), bent outward and down. */
vec2 elbowAt(vec2 s, vec2 h, float side) {
  vec2 d = h - s;
  float L = length(d);
  float k = sqrt(max(.09 - L * L * .25, 0.));
  vec2 n = vec2(-d.y, d.x) / max(L, 1e-3);
  if (dot(n, vec2(side, -.6)) < 0.) n = -n;
  return (s + h) * .5 + n * k;
}

/** A dancer's body in its plane (x across, y up from its feet): legs, a skirt for some, the torso, the head, the arms. */
float bodyD(vec2 q, int i) {
  vec4 db = uDb[i];
  float lean = db.w, s = db.z;
  vec2 hip = vec2(lean * .3, .95);
  vec2 sh = vec2(lean, 1.42);
  vec2 hd = sh + vec2(lean * .35, .23);
  vec2 fL = vec2(-.16 - .06 * fract(s * 3.1), .05), fR = vec2(.15 + .06 * fract(s * 5.3), .05);
  vec2 kL = mix(hip + vec2(-.08, 0.), fL, .5) + vec2(-.03, 0.), kR = mix(hip + vec2(.08, 0.), fR, .5) + vec2(.03, 0.);
  float d = min(sdSeg(q, hip + vec2(-.08, 0.), kL), sdSeg(q, kL, fL)) - .06;
  d = min(d, min(sdSeg(q, hip + vec2(.08, 0.), kR), sdSeg(q, kR, fR)) - .06);
  float yy = clamp((q.y - hip.y) / (sh.y - hip.y), 0., 1.);
  d = min(d, sdSeg(q, hip, sh - vec2(0., .06)) - mix(.12, .16, yy));
  // a skirt or wide trousers for some, flaring out from the waist
  if (fract(s * 7.3) < .45) {
    float ky = clamp((hip.y + .05 - q.y) / .6, 0., 1.);
    float sk = max(abs(q.x - lean * .3 * (1. - ky)) - mix(.15, .34, ky), max(q.y - hip.y - .05, hip.y - .6 - q.y));
    d = min(d, sk);
  }
  d = min(d, length(q - hd) - .105);
  d = min(d, sdSeg(q, sh + vec2(0., .05), hd) - .05);
  // hair: a bun, a ponytail, or cropped
  float hs = fract(s * 11.7);
  if (hs < .35) d = min(d, length(q - hd - vec2(-.02, .12)) - .06);
  else if (hs < .6) d = min(d, sdSeg(q, hd + vec2(-.08, .02), hd + vec2(-.16 - lean, -.2)) - .035);
  // the arms, out to the hands
  vec4 hn = uHand[i];
  vec2 sL = sh + vec2(-.18, -.02), sR = sh + vec2(.18, -.02);
  vec2 eL = elbowAt(sL, hn.xy, -1.), eR = elbowAt(sR, hn.zw, 1.);
  d = min(d, min(sdSeg(q, sL, eL), sdSeg(q, eL, hn.xy)) - .042);
  d = min(d, min(sdSeg(q, sR, eR), sdSeg(q, eR, hn.zw)) - .042);
  return d;
}

/** The props, dark against the fire: the poi's chains, the staff, the hoop. */
float propD(vec2 q, int i, int kind) {
  int b = i * DH * DK;
  vec4 hn = uHand[i];
  if (kind == 0) return min(sdSeg(q, hn.xy, trP(b)), sdSeg(q, hn.zw, trP(b + DK))) - .006;
  if (kind == 1) return sdSeg(q, trP(b), trP(b + DK)) - .014;
  if (kind == 2) {
    vec2 c = (trP(b) + trP(b + DK) + trP(b + 2 * DK) + trP(b + 3 * DK)) * .25;
    return abs(length(q - c) - length(trP(b) - c)) - .011;
  }
  return sdSeg(q, hn.zw, trP(b)) - .02;
}

/** The flames of dancer i and their trails, seen at q in its plane (px: a pixel's size there). */
vec3 trailsAt(vec2 q, int i, int nH, float px) {
  vec3 L = vec3(0.);
  for (int h = 0; h < DH; h++) {
    if (h >= nH) break;
    int hi = i * DH + h;
    float I = uHd[hi].w;
    if (I <= .002) continue;
    vec4 bb = uTrB[hi];
    float wMax = max(.06 * uFire.x, px);
    float dB = length(q - bb.xy) - bb.z;
    int base = hi * DK;
    vec2 hp = trP(base);
    // the flame itself at the head
    float dh = dot(q - hp, q - hp);
    float fw = max(.06, px * 1.2);
    L += fireRamp(.97) * exp(-dh / (fw * fw)) * (.06 / fw) * (.06 / fw) * 1.4 * I;
    if (dB > wMax * 4. + .4) continue;
    // the trail: each stretch of it a line of light, its glow integrated along it (where the trail passes over itself,
    // as in a long exposure, the passes add up)
    vec2 a = hp;
    float sumE = 0., sumF = 0., best = 1e9;
    for (int k = 1; k < DK; k++) {
      vec2 c = trP(base + k);
      vec2 ba = c - a, pa = q - a;
      float l = length(ba) + 1e-6;
      vec2 dir = ba / l;
      float sa = dot(pa, dir);
      vec2 dv = pa - dir * clamp(sa, 0., l);
      float dc2 = dot(dv, dv);
      best = min(best, dc2);
      float tau = (float(k - 1) + clamp(sa / l, 0., 1.)) / float(DK - 1);
      float w0 = .028 * uFire.x * (1. + .9 * tau);
      float w = max(w0, px * .9);
      if (dc2 < 16. * w * w) {
        float pd = pa.x * dir.y - pa.y * dir.x;
        float g = exp(-pd * pd / (w * w)) * .5 * (tanh(1.2 * sa / w) - tanh(1.2 * (sa - l) / w));
        float fade = pow(1. - tau, 1.4);
        float e = g * fade * w0 / w;
        sumE += e;
        sumF += e * fade;
      }
      a = c;
    }
    float halo = exp(-sqrt(best) / .2) * .03;
    L += fireRamp(.3 + .62 * sumF / max(sumE, 1e-5)) * sumE * 1.5 * I + fireRamp(.5) * halo * I;
  }
  return L * uFire.y;
}

/** The light the fire throws on dancer i's body at q (its outline's normal n): its own flames, the breather's ball. */
vec3 bodyLight(vec2 q, vec2 n, int i, int nH) {
  vec3 c = uBase * .03 + skyLight() * .02 + fireRamp(.5) * uFire.w * .0015;
  for (int h = 0; h < DH; h++) {
    if (h >= nH) break;
    int hi = i * DH + h;
    float I = uHd[hi].w;
    if (I <= .002) continue;
    vec2 v = trP(hi * DK) - q;
    float d2 = dot(v, v) + 1e-4;
    float rim = max(dot(n, v) * inversesqrt(d2), 0.);
    c += fireRamp(.6) * I * .5 / (1. + d2 * 4.) * (.025 + rim * rim * rim);
  }
  c += fireRamp(.65) * uJetL * .3;
  return c;
}

/** The crowd standing round the circle, facing it (R: the row's radius). rgb: its colour, a: how much it hides. */
vec4 crowdAt(vec3 h, vec3 rd, float t, float R, float row) {
  float ang = atan(h.x, h.z);
  float s = ang * R;
  float px = t * gPix;
  const float CW = .56;
  float cell0 = floor(s / CW);
  float d = 1e9;
  vec3 lc = vec3(0.);
  for (int j = 0; j < 2; j++) {
    float cell = cell0 + (j == 0 ? 0. : (fract(s / CW) < .5 ? -1. : 1.));
    float hh = hash12(vec2(cell, row));
    if (hh < .1) continue;
    float cx = (cell + .5 + .36 * (hh - .5)) * CW;
    float H = 1.55 + .3 * hash12(vec2(cell, row + 3.1));
    float wide = .88 + .25 * hash12(vec2(cell, row + 5.5));
    vec2 q = vec2((s - cx) / wide, h.y);
    float dd = length((q - vec2(0., H - .12)) * vec2(1., .85)) - .092;
    dd = min(dd, sdSeg(q, vec2(0., H - .2), vec2(0., H - .3)) - .045);
    dd = min(dd, sdSeg(q, vec2(-.13, H - .35), vec2(.13, H - .35)) - .065);
    float ty = clamp((H - .35 - q.y) / .55, 0., 1.);
    dd = min(dd, max(abs(q.x) - mix(.19, .14, ty), max(q.y - (H - .35), H - 1. - q.y)));
    dd = min(dd, sdSeg(vec2(abs(q.x), q.y), vec2(.08, H - .95), vec2(.1, 0.)) - .065);
    float raise = hash12(vec2(cell, row + 7.7));
    if (raise > .74) {
      float side = raise > .87 ? 1. : -1.;
      vec2 hand = vec2(.26 * side, H + .2);
      dd = min(dd, min(sdSeg(q, vec2(.15 * side, H - .35), vec2(.3 * side, H - .05)), sdSeg(q, vec2(.3 * side, H - .05), hand)) - .04);
      // a few hold up a light
      if (raise > .96) lc += mix(vec3(.4, .9, 1.), vec3(1., .3, .7), hash12(vec2(cell, 4.4))) * exp(-dot(q - hand, q - hand) / max(px * px * 2., 4e-4)) * .8;
    }
    d = min(d, dd);
  }
  float a = 1. - smoothstep(-px, px, d);
  // their fronts faintly lit by the fire when they face us; the fire outlining them (their tops most)
  float facing = dot(normalize(rd.xz), normalize(h.xz));
  float edge = 1. - smoothstep(0., 3. * px + .02, -d);
  vec3 fire = fireRamp(.5) * uFire.w;
  vec3 col = uBase * .03 + fire * (.0035 * smoothstep(-.1, .6, facing) + .006 * edge) * smoothstep(.2, 1.5, h.y);
  return vec4(col * a + lc, a);
}

/** Both rows of the crowd: far (behind the dancers) or near (between us and them). */
vec4 crowdO(vec3 ro, vec3 rd, float tmax, bool near) {
  vec4 acc = vec4(0.);
  for (int r = 0; r < 2; r++) {
    float R = r == 0 ? 12. : 12.9;
    float A = dot(rd.xz, rd.xz), B = dot(ro.xz, rd.xz), C = dot(ro.xz, ro.xz) - R * R;
    float disc = B * B - A * C;
    if (disc < 0.) continue;
    disc = sqrt(disc);
    float t = near ? (-B - disc) / A : (-B + disc) / A;
    if (t < .2 || t > tmax) continue;
    vec3 h = ro + rd * t;
    if (h.y > 2.3 || h.y < 0.) continue;
    vec4 c = crowdAt(h, rd, t, R, float(r) * 17.3);
    // the nearer row in front of the further: coming in from outside the outer row is met first, going out the inner
    bool inFront = near;
    acc = inFront ? vec4(c.rgb + acc.rgb * (1. - c.a), 1. - (1. - c.a) * (1. - acc.a)) : vec4(acc.rgb + c.rgb * (1. - acc.a), 1. - (1. - c.a) * (1. - acc.a));
  }
  return acc;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  gMoon = normalize(vec3(.45, .32, -1.));
  gDusk = normalize(vec3(-.7, 0., -.7));
  gCity = normalize(vec3(-.6, 0., -1.));
  gNight = uNight;
  gStorm = 0.;
  gSnake = .25;
  gWindDir = vec2(.8, .6);
  gWindOff = uTime * 1.2;
  gLaser = .35;
  gBeat = uBeat;
  gPix = 1. / (uRes.y * uFocal);
  vec3 ro = uCamPos;
  ro.y = max(ro.y, .6);
  vec3 rd = lookAt(ro, uCamTarget) * normalize(vec3(uv, uFocal));

  // ---- the ground or the sky
  float tG = rd.y < -1e-5 ? -ro.y / rd.y : 1e5;
  float tHit = tG < 3000. ? tG : 1e4;
  vec3 col;
  if (tG < 3000.) {
    vec3 p = ro + rd * tG;
    vec3 alb = playaAlbedo(p, rd, tG);
    vec3 n = gGroundN;
    vec3 lit = skyLight() * (.55 + .45 * n.y) + vec3(.62, .7, .95) * 1.1 * gNight * max(dot(n, gMoon), 0.);
    // the flames' light on the crust round the dancers
    for (int i = 0; i < DN * DH; i++) {
      vec4 h = uHd[i];
      if (h.w <= .002) continue;
      vec3 v = h.xyz - p;
      float d2 = dot(v, v);
      lit += fireRamp(.55) * h.w * .9 * max(dot(n, v) * inversesqrt(d2), 0.) * reach(d2, 1.8);
    }
    vec3 jv = uJet.xyz + vec3(0., 2., 0.) - p;
    float jd2 = dot(jv, jv);
    lit += fireRamp(.65) * uJetL * 3. * max(dot(n, jv) * inversesqrt(jd2), 0.) * reach(jd2, 4.);
    col = alb * lit;
    col = mix(col, playaHaze(rd), 1. - exp(-tG * .0025));
  } else {
    col = playaSky(rd);
  }

  // ---- the crowd's far side, behind the dancers
  vec4 cf = crowdO(ro, rd, tHit, false);
  col = col * (1. - cf.a) + cf.rgb;

  // ---- the dancers, each in its plane; nearer ones hide what is behind them
  float tt[DN];
  float aa[DN];
  vec3 ll[DN];
  for (int i = 0; i < DN; i++) {
    tt[i] = 1e9;
    aa[i] = 0.;
    ll[i] = vec3(0.);
    vec4 da = uDa[i];
    vec3 O = vec3(da.x, 0., da.y);
    vec3 R = vec3(da.z, 0., da.w);
    vec3 N = vec3(-da.w, 0., da.z);
    float dn = dot(rd, N);
    if (abs(dn) < 1e-4) continue;
    float t = dot(O - ro, N) / dn;
    if (t < .3 || t > tHit) continue;
    vec3 h = ro + rd * t;
    vec2 q = vec2(dot(h - O, R), h.y);
    if (abs(q.x) > 2.2 || q.y < -.05 || q.y > 3.1) continue;
    float px = t * gPix;
    int kind = int(uDb[i].x + .5);
    int nH = kind == 2 ? 4 : kind == 3 ? 1 : 2;
    float bd = bodyD(q, i);
    float a = 1. - smoothstep(-px, px, bd);
    vec3 L = vec3(0.);
    if (a > .01) {
      const float e = .012;
      vec2 g = vec2(bodyD(q + vec2(e, 0.), i) - bodyD(q - vec2(e, 0.), i), bodyD(q + vec2(0., e), i) - bodyD(q - vec2(0., e), i));
      L = bodyLight(q, normalize(g + 1e-6), i, nH) * .35 * a;
    }
    float pd = propD(q, i, kind);
    a = max(a, (1. - smoothstep(-px, px, pd)) * (kind == 0 ? .7 : .95));
    L += trailsAt(q, i, nH, px);
    tt[i] = t;
    aa[i] = a;
    ll[i] = L;
  }
  vec3 add = vec3(0.);
  float T = 1.;
  for (int i = 0; i < DN; i++) {
    if (tt[i] > 1e8) continue;
    float vis = 1.;
    for (int j = 0; j < DN; j++) if (j != i && tt[j] < tt[i]) vis *= 1. - aa[j];
    add += ll[i] * vis;
    T *= 1. - aa[i];
  }
  col = col * T + add;

  // ---- the fire breather's ball, the sparks, the glow of the flames in the air
  vec4 jet = flameJet(ro, rd, uJet.xyz, uJet.w, uJetOn.x, uJetOn.y, 3.7, tHit);
  col = col * jet.a + jet.rgb;
  col += embersO(ro, rd, tHit);
  for (int i = 0; i < DN * DH; i++) {
    vec4 h = uHd[i];
    if (h.w <= .002) continue;
    vec3 v = h.xyz - ro;
    float tc = dot(v, rd);
    if (tc < .3 || tc > tHit) continue;
    float d2 = max(dot(v, v) - tc * tc, 0.);
    col += fireRamp(.45) * h.w * .004 / (.03 + d2) * reach(d2, 1.2);
  }

  // ---- the crowd's near side, between us and the fire
  vec4 cn = crowdO(ro, rd, 1e4, true);
  col = col * (1. - cn.a) + cn.rgb;
  gl_FragColor = vec4(hdrOut(col), 1.);
}
`,
});

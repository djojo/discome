import { defineShaderScene } from "../shader/defineShaderScene";
import { paletteParam } from "../palettes";
import { num } from "../utils";
import { ART_LIB } from "./lib.glsl";
import { CAMERA_GLSL, type Framing } from "./camera";
import { wantCloudNoise } from "./cloudnoise";
import { PLAYA_GLSL } from "./playa.glsl";

/**
 * Framings round the motel (metres): its rooms along x from -14 to 6, their doors facing +z at z = -4 under a walkway;
 * the pool in front (x -8..1, z 1..6); the sign on its pole at (9, 0, 2), the melon slice at 8 m.
 */
const FRAMINGS: Framing[] = [
  { az: 0.25, el: -0.05, dist: 26, target: [-1, 3, -1], focal: 1.45, weight: 3 },
  // low across the pool: the neon in the water
  { az: 0.1, el: -0.12, dist: 14, target: [-3, 2.6, -2], focal: 1.5, weight: 3 },
  // the sign from below
  { az: -0.45, el: -0.55, dist: 11, target: [9, 7.5, 2], focal: 1.3, weight: 2 },
  // along the walkway
  { az: -1.15, el: -0.06, dist: 12, target: [-4, 2, -3], focal: 1.4, weight: 2 },
  { az: 0.5, el: 0.3, dist: 30, target: [-2, 1, 0], focal: 1.5, weight: 2 },
  // the drop: the sign, close
  { az: 0.15, el: -0.2, dist: 10.5, target: [9, 7.6, 2], focal: 1.5, weight: 3, tag: "drop" },
];

/** Back on screen, the neons are plugged in one stroke after another over this many bars. */
const PLUG_BARS = 1.5;

type State = { seed: number; chase: number; dropT: number; buzz: number; age: number };
const states = new WeakMap<object, State>();

/**
 * Le Motel: a retro roadside motel at night on the playa, a camp's, drawn only in neon: no wall, no roof, only light.
 * A pink tube along its roofline flaring up at both ends, a mint frame round each door, the warm windows glowing behind
 * their curtains (one with a television's blue), a lamp over each door, the walkway's posts in pale tubes; palms in
 * green neon, their trunks chevroned, their fronds drawn as veined leaves; a turquoise tube round the pool, whose water
 * trembles with every neon; garlands of bulbs; the low dust drifting past takes their colours, and the dark playa
 * shows soft pools of their light. On a tall pole its sign: a slice of watermelon in neon, mint rind and pink flesh,
 * and an arrow of chasing bulbs pointing at the rooms; no word anywhere. When the plan comes on screen the neons are
 * plugged in stroke after stroke, the sign first. A tube buzzes now and then; the arrow's bulbs step on the kick, the
 * garlands twinkle on the hats; on the drop the whole sign surges and its seeds light up one by one.
 */
export const motel = defineShaderScene({
  id: "tanit-motel",
  name: "Le Motel",
  energy: "calm",
  hdr: true,
  renderScale: 0.75,
  camera: { framings: FRAMINGS, glideBars: 4 },
  description:
    "Un motel rétro de bord de route la nuit sur la playa, tout en néons : la ligne du toit rose, les cadres de portes menthe, les fenêtres chaudes derrière leurs rideaux, les palmiers verts, le bord turquoise de la piscine où tremblent les reflets, les guirlandes, la poussière qui prend leurs couleurs. L'enseigne : une tranche de pastèque en néon et une flèche à ampoules, sans un mot. À l'entrée du plan, les néons s'allument trait par trait.",
  params: [paletteParam("motel"), { type: "range", key: "night", label: "Nuit", min: 0, max: 1, step: 0.05, default: 1 }],
  uniforms: () => ({
    ...wantCloudNoise(),
    uNight: { value: 1 },
    uChase: { value: 0 },
    uBuzz: { value: 1 },
    uSurge: { value: 0 },
    uSeeds: { value: 0 },
    uPlug: { value: 0 },
  }),
  update(u, f, p, dt) {
    const bar = f.bpm > 0 ? 240 / f.bpm : 2;
    let s = states.get(u);
    if (!s || s.seed !== u.uSeed.value) states.set(u, (s = { seed: u.uSeed.value as number, chase: 0, dropT: 99, buzz: 1, age: 0 }));
    u.uNight.value = num(p.night, 1);
    // back on screen, the neons are plugged in stroke after stroke; a drop slams on whatever is still dark
    s.age += dt;
    if (f.drop) s.age = Math.max(s.age, PLUG_BARS * bar);
    u.uPlug.value = s.age / (PLUG_BARS * bar);
    // the arrow's bulbs step on the kick (and run through a build)
    if (f.beat) s.chase += 1;
    s.chase += dt * (f.section === "build" ? 2 + 6 * f.buildProgress : 0.4);
    u.uChase.value = s.chase;
    // a tube buzzes now and then: it stutters a second or two, then holds
    if (Math.random() < dt * 0.12) s.buzz = 0;
    s.buzz = Math.min(1, s.buzz + dt * 0.6);
    u.uBuzz.value = s.buzz < 1 && Math.random() < 0.45 ? 0.12 : 1;
    // the drop: the whole sign surges; its seeds light up one by one over two bars
    if (f.drop) s.dropT = 0;
    s.dropT += dt;
    const surge = s.dropT < 0.25 ? 1 : Math.exp(-(s.dropT - 0.25) * 0.8);
    u.uSurge.value = f.safeFlash ? surge * 0.4 : surge;
    u.uSeeds.value = s.dropT > 30 ? 0 : Math.min(1, s.dropT / (bar * 2));
  },
  fragment: /* glsl */ `
uniform float uNight;
uniform float uChase;
uniform float uBuzz;
uniform float uSurge;
uniform float uSeeds;
uniform float uPlug;
${ART_LIB}
${CAMERA_GLSL}
${PLAYA_GLSL}

vec3 PINK, MINT, TURQ, PALE, WARM, LEAF, BARK;
const vec3 SIGN_C = vec3(9., 8.2, 2.);
// the sign faces the road, turned a little toward the rooms
const vec3 SIGN_N = vec3(-.26, 0., .966);
const vec3 SIGN_R = vec3(.966, 0., .26);
const vec3 POOL_C = vec3(-3.5, 0., 3.5);
const vec2 POOL_H = vec2(4.5, 2.5);
// the palms: x, z, height, lean
const vec4 PALMS[4] = vec4[4](vec4(-17., 3., 8.5, .12), vec4(4.5, 4.5, 7.2, -.18), vec4(13., -2., 9.5, .1), vec4(-9.5, 8.5, 6.4, .2));
// the row: rooms 3 m wide from x = -14, doors and windows on the facade, the walkway's posts and roofline in front
const float ROOF_Y = 3.42;
const float FRONT_Z = -1.66;
const float FACADE_Z = -3.96;
const float POST_Z = -2.1;

// ---------------------------------------------------------------- plugging the neons in

/** How long a stroke takes to strike (in the plug's 0..1); a tube not yet on is dark glass, barely there. */
const float STROKE = .08;
const float GHOST = .03;
/** How lit the stroke that comes on at o (0..1 through the plug) is: dark, a stutter while its gas strikes, then on. */
float plugOn(float o) {
  float x = (uPlug - o) / STROKE;
  if (x >= 1.) return 1.;
  if (x <= 0.) return GHOST;
  float st = step(.45, hash12(vec2(floor(uTime * 22.), o * 131.7)));
  return max(GHOST, x < .65 ? st * (.2 + .7 * x) : mix(st, 1., (x - .65) / .35));
}

// ---------------------------------------------------------------- the neon and the bulbs

/** A tube of neon (its glass r thick) at distance d (m) from the ray seen at distance t: its white-hot core and its halo. */
vec3 tubeOf(vec3 c, float d, float t, float on, float r, float halo) {
  float w = max(r, t * gPix * .8);
  return c * on * (exp(-d * d / (w * w)) * (r / w) * 7. + exp(-d * 4.) * halo);
}
/** The sign's tubes, thick, with a wide halo. */
vec3 tube(vec3 c, float d, float t, float on) { return tubeOf(c, d, t, on, .035, .35); }
/** The motel's and the palms' tubes, many of them: thinner, their halos tighter (they add up). */
vec3 line(vec3 c, float d, float t, float on) { return tubeOf(c, d, t, on, .022, .1); }

/** Distance from the ray to the segment ab; where along the ray (tc) and along the segment (s, 0..1). */
float raySegS(vec3 ro, vec3 rd, vec3 a, vec3 b, out float tc, out float s) {
  vec3 ba = b - a, oa = ro - a;
  float bb = dot(ba, ba), rb = dot(rd, ba), ro2 = dot(rd, oa), bo = dot(ba, oa);
  float den = bb - rb * rb;
  s = den > 1e-6 ? clamp((bo - rb * ro2) / den, 0., 1.) : 0.;
  tc = max(dot(a + ba * s - ro, rd), 0.);
  return length(ro + rd * tc - (a + ba * s));
}
float raySeg(vec3 ro, vec3 rd, vec3 a, vec3 b, out float tc) { float s; return raySegS(ro, rd, a, b, tc, s); }

/** A straight stroke of neon from a to b (hidden past tmax). */
vec3 stroke(vec3 ro, vec3 rd, vec3 a, vec3 b, vec3 c, float on, float tmax) {
  float tc;
  float d = raySeg(ro, rd, a, b, tc);
  return tc < tmax + .1 ? line(c, d, tc, on) : vec3(0.);
}

/** A bulb at c: its bright point and its little halo (hidden past tmax). */
vec3 bulb(vec3 ro, vec3 rd, vec3 c, vec3 col, float core, float halo, float tmax) {
  vec3 v = c - ro;
  float t = dot(v, rd);
  if (t < .2 || t > tmax + .2) return vec3(0.);
  float d2 = max(dot(v, v) - t * t, 0.);
  float w = max(.05, t * gPix);
  return col * (exp(-d2 / (w * w)) * (.05 / w) * (.05 / w) * core + exp(-sqrt(d2) * 5.5) * halo);
}

/** Whether the ray comes within r of c before tmax: a group of tubes far from it is skipped. */
bool passes(vec3 ro, vec3 rd, vec3 c, float r, float tmax) {
  vec3 v = c - ro;
  float t = dot(v, rd);
  return dot(v, v) - t * t < r * r && t > -r && t < tmax + r;
}

/** Whether the ray crosses the box (lo, hi) before tmax. */
bool crosses(vec3 ro, vec3 rd, vec3 lo, vec3 hi, float tmax) {
  vec3 inv = 1. / rd;
  vec3 ta = (lo - ro) * inv, tb = (hi - ro) * inv;
  vec3 t0 = min(ta, tb), t1 = max(ta, tb);
  float tin = max(max(t0.x, t0.y), t0.z), tout = min(min(t1.x, t1.y), t1.z);
  return tout > max(tin, 0.) && tin < tmax;
}

/** The sign in its own frame: x along its face, y up. */
vec2 signUV(vec3 p) { vec3 q = p - SIGN_C; return vec2(dot(q, SIGN_R), q.y); }

/** The sign's neon, on its front, where the ray crosses it: rind, flesh, seeds, and the arrow's chasing bulbs. */
vec3 signNeon(vec3 ro, vec3 rd, float tmax) {
  float dn = dot(rd, SIGN_N);
  if (dn > -.05) return vec3(0.);
  float t = dot(SIGN_C + SIGN_N * .03 - ro, SIGN_N) / dn;
  if (t < .2 || t > tmax + .3) return vec3(0.);
  vec2 l = signUV(ro + rd * t);
  if (abs(l.x) > 5. || l.y < -4. || l.y > 1.6) return vec3(0.);
  vec3 col = vec3(0.);
  float surge = 1. + 1.5 * uSurge;
  vec2 c = l - vec2(0., .6);
  float r = length(c);
  float below = step(c.y, .02);
  // the rind: two arcs, mint and green; the flesh's edge: pink (this one buzzes)
  col += tube(MINT, abs(r - 2.45) + 10. * (1. - below), t, surge * .55 * plugOn(.03));
  col += tube(MINT * vec3(.6, 1., .7), abs(r - 2.12) + 10. * (1. - below), t, surge * .4 * plugOn(.06));
  col += tube(PINK, length(vec2(max(abs(l.x) - 2.1, 0.), l.y - .52)), t, surge * uBuzz * plugOn(.09));
  // the flesh: a pink panel lit by its tubes, its seeds dark, lit one by one on the drop
  float flesh = (1. - smoothstep(1.95, 2.02, r)) * below * step(c.y, -.04);
  if (flesh > 0.) {
    vec3 fc = PINK * .5 * (.6 + .4 * (1. - r / 2.)) * (1. + .35 * uSurge) * plugOn(.11);
    float ang = atan(c.x, -c.y);
    float seedA = (floor(ang / .32 + .5)) * .32;
    vec2 sp = vec2(sin(seedA), -cos(seedA)) * 1.35;
    vec2 sq = c - sp;
    sq = vec2(dot(sq, vec2(cos(seedA), sin(seedA))), dot(sq, vec2(-sin(seedA), cos(seedA))));
    float seed = length(sq / vec2(.09, .16)) - 1.;
    float idx = floor(ang / .32 + .5) + 5.;
    float lit = step(idx / 10., uSeeds) * step(.001, uSeeds);
    fc = mix(fc, mix(vec3(.02), PALE * 1.6, lit), 1. - smoothstep(0., .15, seed));
    col += fc * flesh;
  }
  // the arrow: its outline of bulbs, chasing
  vec2 a = l - vec2(-.4, -2.75);
  float best = 1e3, bi = 0.;
  for (int e = 0; e < 2; e++) {
    float y = e == 0 ? .45 : -.45;
    float i = clamp(floor((a.x + 2.2) / .32 + .5), 0., 14.);
    vec2 bp = vec2(-2.2 + i * .32, y);
    float d = length(a - bp);
    if (d < best) { best = d; bi = i + float(e) * 20.; }
  }
  for (int e = 0; e < 2; e++) {
    vec2 A = vec2(-2.6, e == 0 ? .85 : -.85), B = vec2(-4., 0.);
    vec2 ab = B - A;
    float i = clamp(floor(dot(a - A, ab) / dot(ab, ab) * 6. + .5), 0., 6.);
    vec2 bp = A + ab * i / 6.;
    float d = length(a - bp);
    if (d < best) { best = d; bi = 40. + i + float(e) * 7.; }
  }
  float on = step(fract((bi - floor(uChase)) / 4.), .26);
  float w = max(.07, t * gPix);
  col += vec3(1., .85, .55) * (exp(-best * best / (w * w)) * (.07 / w) * (.07 / w) * (on * 5. + .25) + exp(-best * 6.) * .2 * on) * surge * plugOn(.14);
  return col;
}

/** The light of room k's window, nothing when the room is dark: warm, pinker in some, a television's blue in one. */
vec3 roomLight(float k) {
  if (k > 5.5) return vec3(0.);
  float sd = floor(uSeed);
  if (abs(k - floor(hash12(vec2(sd, 3.)) * 6.)) < .5) return vec3(.3, .5, 1.) * (.6 + .4 * sin(uTime * 13. + sin(uTime * 7.) * 3.));
  float h = hash12(vec2(k, sd + 7.));
  return h < .22 ? vec3(0.) : mix(WARM, PINK * .8 + WARM * .3, step(.72, h));
}

/** The windows: rectangles of light on the facade, the curtains drawn, the room's lamp behind them. */
vec3 windows(vec3 ro, vec3 rd, float tmax) {
  if (rd.z > -.02) return vec3(0.);
  float t = (FACADE_Z - .02 - ro.z) / rd.z;
  if (t < .2 || t > tmax) return vec3(0.);
  vec3 p = ro + rd * t;
  // (the room whose window is nearest)
  float k = floor((p.x + 11.85) / 3. + .5);
  if (k < 0. || k > 5.) return vec3(0.);
  vec2 l = vec2(p.x + 11.85 - 3. * k, p.y - 1.55);
  vec2 q = abs(l) - vec2(.6, .5);
  float box = length(max(q, 0.)) + min(max(q.x, q.y), 0.);
  float aa = max(.008, t * gPix * 1.2 / max(-rd.z, .2));
  vec3 rc = roomLight(k);
  if (box > .45 || dot(rc, rc) < 1e-4) return vec3(0.);
  float inside = 1. - smoothstep(-aa, aa, box);
  float h = hash12(vec2(k, floor(uSeed) + 11.));
  // the curtains' soft folds (smoothed away when they get finer than a pixel); where they meet, a slit of brighter
  // light; the lamp's glow through them; a little of it spilling round the frame into the dust
  float folds = 1. + .2 * (1. - smoothstep(.015, .05, aa)) * sin(l.x * 21. + 1.5 * sin(l.x * 7. + k));
  float gx = (h - .5) * .5;
  vec2 lq = (l - vec2(gx, .2)) / vec2(.7, .6);
  float lamp = exp(-dot(lq, lq));
  float slit = exp(-(l.x - gx) * (l.x - gx) / .003);
  vec3 c = rc * ((.3 + .7 * lamp) * folds + slit * (.45 + .5 * lamp)) * inside;
  c += rc * exp(-max(box, 0.) * 10.) * .1;
  return c * plugOn(.345 + .055 * k) * 1.15;
}

/** The motel in neon: the roofline, the door frames, the walkway's posts, a lamp over each door, the windows. */
vec3 motelNeon(vec3 ro, vec3 rd, float tmax) {
  if (!crosses(ro, rd, vec3(-16.5, -1., -5.), vec3(8.5, 5., -.4), tmax)) return vec3(0.);
  vec3 col = vec3(0.);
  float surge = 1. + .8 * uSurge;
  // the roofline: a pink tube along the walkway's edge flaring up at both ends, a paler one under it
  float onR = .85 * surge;
  col += stroke(ro, rd, vec3(-14.2, ROOF_Y, FRONT_Z), vec3(6.2, ROOF_Y, FRONT_Z), PINK, plugOn(.22) * onR, tmax);
  col += stroke(ro, rd, vec3(-14.2, ROOF_Y, FRONT_Z), vec3(-15.3, ROOF_Y + .55, FRONT_Z + .3), PINK, plugOn(.28) * onR, tmax);
  col += stroke(ro, rd, vec3(6.2, ROOF_Y, FRONT_Z), vec3(7.3, ROOF_Y + .55, FRONT_Z + .3), PINK, plugOn(.29) * onR, tmax);
  col += stroke(ro, rd, vec3(-14.2, ROOF_Y - .3, FRONT_Z), vec3(6.2, ROOF_Y - .3, FRONT_Z), PALE, plugOn(.26) * .22 * surge, tmax);
  // the rooms, one after another (each only where the ray comes near it); between two, a post of the walkway
  for (int i = 0; i < 7; i++) {
    float k = float(i);
    float x0 = -14. + 3. * k;
    if (!passes(ro, rd, vec3(x0 + 1.5, 1.55, -3.05), 3.4, tmax)) continue;
    float o = .32 + .055 * k;
    float xd = x0 + .95;
    // the door's frame, mint
    float on = plugOn(o) * .55 * (1. + .3 * uSurge);
    vec3 a = vec3(xd - .48, 0., FACADE_Z), b = vec3(xd - .48, 2.1, FACADE_Z);
    vec3 c = vec3(xd + .48, 2.1, FACADE_Z), d = vec3(xd + .48, 0., FACADE_Z);
    col += stroke(ro, rd, a, b, MINT, on, tmax) + stroke(ro, rd, b, c, MINT, on, tmax) + stroke(ro, rd, c, d, MINT, on, tmax);
    // the lamp over it
    col += bulb(ro, rd, vec3(xd, 2.42, FACADE_Z + .14), WARM, 3. * plugOn(o), .12 * plugOn(o), tmax);
    // the walkway's post, pale
    col += stroke(ro, rd, vec3(x0, 0., POST_Z), vec3(x0, ROOF_Y - .3, POST_Z), PALE, plugOn(o + .03) * .28, tmax);
  }
  // (the last post, at the end of the walkway)
  col += stroke(ro, rd, vec3(6.1, 0., POST_Z), vec3(6.1, ROOF_Y - .3, POST_Z), PALE, plugOn(.71) * .28, tmax);
  return col + windows(ro, rd, tmax);
}

/** A point on a palm's trunk at height y (it leans more and more toward its top). */
vec3 palmAt(vec4 pm, float y) {
  float h = y / pm.z;
  return vec3(pm.x + pm.w * h * h * pm.z, y, pm.y + .4 * pm.w * h * h * pm.z);
}

/** One of a palm's fronds: its rib from the crown at top (its direction, length, rise, droop) to its tip, u at 0..1. */
vec3 frondAt(vec3 top, vec3 dir, float len, float rise, float droop, float u) {
  return top + dir * len * u + vec3(0., rise * u - droop * u * u, 0.);
}

/**
 * A palm in neon (its strokes come on from o): the trunk's outline as the ray sees it, chevrons up between its two
 * lines; a crown of fronds, each drawn as a leaf round its rib, veined with its leaflets. Swaying a little.
 */
vec3 palmNeon(vec3 ro, vec3 rd, vec4 pm, float o, float tmax) {
  vec3 col = vec3(0.);
  float H = pm.z;
  vec3 top = palmAt(pm, H);
  if (passes(ro, rd, palmAt(pm, H * .5), H * .5 + 1.4, tmax)) {
    float best = 1e3, tb = 0., yb = 0.;
    for (int i = 0; i < 4; i++) {
      vec3 a = palmAt(pm, H * float(i) * .25), b = palmAt(pm, H * float(i + 1) * .25);
      float tc, s;
      float d = raySegS(ro, rd, a, b, tc, s);
      if (d < best) { best = d; tb = tc; yb = mix(a.y, b.y, s); }
    }
    if (tb < tmax + .1) {
      float R = .26 - .09 * yb / H;
      float on = plugOn(o);
      // (the outline: where the ray grazes the trunk)
      col += line(BARK, abs(best - R), tb, on * .6);
      float v = yb - .17 * min(best / R, 1.);
      float ring = abs(fract(v / .7) - .5) * .7;
      col += line(BARK, max(ring, best - R), tb, on * .3 * step(.3, yb) * step(yb, H - .3));
    }
  }
  if (passes(ro, rd, top - vec3(0., .7, 0.), 5.4, tmax)) {
    for (int k = 0; k < 7; k++) {
      float fk = float(k);
      float hk = hash12(vec2(fk, pm.x));
      float ang = 6.2831853 * (fk + .35 * hk) / 7. + pm.x + .05 * sin(uTime * .6 + fk * 1.7 + pm.y);
      vec3 dir = vec3(cos(ang), 0., sin(ang));
      float len = 3.2 + .6 * hk;
      float rise = mod(fk, 2.) < .5 ? .9 : .35;
      float droop = 1.5 + .5 * hk + .08 * sin(uTime * .8 + fk * 2.3 + pm.x);
      if (!passes(ro, rd, frondAt(top, dir, len, rise, droop, .5), length(vec2(len * .5, droop * .75 + .5)) + 1., tmax)) continue;
      float best = 1e3, tb = 0., ub = 0.;
      vec3 a = top;
      for (int i = 1; i <= 3; i++) {
        vec3 b = frondAt(top, dir, len, rise, droop, float(i) / 3.);
        float tc, s;
        float d = raySegS(ro, rd, a, b, tc, s);
        if (d < best) { best = d; tb = tc; ub = (float(i - 1) + s) / 3.; }
        a = b;
      }
      if (tb > tmax + .1) continue;
      // the leaf: a spindle round its rib (its outline as the ray sees it), its leaflets slanting back to the crown
      float w = .34 * sin(3.1416 * ub) * (1. - .3 * ub) + .005;
      float on = plugOn(o + .02 + .006 * fk);
      col += line(LEAF, abs(best - w), tb, on * .6);
      float vein = abs(fract(ub * 9. - best / w * .6) - .5) / 9. * len;
      col += line(LEAF, max(vein, best - w), tb, on * .25);
    }
  }
  return col;
}

/** The pool's edge: a turquoise tube round the water. */
vec3 poolNeon(vec3 ro, vec3 rd, float tmax) {
  if (!passes(ro, rd, POOL_C, 6.4, tmax)) return vec3(0.);
  float on = plugOn(.7) * .55;
  vec3 a = POOL_C + vec3(-POOL_H.x - .1, .05, -POOL_H.y - .1), b = POOL_C + vec3(POOL_H.x + .1, .05, -POOL_H.y - .1);
  vec3 c = POOL_C + vec3(POOL_H.x + .1, .05, POOL_H.y + .1), d = POOL_C + vec3(-POOL_H.x - .1, .05, POOL_H.y + .1);
  return stroke(ro, rd, a, b, TURQ, on, tmax) + stroke(ro, rd, b, c, TURQ, on, tmax) + stroke(ro, rd, c, d, TURQ, on, tmax) + stroke(ro, rd, d, a, TURQ, on, tmax);
}

/** Garland g: from one palm's trunk to the next, the last to the sign's pole. */
void garlandEnds(int g, out vec3 A, out vec3 B) {
  A = g == 0 ? palmAt(PALMS[0], 5.2) : g == 1 ? palmAt(PALMS[3], 4.8) : palmAt(PALMS[1], 5.2);
  B = g == 0 ? palmAt(PALMS[3], 4.8) : g == 1 ? palmAt(PALMS[1], 5.2) : vec3(9., 6.2, 1.85);
}

/** The garlands: bulbs hung between the palms and on to the sign's pole, sagging; they light up one after another. */
vec3 garlands(vec3 ro, vec3 rd, float tmax) {
  vec3 col = vec3(0.);
  for (int g = 0; g < 3; g++) {
    vec3 A, B;
    garlandEnds(g, A, B);
    if (!passes(ro, rd, (A + B) * .5 - vec3(0., .65, 0.), length(B - A) * .5 + 1.2, tmax)) continue;
    for (int i = 1; i < 16; i++) {
      float s = float(i) / 16.;
      vec3 bp = mix(A, B, s) - vec3(0., 1.3 * 4. * s * (1. - s), 0.);
      vec3 v = bp - ro;
      float t = dot(v, rd);
      if (t < .2 || t > tmax + .2) continue;
      float d2 = max(dot(v, v) - t * t, 0.);
      float w = max(.05, t * gPix);
      float h = hash12(vec2(float(i), float(g) * 3.));
      vec3 bc = h < .3 ? PINK : h < .55 ? MINT : h < .8 ? vec3(1., .82, .55) : TURQ;
      float tw = .7 + .3 * sin(uTime * 2. + h * 30.) + .6 * uHat * step(.6, fract(h * 7.));
      tw *= plugOn(.78 + .12 * float(g * 15 + i) / 45.);
      col += bc * tw * (exp(-d2 / (w * w)) * (.05 / w) * (.05 / w) * 3. + exp(-sqrt(d2) * 6.) * .1);
    }
  }
  return col;
}

/** All the neon and the bulbs along a ray, up to tmax. */
vec3 neon(vec3 ro, vec3 rd, float tmax) {
  vec3 col = signNeon(ro, rd, tmax) + motelNeon(ro, rd, tmax) + poolNeon(ro, rd, tmax) + garlands(ro, rd, tmax);
  // the sign's pole: a thin turquoise tube
  col += stroke(ro, rd, vec3(9., 0., 1.85), vec3(9., 6.6, 1.85), TURQ, .35 * plugOn(0.), tmax);
  for (int i = 0; i < 4; i++) col += palmNeon(ro, rd, PALMS[i], .74 + .04 * float(i), tmax);
  return col;
}

// ---------------------------------------------------------------- their light on the ground and in the dust

/** A light's reach: falling as 1 / (1 + d²/r²), and gone by 3 r. */
float reach(float d2, float r) { float w = max(1. - d2 / (9. * r * r), 0.); return w * w / (1. + d2 / (r * r)); }

/** The light from l (colour c, reach r) falling on p, facing n. */
vec3 lightFrom(vec3 p, vec3 n, vec3 l, vec3 c, float r) {
  vec3 v = l - p;
  float d2 = dot(v, v) + 1e-4;
  return c * max(dot(n, v) * inversesqrt(d2), 0.) * reach(d2, r);
}

/** The neon's light falling on the ground at p (normal n). */
vec3 neonLight(vec3 p, vec3 n) {
  vec3 c = vec3(0.);
  // the roofline
  c += lightFrom(p, n, vec3(clamp(p.x, -14.2, 6.2), ROOF_Y, FRONT_Z), PINK, 2.) * 1.8 * plugOn(.22) * (1. + uSurge);
  // the nearest rooms: their doors, lamps and windows shine out of the facade, not into the rooms; the posts
  float front = smoothstep(FACADE_Z - .25, FACADE_Z + .3, p.z);
  float kc = clamp(floor((p.x + 14.) / 3.), 0., 6.);
  for (int j = -1; j <= 1; j++) {
    float k = kc + float(j);
    if (k < 0. || k > 6.) continue;
    float x0 = -14. + 3. * k;
    float o = .32 + .055 * k;
    vec3 rl = lightFrom(p, n, vec3(x0 + .95, clamp(p.y, .3, 2.1), FACADE_Z), MINT, 1.1) * .9 * plugOn(o);
    rl += lightFrom(p, n, vec3(x0 + .95, 2.42, FACADE_Z + .14), WARM, 1.5) * 1.3 * plugOn(o);
    rl += lightFrom(p, n, vec3(x0 + 2.15, clamp(p.y, 1.1, 2.), FACADE_Z), roomLight(k), 1.6) * 1.2 * plugOn(o + .025);
    c += rl * front;
    c += lightFrom(p, n, vec3(x0, clamp(p.y, .2, ROOF_Y - .3), POST_Z), PALE, .9) * .35 * plugOn(o + .03);
  }
  // the pool: its edge, and its water lit from under it
  vec2 pq = clamp(p.xz - POOL_C.xz, -POOL_H - .1, POOL_H + .1) + POOL_C.xz;
  c += lightFrom(p, n, vec3(pq.x, .05, pq.y), TURQ, 1.2) * 1.2 * plugOn(.7);
  // the sign: its slice, pink and mint, and its arrow's bulbs
  float surge = 1. + 1.5 * uSurge;
  c += lightFrom(p, n, SIGN_C + SIGN_N * .6 - vec3(0., .6, 0.), PINK * .6 + MINT * .5, 4.) * 3. * surge * plugOn(.09);
  c += lightFrom(p, n, SIGN_C + SIGN_N * .3 + SIGN_R * -.4 - vec3(0., 2.75, 0.), vec3(1., .8, .5), 2.6) * 1.2 * surge * plugOn(.14);
  // the palms: their crowns, their trunks
  for (int i = 0; i < 4; i++) {
    vec4 pm = PALMS[i];
    float o = .74 + .04 * float(i);
    c += lightFrom(p, n, palmAt(pm, pm.z) - vec3(0., .6, 0.), LEAF, 2.4) * 1.4 * plugOn(o + .03);
    c += lightFrom(p, n, palmAt(pm, clamp(p.y, .3, pm.z)), BARK, .9) * .5 * plugOn(o);
  }
  // the garlands
  for (int g = 0; g < 3; g++) {
    vec3 A, B;
    garlandEnds(g, A, B);
    float s = clamp(dot(p - A, B - A) / dot(B - A, B - A), 0., 1.);
    c += lightFrom(p, n, mix(A, B, s) - vec3(0., 5.2 * s * (1. - s), 0.), (PINK + MINT + WARM) * .33, 1.6) * .5 * plugOn(.84);
  }
  return c;
}

/** How much dust drifts at q: patches carried by the wind, thick near the ground. */
float dustAt(vec3 q) {
  float nz = textureLod(uCloudTex, vec3(q.xz * .06 + vec2(uTime * .025, 0.), q.y * .1 + .3), 0.).r;
  return smoothstep(.3, .75, nz) * exp(-max(q.y, 0.) * .35);
}

/**
 * The glow of the dust round a light at l (colour c, size r) seen along the ray up to tEnd: the light's gaussian
 * integrated along the ray, in the dust where the ray passes it nearest.
 */
vec3 airGlow(vec3 ro, vec3 rd, vec3 l, vec3 c, float r, float tEnd) {
  float tc = clamp(dot(l - ro, rd), 0., tEnd);
  vec3 q = ro + rd * tc;
  vec3 dv = l - q;
  float h2 = dot(dv, dv);
  if (h2 > 9. * r * r) return vec3(0.);
  return c * exp(-h2 / (r * r)) * r * dustAt(q);
}
/** The same round the nearest point of a line of light from a to b. */
vec3 airGlowLine(vec3 ro, vec3 rd, vec3 a, vec3 b, vec3 c, float r, float tEnd) {
  float tc, s;
  raySegS(ro, rd, a, b, tc, s);
  return airGlow(ro, rd, mix(a, b, s), c, r, tEnd);
}

/** The low dust drifting past, catching the neon's colours: round the roofline, the rooms, the pool, the sign, the palms. */
vec3 dustGlow(vec3 ro, vec3 rd, float tEnd) {
  vec3 c = airGlowLine(ro, rd, vec3(-14.2, ROOF_Y, FRONT_Z), vec3(6.2, ROOF_Y, FRONT_Z), PINK, 1.4, tEnd) * .7 * plugOn(.22) * (1. + uSurge);
  for (int i = 0; i < 7; i++) {
    float k = float(i);
    vec3 rc = MINT * .4 + WARM * .3 + roomLight(k) * .5;
    c += airGlow(ro, rd, vec3(-12.5 + 3. * k, 1.3, -3.4), rc, 1.2, tEnd) * .3 * plugOn(.32 + .055 * k);
  }
  c += airGlowLine(ro, rd, vec3(POOL_C.x - POOL_H.x + 1., .3, POOL_C.z), vec3(POOL_C.x + POOL_H.x - 1., .3, POOL_C.z), TURQ, 1.7, tEnd) * .45 * plugOn(.72);
  c += airGlow(ro, rd, SIGN_C + SIGN_N * .5 - vec3(0., .8, 0.), PINK * .6 + MINT * .5, 2.6, tEnd) * 1.4 * (1. + .8 * uSurge) * plugOn(.09);
  for (int i = 0; i < 4; i++) c += airGlow(ro, rd, palmAt(PALMS[i], PALMS[i].z) - vec3(0., .5, 0.), LEAF, 2.2, tEnd) * .9 * plugOn(.77 + .04 * float(i));
  return c * .25;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  PALE = uPal0;
  PINK = uPal1 * 1.2;
  TURQ = uPal2;
  MINT = uPal3;
  WARM = vec3(1., .62, .36);
  LEAF = mix(MINT, vec3(.45, 1., .2), .7);
  BARK = mix(MINT, vec3(.15, .9, .3), .6);
  gMoon = normalize(vec3(-.4, .3, -1.));
  gDusk = normalize(vec3(.6, 0., -.8));
  gCity = normalize(vec3(-.7, 0., -.7));
  gNight = uNight;
  gStorm = 0.;
  gSnake = 0.;
  gLaser = .2;
  gBeat = uBeat;
  gPix = 1. / (uRes.y * uFocal);
  vec3 ro = uCamPos;
  ro.y = max(ro.y, .6);
  vec3 rd = lookAt(ro, uCamTarget) * normalize(vec3(uv, uFocal));

  // ---- the ground and the pool's water
  float tG = rd.y < -1e-5 ? -ro.y / rd.y : 1e5;
  float tW = rd.y < -1e-5 ? (-.07 - ro.y) / rd.y : 1e5;
  vec3 pw = ro + rd * tW;
  bool inPool = abs(pw.x - POOL_C.x) < POOL_H.x && abs(pw.z - POOL_C.z) < POOL_H.y;
  vec3 pg = ro + rd * tG;
  bool overPool = abs(pg.x - POOL_C.x) < POOL_H.x && abs(pg.z - POOL_C.z) < POOL_H.y;
  float tHit = overPool ? (inPool ? tW : tG) : (tG < 3000. ? tG : 1e4);
  vec3 col;
  if (overPool) {
    float poolOn = plugOn(.72);
    if (inPool) {
      // ---- the water: lit turquoise from inside, rippling, the night and every neon trembling in it
      vec3 p = pw;
      vec2 rip = vec2(textureLod(uCloudTex, vec3(p.xz * .35, uTime * .05), 0.).r, textureLod(uCloudTex, vec3(p.xz * .35 + 3.1, uTime * .05 + .5), 0.).r) - .5;
      vec3 n = normalize(vec3(rip.x * .12, 1., rip.y * .12));
      vec3 r = reflect(rd, n);
      vec3 refl = playaSky(r) + neon(p + n * .02, r, 1e4);
      float fres = .04 + .96 * pow(1. - max(dot(-rd, n), 0.), 5.);
      float caus = textureLod(uCloudTex, vec3(p.xz * .8, uTime * .1), 0.).g;
      vec3 body = TURQ * (.05 + .95 * poolOn) * (.22 + .4 * smoothstep(.4, .8, caus)) * (1. + .2 * uBeat);
      col = mix(body, refl, clamp(fres + .25, 0., 1.));
    } else {
      // (the pool's wall under its edge, lit from the water)
      col = TURQ * (.05 + .95 * poolOn) * .3;
    }
  } else if (tG < 3000.) {
    // ---- the night playa, dark, the neon's light pooling on it
    vec3 p = pg;
    vec3 alb = playaAlbedo(p, rd, tG);
    vec3 n = gGroundN;
    vec3 amb = skyLight() * (.45 + .55 * n.y) + vec3(.6, .66, .9) * .4 * uNight * max(dot(n, gMoon), 0.);
    col = alb * (amb + neonLight(p + n * .02, n));
    col = mix(col, playaHaze(rd), 1. - exp(-tG * .0025));
  } else {
    col = playaSky(rd);
  }
  col += neon(ro, rd, tHit);

  // ---- the dust drifting past, low: the night's light in it (its layer integrated exactly along the ray in four
  // pieces, its pattern read once in each), and round every neon their colours
  float tEnd = min(tHit, 70.);
  vec3 glow = vec3(0.);
  float cover = 0.;
  const float DUST_K = .45;
  for (int i = 0; i < 4; i++) {
    float ta = tEnd * float(i) * .25, tb = tEnd * float(i + 1) * .25;
    float ya = max(ro.y + rd.y * ta, 0.), yb = max(ro.y + rd.y * tb, 0.);
    float m = abs(rd.y) > 1e-3 ? abs(exp(-DUST_K * ya) - exp(-DUST_K * yb)) / (DUST_K * abs(rd.y)) : exp(-DUST_K * (ya + yb) * .5) * (tb - ta);
    vec3 q = ro + rd * (ta + tb) * .5;
    float nz = textureLod(uCloudTex, vec3(q.xz * .05 + vec2(uTime * .02, 0.), q.y * .08 + .3), 0.).r;
    float dens = m * smoothstep(.35, .7, nz) * .015;
    glow += skyLight() * .8 * dens;
    cover += dens;
  }
  col = col * exp(-cover * .6) + glow + dustGlow(ro, rd, tEnd);
  gl_FragColor = vec4(hdrOut(col), 1.);
}
`,
});

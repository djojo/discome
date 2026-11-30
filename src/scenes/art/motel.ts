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

type State = { seed: number; chase: number; dropT: number; buzz: number };
const states = new WeakMap<object, State>();

/**
 * Le Motel: a retro roadside motel at night on the playa, a camp's: its rooms in a pink row under a walkway, mint doors,
 * warm windows (one with a television's blue), a line of neon along its roof; a pool glowing turquoise in front, the
 * neon trembling in the water; palms, garlands of bulbs, dust drifting past. On a tall pole its sign: a slice of
 * watermelon in neon, mint rind and pink flesh, and an arrow of chasing bulbs pointing at the rooms; no word anywhere.
 * A tube buzzes now and then; the arrow's bulbs step on the kick, the garlands twinkle on the hats; on the drop the
 * whole sign surges and its seeds light up one by one.
 */
export const motel = defineShaderScene({
  id: "tanit-motel",
  name: "Le Motel",
  energy: "calm",
  hdr: true,
  renderScale: 0.75,
  camera: { framings: FRAMINGS, glideBars: 4 },
  description:
    "Un motel rétro de bord de route la nuit sur la playa : chambres roses sous une coursive, portes menthe, néon le long du toit, piscine turquoise où tremblent les néons, palmiers, guirlandes, poussière qui passe. L'enseigne : une tranche de pastèque en néon et une flèche à ampoules, sans un mot.",
  params: [paletteParam("motel"), { type: "range", key: "night", label: "Nuit", min: 0, max: 1, step: 0.05, default: 1 }],
  uniforms: () => ({
    ...wantCloudNoise(),
    uNight: { value: 1 },
    uChase: { value: 0 },
    uBuzz: { value: 1 },
    uSurge: { value: 0 },
    uSeeds: { value: 0 },
  }),
  update(u, f, p, dt) {
    const bar = f.bpm > 0 ? 240 / f.bpm : 2;
    let s = states.get(u);
    if (!s || s.seed !== u.uSeed.value) states.set(u, (s = { seed: u.uSeed.value as number, chase: 0, dropT: 99, buzz: 1 }));
    u.uNight.value = num(p.night, 1);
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
${ART_LIB}
${CAMERA_GLSL}
${PLAYA_GLSL}

vec3 PINK, MINT, TURQ, PALE;
const vec3 SIGN_C = vec3(9., 8.2, 2.);
// the sign faces the road, turned a little toward the rooms
const vec3 SIGN_N = vec3(-.26, 0., .966);
const vec3 SIGN_R = vec3(.966, 0., .26);
const vec3 POOL_C = vec3(-3.5, 0., 3.5);
const vec2 POOL_H = vec2(4.5, 2.5);
const vec4 PALMS[4] = vec4[4](vec4(-17., 3., 8.5, .12), vec4(4.5, 4.5, 7.2, -.18), vec4(13., -2., 9.5, .1), vec4(-9.5, 8.5, 6.4, .2));

// what was hit: 0 walls, 1 doors, 2 windows, 3 roof, 4 posts, pole and sign box, 5 palm trunk, 6 fronds, 7 coping
float gMat;
float gRoom;

/** The motel: a row of rooms, their doors and windows sunk in, the walkway roof on its posts. */
float motelD(vec3 p) {
  float d = sdBox(p - vec3(-4., 1.7, -7.), vec3(10., 1.7, 3.));
  // (the walkway roof stands 2.3 m out of the block)
  if (d > 4.5) return d - 2.6;
  float cell = floor((p.x + 14.) / 3.);
  float cx = (fract((p.x + 14.) / 3.) - .5) * 3.;
  float inRow = abs(p.x + 4.) - 9.8;
  float door = max(sdBox(vec3(cx + .55, p.y - 1.05, p.z + 4.), vec3(.48, 1.05, .12)), inRow);
  float win = max(sdBox(vec3(cx - .65, p.y - 1.55, p.z + 4.), vec3(.6, .5, .12)), inRow);
  d = max(d, -min(door, win));
  gMat = 0.;
  gRoom = cell;
  if (min(door, win) < .03 && p.z < -3.85) gMat = door < win ? 1. : 2.;
  float roof = sdBox(p - vec3(-4., 3.5, -6.), vec3(10.2, .18, 4.3));
  float posts = max(sdBox(vec3(cx, p.y - 1.6, p.z + 2.1), vec3(.08, 1.6, .08)), abs(p.x + 4.) - 10.1);
  if (roof < d) { d = roof; gMat = 3.; }
  if (posts < d) { d = posts; gMat = 4.; }
  return d;
}

/** A palm: a leaning trunk ringed with old leaf bases, a crown of fronds arching out and down. */
float palmD(vec3 p, vec4 pm) {
  vec3 q = p - vec3(pm.x, 0., pm.y);
  float H = pm.z;
  if (length(q.xz) > 6. || q.y > H + 2.) return max(length(q.xz) - 5., q.y - H - 1.6);
  float h = clamp(q.y / H, 0., 1.);
  vec2 axis = vec2(pm.w, pm.w * .4) * h * h * H;
  float trunk = length(q.xz - axis) - (.27 - .1 * h) - .02 * sin(q.y * 9.);
  float d = max(trunk, max(-q.y, q.y - H)) * .9;
  float m = 5.;
  vec3 c = q - vec3(vec2(pm.w, pm.w * .4).x * H, H, pm.w * .4 * H);
  if (dot(c, c) < 26.) {
    float a = atan(c.z, c.x);
    const float N = 9.;
    float ai = (floor((a - pm.x) / 6.2831853 * N) + .5) / N * 6.2831853 + pm.x;
    for (int k = -1; k <= 1; k++) {
      float ak = ai + float(k) * 6.2831853 / N;
      vec2 dir = vec2(cos(ak), sin(ak));
      float along = dot(c.xz, dir);
      float side = dot(c.xz, vec2(-dir.y, dir.x));
      float t = clamp(along / 3.6, 0., 1.);
      float y = .55 * t - 1.7 * t * t;
      float w = .4 * sin(t * 3.1416) + .02;
      float blade = max(abs(c.y - y) - .04, abs(side) - w * (.65 + .35 * abs(sin(along * 13.))));
      blade = max(blade, max(-along, along - 3.6)) * .7;
      if (blade < d) { d = blade; m = 6.; }
    }
  }
  gMat = m;
  return d;
}

/** The pool's coping: a white rim round the water. */
float poolRim(vec3 p) {
  vec3 q = p - POOL_C;
  float outer = sdBox(q - vec3(0., .02, 0.), vec3(POOL_H.x + .5, .1, POOL_H.y + .5));
  float inner = sdBox(q, vec3(POOL_H.x, .6, POOL_H.y));
  return max(outer, -inner);
}

/** The sign in its own frame: the slice (a half disc, flat edge up) and the arrow under it. */
vec2 signUV(vec3 p) { vec3 q = p - SIGN_C; return vec2(dot(q, SIGN_R), q.y); }
float signShape(vec2 l) {
  float slice = max(length(l - vec2(0., .6)) - 2.6, l.y - .6);
  float arrow = sdBox(vec3(l - vec2(-.4, -2.75), 0.), vec3(2.4, .45, 1.));
  arrow = min(arrow, max(abs(l.x + 3.) * .55 + abs(l.y + 2.75) - .85, -l.x - 4.4));
  return min(slice, arrow);
}
float signD(vec3 p) {
  float pole = sdCapsule(p, vec3(9., 0., 1.85), vec3(9., 6.6, 1.85), .17);
  vec3 q = p - SIGN_C;
  float lz = dot(q, SIGN_N);
  float panel = max(signShape(signUV(p)), abs(lz + .14) - .1);
  return min(pole, panel);
}

float sceneD(vec3 p) {
  float d = motelD(p);
  float m = gMat, room = gRoom;
  for (int i = 0; i < 4; i++) {
    float pd = palmD(p, PALMS[i]);
    if (pd < d) { d = pd; m = gMat; }
  }
  float s = signD(p);
  if (s < d) { d = s; m = 4.; }
  float r = poolRim(p);
  if (r < d) { d = r; m = 7.; }
  gMat = m;
  gRoom = room;
  return d;
}

float march(vec3 ro, vec3 rd, float tmax, int steps) {
  float t = .05;
  for (int i = 0; i < 120; i++) {
    if (i >= steps) break;
    float d = sceneD(ro + rd * t);
    if (d < .0015 * t) return t;
    t += d;
    if (t > tmax) break;
  }
  return -1.;
}

// ---------------------------------------------------------------- the neon and the bulbs

/** A tube of neon at distance d (m) from the ray seen at distance t: its white-hot core and its halo. */
vec3 tube(vec3 c, float d, float t, float on) {
  float w = max(.035, t * gPix * .8);
  return c * on * (exp(-d * d / (w * w)) * (.035 / w) * 7. + exp(-d * 4.) * .35);
}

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
  col += tube(MINT, abs(r - 2.45) + 10. * (1. - below), t, surge * .55);
  col += tube(MINT * vec3(.6, 1., .7), abs(r - 2.12) + 10. * (1. - below), t, surge * .4);
  col += tube(PINK, length(vec2(max(abs(l.x) - 2.1, 0.), l.y - .52)), t, surge * uBuzz);
  // the flesh: a pink panel lit by its tubes, its seeds dark, lit one by one on the drop
  float flesh = (1. - smoothstep(1.95, 2.02, r)) * below * step(c.y, -.04);
  if (flesh > 0.) {
    vec3 fc = PINK * .5 * (.6 + .4 * (1. - r / 2.)) * (1. + .35 * uSurge);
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
  col += vec3(1., .85, .55) * (exp(-best * best / (w * w)) * (.07 / w) * (.07 / w) * (on * 5. + .25) + exp(-best * 6.) * .2 * on) * surge;
  return col;
}

/** Distance from the ray to the segment ab, and where along the ray. */
float raySeg(vec3 ro, vec3 rd, vec3 a, vec3 b, out float tc) {
  vec3 ba = b - a, oa = ro - a;
  float bb = dot(ba, ba), rb = dot(rd, ba), ro2 = dot(rd, oa), bo = dot(ba, oa);
  float den = bb - rb * rb;
  float s = den > 1e-6 ? clamp((bo - rb * ro2) / den, 0., 1.) : 0.;
  tc = max(dot(a + ba * s - ro, rd), 0.);
  return length(ro + rd * tc - (a + ba * s));
}

/** The neon along the edge of the walkway roof; the lamp over each door. */
vec3 roofNeon(vec3 ro, vec3 rd, float tmax) {
  float tc;
  float d = raySeg(ro, rd, vec3(-14.2, 3.34, -1.66), vec3(6.2, 3.34, -1.66), tc);
  vec3 col = tc < tmax + .2 ? tube(PINK, d, tc, 1. + .8 * uSurge) : vec3(0.);
  for (int k = 0; k < 7; k++) {
    vec3 lp = vec3(-14. + 3. * float(k) + .95, 2.4, -3.82);
    vec3 v = lp - ro;
    float t = dot(v, rd);
    if (t < .2 || t > tmax + .2) continue;
    float d2 = max(dot(v, v) - t * t, 0.);
    float w = max(.05, t * gPix);
    col += vec3(1., .8, .5) * (exp(-d2 / (w * w)) * (.05 / w) * (.05 / w) * 4. + exp(-sqrt(d2) * 5.) * .15);
  }
  return col;
}

/** The garlands: bulbs hung between the palms and on to the sign's pole, sagging. */
vec3 garlands(vec3 ro, vec3 rd, float tmax) {
  vec3 col = vec3(0.);
  for (int g = 0; g < 3; g++) {
    vec3 A = g == 0 ? vec3(-17., 5.2, 3.) : g == 1 ? vec3(-9.5, 4.8, 8.5) : vec3(4.5, 5.2, 4.5);
    vec3 B = g == 0 ? vec3(-9.5, 4.8, 8.5) : g == 1 ? vec3(4.5, 5.2, 4.5) : vec3(9., 6.2, 1.9);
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
      col += bc * tw * (exp(-d2 / (w * w)) * (.05 / w) * (.05 / w) * 3. + exp(-sqrt(d2) * 6.) * .1);
    }
  }
  return col;
}

/** The light falling on a surface at p (normal n): the night, the neon, the door lamps, the pool. */
vec3 lightAt(vec3 p, vec3 n) {
  vec3 c = skyLight() * (.45 + .55 * n.y) + vec3(.6, .66, .9) * .4 * uNight * max(dot(n, gMoon), 0.);
  // the roof's neon: a line of pink light
  vec3 lp = vec3(clamp(p.x, -14.2, 6.2), 3.34, -1.66);
  vec3 v = lp - p;
  float d2 = dot(v, v);
  c += PINK * (1. + uSurge) * 2.2 * max(dot(n, v) * inversesqrt(d2) * .8 + .2, 0.) / (1. + d2 * .8);
  // the sign, pink and mint
  vec3 sv = SIGN_C + SIGN_N * .6 - vec3(0., .6, 0.) - p;
  float s2 = dot(sv, sv);
  c += (PINK * .6 + MINT * .5) * (1. + 1.5 * uSurge) * 22. * max(dot(n, sv) * inversesqrt(s2), 0.) / (s2 + 6.);
  // the lamp over the nearest door
  float k = clamp(floor((p.x + 14.) / 3.), 0., 6.);
  vec3 dl = vec3(-14. + 3. * k + .95, 2.4, -3.82) - p;
  float l2 = dot(dl, dl);
  c += vec3(1., .75, .45) * 2.5 * max(dot(n, dl) * inversesqrt(l2), 0.) / (1. + l2 * 1.5);
  // the pool's glow, from below
  vec3 pv = POOL_C - vec3(0., .3, 0.) - p;
  float p2 = dot(pv, pv);
  c += TURQ * 6. * max(dot(n, pv) * inversesqrt(p2) * .7 + .3, 0.) / (p2 + 8.);
  return c;
}

/** A surface's colour and its light. */
vec3 shade(vec3 p, vec3 rd, vec3 n, float m, float room) {
  vec3 alb;
  vec3 em = vec3(0.);
  if (m < .5) alb = mix(PALE, PINK, .35) * .55;
  else if (m < 1.5) alb = MINT * .45;
  else if (m < 2.5) {
    // a window: warm behind its curtain, or dark; one with a television's blue
    float h = hash12(vec2(room, 7.));
    alb = vec3(.05);
    float folds = .8 + .2 * sin(p.x * 25.);
    em = h < .25 ? vec3(0.) : h < .38 ? vec3(.3, .5, 1.) * (.6 + .4 * sin(uTime * 13. + sin(uTime * 7.) * 3.)) : vec3(1., .66, .35) * 1.1 * folds;
  } else if (m < 3.5) alb = vec3(.35, .3, .32);
  else if (m < 4.5) alb = vec3(.12, .12, .14);
  else if (m < 5.5) alb = vec3(.18, .13, .09);
  else if (m < 6.5) alb = vec3(.06, .14, .08);
  else alb = vec3(.75, .73, .7);
  return alb * lightAt(p + n * .05, n) + em;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  PALE = uPal0;
  PINK = uPal1 * 1.2;
  TURQ = uPal2;
  MINT = uPal3;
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
  float tW = rd.y < -1e-5 ? (-.15 - ro.y) / rd.y : 1e5;
  vec3 pw = ro + rd * tW;
  bool inPool = abs(pw.x - POOL_C.x) < POOL_H.x && abs(pw.z - POOL_C.z) < POOL_H.y;
  vec3 pg = ro + rd * tG;
  bool overPool = abs(pg.x - POOL_C.x) < POOL_H.x && abs(pg.z - POOL_C.z) < POOL_H.y;
  float tFloor = overPool ? (inPool ? tW : 1e5) : tG;
  float tMax = min(tFloor, 400.);
  float t = march(ro, rd, tMax, 110);
  float tHit = t > 0. ? t : (tFloor < 3000. ? tFloor : 1e4);
  vec3 col;
  if (t > 0.) {
    vec3 p = ro + rd * t;
    const vec2 e = vec2(1., -1.) * .003;
    vec3 n = normalize(e.xyy * sceneD(p + e.xyy) + e.yyx * sceneD(p + e.yyx) + e.yxy * sceneD(p + e.yxy) + e.xxx * sceneD(p + e.xxx));
    sceneD(p);
    col = shade(p, rd, n, gMat, gRoom);
    col = mix(col, playaHaze(rd), 1. - exp(-t * .003));
  } else if (overPool && inPool) {
    // ---- the water: lit turquoise from inside, rippling, the night and the neon in it
    vec3 p = pw;
    vec2 rip = vec2(textureLod(uCloudTex, vec3(p.xz * .35, uTime * .05), 0.).r, textureLod(uCloudTex, vec3(p.xz * .35 + 3.1, uTime * .05 + .5), 0.).r) - .5;
    vec3 n = normalize(vec3(rip.x * .12, 1., rip.y * .12));
    vec3 r = reflect(rd, n);
    float tr = march(p + n * .02, r, 60., 60);
    vec3 refl;
    if (tr > 0.) {
      vec3 q = p + r * tr;
      const vec2 e = vec2(1., -1.) * .004;
      vec3 qn = normalize(e.xyy * sceneD(q + e.xyy) + e.yyx * sceneD(q + e.yyx) + e.yxy * sceneD(q + e.yxy) + e.xxx * sceneD(q + e.xxx));
      sceneD(q);
      refl = shade(q, r, qn, gMat, gRoom);
    } else refl = playaSky(r);
    float trr = tr > 0. ? tr : 1e4;
    refl += signNeon(p, r, trr) + roofNeon(p, r, trr) + garlands(p, r, trr);
    float fres = .04 + .96 * pow(1. - max(dot(-rd, n), 0.), 5.);
    float caus = textureLod(uCloudTex, vec3(p.xz * .8, uTime * .1), 0.).g;
    vec3 body = TURQ * (.35 + .5 * smoothstep(.4, .8, caus)) * (1. + .2 * uBeat);
    col = mix(body, refl, clamp(fres + .25, 0., 1.));
  } else if (tFloor < 3000.) {
    vec3 p = pg;
    vec3 alb = playaAlbedo(p, rd, tG);
    vec3 n = gGroundN;
    col = alb * lightAt(p, n);
    col = mix(col, playaHaze(rd), 1. - exp(-tG * .0025));
  } else {
    col = playaSky(rd);
  }
  col += signNeon(ro, rd, tHit) + roofNeon(ro, rd, tHit) + garlands(ro, rd, tHit);
  // ---- the dust drifting past, low, catching the neon
  float lowest = min(ro.y, ro.y + rd.y * min(tHit, 80.));
  float n0 = textureLod(uCloudTex, vec3((ro.xz + rd.xz * min(tHit, 30.) * .5) * .03 + vec2(uTime * .02, 0.), .3), 0.).r;
  float haze = (1. - exp(-min(tHit, 80.) * .012)) * exp(-max(lowest, 0.) * .35) * smoothstep(.35, .8, n0);
  col = mix(col, skyLight() * 1.2 + PINK * .12 + TURQ * .05, haze * .55);
  gl_FragColor = vec4(hdrOut(col), 1.);
}
`,
});

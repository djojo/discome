import * as THREE from "three";
import { defineShaderScene } from "../shader/defineShaderScene";
import { paletteParam } from "../palettes";
import { num } from "../utils";
import { ART_LIB } from "./lib.glsl";
import { wantCloudNoise } from "./cloudnoise";
import { PLAYA_GLSL } from "./playa.glsl";

/**
 * Where the camera stands on the coast (metres: the sea at y = 0, Es Vedrà ~2 km out toward -z, a little to the right;
 * yaw 0 looks along -z, positive to the right; pitch up; focal as everywhere).
 */
type Shot = { x: number; y: number; z: number; yaw: number; pitch: number; focal: number; tag?: string };
const SHOTS: Shot[] = [
  // from the cliff path, the island whole, the sky over it
  { x: 0, y: 32, z: 0, yaw: 0.05, pitch: 0.03, focal: 1.3 },
  // a long lens on its ridge and the sun going down behind it, from the water's edge
  { x: 60, y: 6, z: 0, yaw: 0.13, pitch: 0.045, focal: 2.6 },
  // low over the water
  { x: -80, y: 9, z: 150, yaw: 0.02, pitch: 0.05, focal: 1.5 },
  // from high on the cliffs: the sea spread out below
  { x: 40, y: 140, z: 300, yaw: 0.04, pitch: -0.02, focal: 1.4 },
  // the night: up at the sign of Tanit in the stars over the island
  { x: 0, y: 40, z: 0, yaw: -0.1, pitch: 0.2, focal: 1.2, tag: "night" },
  // the drop: wide, the sign blazing over the island
  { x: 0, y: 45, z: 100, yaw: -0.06, pitch: 0.15, focal: 1.1, tag: "drop" },
];

type State = {
  seed: number;
  start: number;
  phase: number;
  sign: number;
  blaze: number;
  ripT: number;
  boatX: number;
  boatZ: number;
  phrase: number;
  from: Shot;
  to: Shot;
  k: number;
  camT: number;
};
const states = new WeakMap<object, State>();
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * L'Île: Es Vedrà, the rock island off Ibiza's coast that legend gives to Tanit, at sunset over the Mediterranean.
 * The sun goes down behind its ridge, its path of glitter on the sea flaring on the kick, a ripple of light running
 * over the water from the island to us; a sailing boat crosses. The dusk turns rose, then the night comes: the
 * crescent moon, the Milky Way, and in the stars the sign of Tanit drawing itself line by line in gold, mirrored in the
 * sea; it blazes on the drop.
 */
export const island = defineShaderScene({
  id: "tanit-island",
  name: "L'Île",
  energy: "calm",
  hdr: true,
  renderScale: 0.75,
  description:
    "Es Vedrà, l'île de Tanit au large d'Ibiza, au coucher du soleil sur la Méditerranée : le soleil descend derrière sa crête, sa traînée scintille sur la mer au kick, un voilier passe. Le crépuscule rosit, puis la nuit vient : le croissant de lune, la Voie lactée, et dans les étoiles le signe de Tanit qui se trace en or, reflété par la mer ; il s'embrase au drop.",
  params: [
    paletteParam("tanitNuit"),
    { type: "range", key: "start", label: "Heure au départ", min: 0, max: 1, step: 0.05, default: 0.15 },
    { type: "range", key: "pace", label: "Vitesse du jour", min: 0, max: 3, step: 0.1, default: 1 },
  ],
  uniforms: () => ({
    ...wantCloudNoise(),
    uCam: { value: new THREE.Vector3(0, 32, 0) },
    uView: { value: new THREE.Vector3(0.05, 0.03, 1.3) },
    uPhase: { value: 0.15 },
    uSunD: { value: new THREE.Vector3(0.2, 0.05, -1).normalize() },
    uSign: { value: 0 },
    uBlaze: { value: 0 },
    uRipple: { value: new THREE.Vector2(0, 0) },
    uBoat: { value: new THREE.Vector2(-200, -900) },
    uGlint: { value: 1 },
  }),
  update(u, f, p, dt) {
    let s = states.get(u);
    if (!s || s.seed !== u.uSeed.value) {
      const sh = pick(SHOTS.filter((x) => !x.tag));
      states.set(u, (s = { seed: u.uSeed.value as number, start: num(p.start, 0.15), phase: num(p.start, 0.15), sign: 0, blaze: 0, ripT: 9, boatX: -700 + Math.random() * 900, boatZ: -260 - Math.random() * 200, phrase: -1, from: sh, to: sh, k: 1, camT: Math.random() * 100 }));
    }
    const bpm = f.bpm > 0 ? f.bpm : 120;
    const bar = (60 / bpm) * 4;
    const build = f.section === "build" ? f.buildProgress : 0;
    // ---- the day goes down: a few minutes from the sun over the sea to the night, then the night stays (a new time
    // set by hand starts over from it)
    if (num(p.start, 0.15) !== s.start) {
      s.start = num(p.start, 0.15);
      s.phase = s.start;
      s.sign = 0;
    }
    s.phase = Math.min(1, s.phase + (dt / 200) * num(p.pace, 1) * (1 + 2 * build));
    const ph = s.phase;
    const el = 0.07 - ph * 0.25 - Math.max(ph - 0.5, 0) * 0.25;
    const az = 0.22 + ph * 0.05;
    (u.uSunD.value as THREE.Vector3).set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    u.uPhase.value = ph;
    // ---- the sign of Tanit, drawn in the stars once they are out: over eight bars, faster through a build
    const night = Math.min(1, Math.max(0, (ph - 0.78) / 0.12));
    if (night > 0) s.sign = Math.min(1, s.sign + (dt / (8 * bar)) * (1 + 2.5 * build) * night);
    if (f.drop) s.blaze = 1;
    s.blaze = Math.max(s.blaze - dt * 0.22, f.section === "build" ? smoothstep01((build - 0.8) / 0.2) * 0.5 : 0);
    u.uSign.value = s.sign;
    u.uBlaze.value = s.blaze;
    // ---- the kick: a ripple of light over the water from the island to us; the glitter flares
    if (f.beat) s.ripT = 0;
    s.ripT += dt;
    (u.uRipple.value as THREE.Vector2).set(Math.min(1, s.ripT / ((60 / bpm) * 1.5)), Math.exp(-s.ripT * 1.5) * (f.section === "drop" ? 1.4 : 1));
    u.uGlint.value = 1 + 0.9 * f.beatPulse + 0.6 * s.blaze;
    // ---- the sailing boat, crossing slowly
    s.boatX += dt * 1.4;
    if (s.boatX > 900) s.boatX = -900;
    (u.uBoat.value as THREE.Vector2).set(s.boatX, s.boatZ);
    // ---- the camera: a new place on every phrase (every 16 s without a tempo), a cut on the director's cuts
    s.camT += dt;
    const phrase = f.bpm > 0 ? Math.floor(f.bar / 8) : Math.floor(s.camT / 16);
    const ok = (x: Shot) => !x.tag || (x.tag === "night" && night > 0.5);
    let next: Shot | null = null;
    if (f.drop) next = SHOTS.find((x) => x.tag === "drop")!;
    else if (phrase !== s.phrase || f.camCut) next = pick(SHOTS.filter((x) => x !== s!.to && ok(x)));
    if (s.phrase < 0) next = null;
    s.phrase = phrase;
    if (next) {
      if (f.camCut || f.drop) {
        s.from = s.to = next;
        s.k = 1;
      } else {
        s.from = current(s);
        s.to = next;
        s.k = 0;
      }
    }
    s.k = Math.min(1, s.k + dt / (bar * (f.section === "breakdown" ? 4 : 3)));
    const c = current(s);
    // a slow drift, so a held view keeps breathing
    const t = s.camT;
    (u.uCam.value as THREE.Vector3).set(c.x + 18 * Math.sin(t * 0.05), Math.max(3, c.y + 2 * Math.sin(t * 0.07)), c.z);
    (u.uView.value as THREE.Vector3).set(c.yaw + 0.012 * Math.sin(t * 0.06 + 1), c.pitch + 0.006 * Math.sin(t * 0.083), c.focal * (1 + 0.04 * build));
  },
  fragment: /* glsl */ `
uniform vec3 uCam;
uniform vec3 uView;
uniform float uPhase;
uniform vec3 uSunD;
uniform float uSign;
uniform float uBlaze;
uniform vec2 uRipple;
uniform vec2 uBoat;
uniform float uGlint;
${ART_LIB}
${PLAYA_GLSL}

float gNightI;   // 0 day .. 1 night (the stars out)
float gDuskI;    // 0 sun up .. 1 well down

// ------------------------------------------------------------------------------------------------------- the islands
const vec3 VEDRA = vec3(120., 0., -2100.);
const vec2 VEDRA_R = vec2(520., 300.);
const vec3 VNELL = vec3(-640., 0., -1650.);
const vec2 VNELL_R = vec2(330., 115.);
const float VNELL_A = -.35;

/** A tent: h at c, falling kl a unit to its left, kr to its right. */
float tent(float x, float c, float h, float kl, float kr) { return h - kl * max(c - x, 0.) - kr * max(x - c, 0.); }
float smax2(float a, float b) { return smax(a, b, .06); }

/**
 * Es Vedrà as seen from the coast: its summit a little left of the middle over a sheer left face, its right side a
 * long ridge stepping down; a cliff into the sea all round. x across its width (-1..1), v across its depth (-1..1).
 */
float vedraH(vec2 w) {
  vec2 l = (w - VEDRA.xz) / VEDRA_R;
  if (abs(l.x) >= 1. || abs(l.y) >= 1.) return 0.;
  float x = l.x;
  float r = smax2(smax2(tent(x, -.15, 1., 1.6, .95), tent(x, .45, .6, 2.5, 1.5)), smax2(tent(x, -.58, .5, 1.4, 3.), tent(x, .8, .32, 2., 1.3)));
  // sheer cliffs all round, straight out of the sea
  r = smax2(r, .3 * (1. - smoothstep(.8, .97, abs(x))));
  r += .05 * (vn2(vec2(x * 9., 3.)) - .5) + .025 * (vn2(vec2(x * 23., 7.)) - .5);
  float v = l.y - .15 * x;
  float sec = pow(max(1. - v * v, 0.), .35) * pow(max(1. - x * x, 0.), .2);
  float h = 382. * max(r, 0.) * sec;
  // its rock: crags and gullies
  h += ((vn2(w / 40.) - .5) * 16. + (vn2(w / 13.) - .5) * 6.) * smoothstep(0., 40., h);
  return max(h, 0.);
}
/** Es Vedranell, lower and long, nearer the coast on the left, like a lizard asleep on the water. */
vec2 vnellLocal(vec2 w) { vec2 d = w - VNELL.xz; float c = cos(VNELL_A), s = sin(VNELL_A); return vec2(c * d.x + s * d.y, -s * d.x + c * d.y) / VNELL_R; }
float vnellH(vec2 w) {
  vec2 l = vnellLocal(w);
  if (abs(l.x) >= 1. || abs(l.y) >= 1.) return 0.;
  float x = l.x;
  float r = smax2(smax2(tent(x, -.3, 1., 1.4, 1.), tent(x, .45, .7, 1.5, 1.8)), tent(x, -.75, .5, 2., 2.));
  r += .06 * (vn2(vec2(x * 11., 13.)) - .5);
  float sec = pow(max(1. - l.y * l.y, 0.), .5) * pow(max(1. - x * x, 0.), .3);
  float h = 123. * max(r, 0.) * sec;
  h += ((vn2(w / 30.) - .5) * 10.) * smoothstep(0., 25., h);
  return max(h, 0.);
}
float islandsH(vec2 w) { return max(vedraH(w), vnellH(w)); }
/** How far from either island's foot, across the water (a bound: a ray may move on that far). */
float footD(vec2 w) {
  vec2 a = (w - VEDRA.xz) / VEDRA_R;
  vec2 b = vnellLocal(w);
  return min((length(a) - 1.) * VEDRA_R.y, (length(b) - 1.) * VNELL_R.y);
}

/** March the islands' heights along the ray, up to tmax. */
bool marchIslands(vec3 ro, vec3 rd, float tmax, int steps, out float tOut) {
  tOut = 1e9;
  vec3 bmin = vec3(-1050., 0., -2420.), bmax = vec3(660., 410., -1480.);
  vec3 m = 1. / rd;
  vec3 ta = (bmin - ro) * m, tb = (bmax - ro) * m;
  vec3 tmn = min(ta, tb), tmx = max(ta, tb);
  float te = max(max(tmn.x, tmn.y), max(tmn.z, 0.)), tx = min(min(tmx.x, tmx.y), tmx.z);
  tx = min(tx, tmax);
  if (te >= tx) return false;
  float t = te;
  float hor = max(length(rd.xz), 1e-3);
  for (int i = 0; i < 120; i++) {
    if (i >= steps) break;
    vec3 p = ro + rd * t;
    float fd = footD(p.xz);
    float st;
    if (fd > 2.) st = fd / hor + 1.;
    else {
      float dy = p.y - islandsH(p.xz);
      if (dy < .0015 * t) { tOut = t; return true; }
      st = max(dy * .3, .0008 * t);
    }
    t += st;
    if (t > tx) break;
  }
  return false;
}

// ------------------------------------------------------------------------------------------------------------ the sky
const vec3 SIGN_C = vec3(-.36, .40, -1.);
const vec3 VENUS = vec3(-.04, .24, -1.);

/** The sign of Tanit in the stars: fourteen stars, its lines drawn in gold one after another (uSign), blazing (uBlaze). */
vec3 signOfTanit(vec3 rd) {
  vec3 S0 = normalize(SIGN_C);
  float c0 = dot(rd, S0);
  if (c0 < .97) return vec3(0.);
  vec3 sr = normalize(cross(S0, vec3(0., 1., 0.)));
  vec3 su = cross(sr, S0);
  vec2 q = vec2(dot(rd, sr), dot(rd, su)) / c0;
  vec2 P[14];
  P[0] = vec2(-.075, -.1); P[1] = vec2(.075, -.1); P[2] = vec2(.0375, -.035); P[3] = vec2(0., .03); P[4] = vec2(-.0375, -.035);
  P[5] = vec2(-.085, .045); P[6] = vec2(.085, .045); P[7] = vec2(-.098, .085); P[8] = vec2(.098, .085);
  vec2 HC = vec2(0., .108);
  const float HR = .034;
  for (int i = 0; i < 5; i++) { float a = 1.5708 + float(i) * 1.2566; P[9 + i] = HC + HR * vec2(cos(a), sin(a)); }
  float px = gPix;
  float w = px * (.9 + 1.2 * uBlaze);
  vec3 gold = uAccent * vec3(1.15, 1., .8);
  float line = 0., glow = 0.;
  // the pieces in the order the pen draws them: the base, the right side, the left, the neck, the arms, their raised
  // ends, then the head's circle
  vec2 A[10];
  vec2 B[10];
  A[0] = P[0]; B[0] = P[1];
  A[1] = P[1]; B[1] = P[2];
  A[2] = P[2]; B[2] = P[3];
  A[3] = P[0]; B[3] = P[4];
  A[4] = P[4]; B[4] = P[3];
  A[5] = P[3]; B[5] = vec2(0., .045);
  A[6] = P[5]; B[6] = P[6];
  A[7] = P[5]; B[7] = P[7];
  A[8] = P[6]; B[8] = P[8];
  float prog = uSign * 10.;
  vec2 pen = vec2(9.);
  for (int i = 0; i < 9; i++) {
    float f = clamp(prog - float(i), 0., 1.);
    if (f <= 0.) break;
    vec2 a = A[i], b = mix(A[i], B[i], f);
    vec2 pa = q - a, ba = b - a;
    float d = length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-9), 0., 1.));
    line = max(line, exp(-d * d / (w * w)));
    glow += exp(-d / (px * 6.)) * .04;
    if (f < 1.) pen = b;
  }
  float fc = clamp(prog - 9., 0., 1.);
  if (fc > 0.) {
    vec2 v = q - HC;
    float ang = mod(atan(v.y, v.x) - 1.5708 + 6.2832, 6.2832);
    if (ang <= fc * 6.2832) {
      float d = abs(length(v) - HR);
      line = max(line, exp(-d * d / (w * w)));
      glow += exp(-d / (px * 6.)) * .04;
    }
    if (fc < 1.) pen = HC + HR * vec2(cos(1.5708 + fc * 6.2832), sin(1.5708 + fc * 6.2832));
  }
  vec3 col = gold * (line * (1.1 + 2.5 * uBlaze) + glow * (1. + 4. * uBlaze));
  // the pen's tip, burning
  float dp = length(q - pen);
  col += gold * 1.6 * exp(-dp * dp / (px * px * 6.)) * step(uSign, .999);
  // the stars, brighter once the line has reached them
  for (int i = 0; i < 14; i++) {
    float d = length(q - P[i]);
    float tw = .8 + .2 * sin(uTime * 3. + float(i) * 2.1) + .5 * uHat;
    float on = .45 + .55 * smoothstep(.0, .05, uSign * 1.1 - float(i) / 14.) + 1.5 * uBlaze;
    col += vec3(1., .93, .8) * exp(-d * d / (px * px * 1.4)) * 2.2 * tw * on;
  }
  return col * gNightI;
}

/** The sky: the sun and its glow, the dusk's gold and rose, the clouds lit from below, then the night and its stars. */
vec3 islandSky(vec3 ro, vec3 rd) {
  float y = max(rd.y, 0.);
  float sEl = uSunD.y;
  float cs = dot(rd, uSunD);
  float aS = acos(clamp(cs, -1., 1.));
  float toward = dot(normalize(rd.xz + 1e-5), normalize(uSunD.xz)) * .5 + .5;
  vec3 zen = mix(vec3(.07, .12, .3), vec3(.05, .06, .2) + uBase * .5, gDuskI);
  zen = mix(zen, uBase * .5, gNightI);
  vec3 horT = mix(vec3(1., .5, .22), vec3(.85, .3, .14), gDuskI);
  vec3 horA = mix(vec3(.42, .36, .46), uPal1 * .55 + vec3(.03, 0., .06), gDuskI);
  vec3 hor = mix(horA, horT, toward * toward);
  hor = mix(hor, uBase * 1.4 + uPal1 * .1, gNightI);
  vec3 c = mix(zen, hor, pow(1. - y, 6.));
  // the glow round the sun, lingering a while after it has set
  float glowOn = (1. - gNightI) * (1. - .55 * gDuskI);
  c += vec3(1.6, .75, .32) * exp(-aS * 9.) * .22 * glowOn * (.6 + .4 * toward);
  c += vec3(1.9, 1.05, .45) * exp(-aS * 45.) * .55 * glowOn * (1. - gDuskI);
  // the sun itself, red as it nears the sea
  if (sEl > -.03) {
    const float R = .011;
    float disc = 1. - smoothstep(R - gPix, R + gPix, aS);
    vec3 sc = mix(vec3(9., 3.2, 1.), vec3(10., 6.5, 3.2), smoothstep(0., .08, sEl));
    c += sc * disc * smoothstep(-.001, .002, rd.y);
  }
  // the night: the Milky Way, the stars, Venus, the moon, the sign of Tanit
  float vis = gNightI * smoothstep(0., .07, y);
  if (vis > 0.) {
    float mw = milkyWay(rd);
    c += vec3(.72, .76, .92) * mw * .4 * vis + stars(rd, mw) * vis * (1. + .5 * uHat);
    c += signOfTanit(rd) * smoothstep(0., .1, y);
  }
  float dV = acos(clamp(dot(rd, normalize(VENUS)), -1., 1.));
  c += vec3(1., .95, .85) * 3.5 * exp(-dV * dV / (gPix * gPix * 1.6)) * smoothstep(.3, .8, gDuskI);
  c += moonDisc(rd) * smoothstep(.2, .7, gDuskI);
  // a deck of high clouds, lit from below by the sun gone down: gold, then rose, then grey against the stars
  if (rd.y > .01) {
    float tc = 2200. / rd.y;
    vec2 cp = (ro.xz + rd.xz * tc) / vec2(14000., 4000.) + vec2(uTime * .0006, 0.);
    float mask = textureLod(uCloudTex, vec3(cp * .23, .13), 0.).r;
    float n = textureLod(uCloudTex, vec3(cp, .37), 0.).r * .7 + textureLod(uCloudTex, vec3(cp * vec2(3.1, 1.7), .61), 0.).g * .45;
    float a = smoothstep(.62, .9, n) * smoothstep(.45, .7, mask) * smoothstep(.01, .12, rd.y) * .7;
    if (a > 0.) {
      vec3 lit = mix(vec3(1.2, .62, .32), uPal1 * .95 + vec3(.15, .03, .06), gDuskI) * (.3 + .9 * exp(-aS * 2.5));
      lit = mix(lit, uBase * .9 + vec3(.04, .05, .08), gNightI);
      c = mix(c, lit, a);
    }
  }
  return c;
}

/** What the far distance melts into: the haze over the sea, warmer toward the sun. */
vec3 hazeCol(vec3 rd) {
  float toward = dot(normalize(rd.xz + 1e-5), normalize(uSunD.xz)) * .5 + .5;
  vec3 h = mix(mix(vec3(.42, .36, .46), uPal1 * .55, gDuskI), mix(vec3(1., .5, .24), vec3(.8, .3, .15), gDuskI), toward * toward);
  return mix(h, uBase * 1.3 + uPal1 * .08, gNightI);
}

/** The light falling on the island: the low sun, the sky, the moon. */
vec3 islandShade(vec3 p, vec3 rd, float t) {
  float e = max(2., t * gPix * 1.5);
  vec3 n = normalize(vec3(islandsH(p.xz - vec2(e, 0.)) - islandsH(p.xz + vec2(e, 0.)), 2. * e, islandsH(p.xz - vec2(0., e)) - islandsH(p.xz + vec2(0., e))));
  // limestone, and the scrub on its gentler slopes
  float scrub = smoothstep(.55, .8, n.y) * smoothstep(.35, .65, vn2(p.xz / 25.));
  vec3 alb = mix(vec3(.46, .4, .33), vec3(.13, .15, .1), scrub);
  alb *= .85 + .3 * vn2(vec2(p.y / 6., p.x / 90.));
  float sunUp = smoothstep(-.02, .03, uSunD.y);
  vec3 sunC = vec3(2.4, 1.2, .55) * sunUp;
  // (the sun behind it: its faces toward us lit only by the sky over the coast, a little warmth off the sea)
  vec3 skyA = mix(vec3(.06, .07, .13) + uPal1 * .05 + vec3(.06, .03, .01) * (1. - gDuskI), uBase * .4, gNightI);
  vec3 lit = sunC * max(dot(n, uSunD), 0.) + skyA * (.5 + .5 * n.y) + vec3(.45, .52, .75) * .12 * gNightI * max(dot(n, gMoon), 0.);
  vec3 col = alb * lit;
  return mix(col, hazeCol(rd) * .45, 1. - exp(-t * .00024));
}

// --------------------------------------------------------------------------------------------------- the sailing boat
float sdTri(vec2 p, vec2 a, vec2 b, vec2 c) {
  vec2 e0 = b - a, e1 = c - b, e2 = a - c, v0 = p - a, v1 = p - b, v2 = p - c;
  vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0., 1.);
  vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0., 1.);
  vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0., 1.);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)), vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))), vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}
/** The boat in its own plane (metres from its waterline): hull, mast, mainsail, jib. x: the hull, y: the sails. */
vec2 boatD(vec2 q) {
  float hull = max(max(abs(q.y - .55) - .65, abs(q.x) - 5.4), q.x - 4.6 - (q.y - .1) * .9);
  hull = min(hull, max(abs(q.x + 1.) - 1.6, abs(q.y - 1.45) - .3));
  float mast = max(abs(q.x - .6) - .07, abs(q.y - 7.3) - 6.1);
  float sails = min(sdTri(q, vec2(.75, 2.), vec2(.75, 12.8), vec2(5., 2.1)), sdTri(q, vec2(.45, 12.4), vec2(-4.7, 1.6), vec2(.45, 1.7)));
  return vec2(min(hull, mast), sails);
}
/** The boat seen at q: rgb its colour, a how much it hides (px: a pixel's size there). */
vec4 boatAt(vec2 q, float px) {
  vec2 d = boatD(q);
  float aH = 1. - smoothstep(-px, px, d.x);
  float aS = 1. - smoothstep(-px, px, d.y);
  // the sails glow with the light behind them, then go dark; at night its lights
  vec3 sail = mix(vec3(1.3, .75, .5) * (1. - gDuskI * .7), uBase * .25 + uPal1 * .05, gNightI) * .55;
  vec3 col = uBase * .06 * aH + sail * aS * (1. - aH);
  float a = max(aH, aS * .95);
  vec2 ml = q - vec2(.6, 13.5);
  col += vec3(1., .95, .85) * 4. * exp(-dot(ml, ml) / max(px * px * 2., .02)) * gNightI;
  for (int i = 0; i < 3; i++) {
    vec2 w = q - vec2(-2.1 + float(i) * .75, 1.45);
    col += vec3(1., .7, .35) * 1.5 * exp(-dot(w, w) / max(px * px * 1.5, .01)) * gDuskI;
  }
  return vec4(col, a);
}

// ------------------------------------------------------------------------------------------------------------ the sea
/** The sea's normal at w: long swells and shorter chop, each fading out once it is finer than the footprint fp. */
vec3 seaN(vec2 w, float fp) {
  vec2 g = vec2(0.);
  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    float ang = .7 + 1.2 * sin(fi * 2.399);
    vec2 dir = vec2(cos(ang), sin(ang));
    float lam = 40. * pow(.74, fi) * (.8 + .4 * fract(fi * .618));
    float k = 6.2832 / lam;
    float filt = exp(-pow(fp * k * .35, 2.));
    if (filt < .01) break;
    float ph = dot(dir, w) * k - sqrt(9.81 * k) * uTime * .55 + fi * 1.7;
    // the waves in groups: their height swells and falls along them
    float grp = .55 + .45 * sin(dot(w, vec2(-dir.y, dir.x)) * k * .13 + fi);
    g += dir * (.04 * cos(ph)) * filt * grp;
  }
  return normalize(vec3(-g.x, 1., -g.y));
}

vec3 seaShade(vec3 ro, vec3 rd, float t) {
  vec3 p = ro + rd * t;
  float fp = t * gPix * (1. + .6 / max(-rd.y, .02));
  vec3 n = seaN(p.xz, fp);
  float cv = max(dot(n, -rd), 0.);
  float F = .02 + .98 * pow(1. - cv, 5.);
  vec3 r = reflect(rd, n);
  r.y = max(r.y, .003);
  r = normalize(r);
  vec3 refl = islandSky(p, r);
  float tr;
  if (marchIslands(p + vec3(0., .5, 0.), r, 4000., 56, tr)) {
    vec3 q = p + r * tr;
    refl = islandShade(q, r, tr + t * .3);
  }
  // the boat, mirrored
  if (r.z < -1e-3) {
    float tb = (uBoat.y - p.z) / r.z;
    vec3 q = p + r * tb;
    if (tb > 0. && q.y < 15.) {
      vec4 b = boatAt(vec2(q.x - uBoat.x, q.y), (t + tb) * gPix);
      refl = refl * (1. - b.a) + b.rgb;
    }
  }
  vec3 water = mix(vec3(.02, .07, .12) + uBase * .2, uBase * .15, gNightI) * (.4 + .6 * (1. - gNightI));
  vec3 col = mix(water, refl, F);
  // the glitter of the sun (then the moon) on the waves: a path of light, sparkling
  vec3 L = mix(uSunD, gMoon, gNightI);
  float up = mix(smoothstep(-.03, .02, uSunD.y), .35, gNightI);
  vec3 h = normalize(L - rd);
  float nh = max(dot(n, h), 1e-3);
  float al = .05 + min(fp * .0015, .08);
  float D = exp((nh * nh - 1.) / (al * al * nh * nh)) / (PI * al * al * nh * nh * nh * nh);
  vec3 lc = mix(vec3(6., 3.2, 1.4), vec3(1.6, 1.7, 2.), gNightI) * up;
  // the kick's ripple, running over the water from the island to our feet
  float zf = mix(-2000., ro.z, uRipple.x);
  float rip = exp(-pow((p.z - zf) / (60. + .04 * t), 2.)) * uRipple.y;
  col += lc * D * F * .1 * uGlint * (1. + 1.5 * rip);
  // sparkles: single facets catching the light, twinkling
  float cell = max(1.6, fp * 2.);
  vec2 id = floor(p.xz / cell);
  float hs = hash12(id + floor(uTime * 7. + hash12(id) * 3.) * 13.1);
  vec2 cc = (id + .5) * cell;
  float sp = pow(hs, 30.) * exp(-dot(p.xz - cc, p.xz - cc) / (cell * cell * .08));
  col += lc * sp * smoothstep(.2, 2., D) * 3. * uGlint * (1. + 2. * rip);
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  gDuskI = 1. - smoothstep(-.12, .02, uSunD.y);
  gNightI = smoothstep(.55, .9, uPhase);
  gNight = gNightI;
  gMoon = normalize(vec3(.3, .14, -1.));
  gDusk = normalize(vec3(uSunD.x, 0., uSunD.z));
  gStorm = 0.;
  vec3 ro = uCam;
  float focal = uView.z;
  gPix = 1. / (uRes.y * focal);
  float yaw = uView.x, pitch = uView.y;
  vec3 fwd = vec3(sin(yaw) * cos(pitch), sin(pitch), -cos(yaw) * cos(pitch));
  vec3 rd = lookAt(ro, ro + fwd) * normalize(vec3(uv, focal));

  float tSea = rd.y < -1e-5 ? -ro.y / rd.y : 1e9;
  float tI;
  vec3 col;
  float tHit = tSea;
  if (marchIslands(ro, rd, tSea, 120, tI)) {
    col = islandShade(ro + rd * tI, rd, tI);
    tHit = tI;
  } else if (tSea < 1e8) {
    col = seaShade(ro, rd, tSea);
    col = mix(col, hazeCol(rd), 1. - exp(-tSea * .00018));
  } else {
    col = islandSky(ro, rd);
  }
  // the boat
  if (rd.z < -1e-3) {
    float tb = (uBoat.y - ro.z) / rd.z;
    vec3 q = ro + rd * tb;
    if (tb > 0. && tb < tHit && q.y > 0. && q.y < 15.) {
      vec4 b = boatAt(vec2(q.x - uBoat.x, q.y), tb * gPix);
      vec3 bc = mix(b.rgb, hazeCol(rd) * b.a, 1. - exp(-tb * .00025));
      col = col * (1. - b.a) + bc;
    }
  }
  gl_FragColor = vec4(hdrOut(col), 1.);
}
`,
});

function smoothstep01(x: number) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

function current(s: State): Shot {
  const e = smoothstep01(s.k);
  const a = s.from, b = s.to;
  return { x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), z: lerp(a.z, b.z, e), yaw: lerp(a.yaw, b.yaw, e), pitch: lerp(a.pitch, b.pitch, e), focal: lerp(a.focal, b.focal, e) };
}

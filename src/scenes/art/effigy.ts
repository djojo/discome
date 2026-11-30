import * as THREE from "three";
import { defineShaderScene } from "../shader/defineShaderScene";
import { paletteParam } from "../palettes";
import { num } from "../utils";
import { ART_LIB } from "./lib.glsl";
import { CAMERA_GLSL, type Framing } from "./camera";
import { wantCloudNoise } from "./cloudnoise";
import { PLAYA_GLSL } from "./playa.glsl";
import { FIRE_GLSL } from "./fire.glsl";
import { Embers, emberUniforms } from "./tanit";

/** Fireworks in the sky at once. */
const NS = 4;

/**
 * Framings round the giant (metres; the pyramid from the ground to 10 m, the giant on it up to ~28 m, facing +z), all
 * from the playa or a little above it.
 */
const FRAMINGS: Framing[] = [
  { az: 0, el: -0.2, dist: 60, target: [0, 15, 0], focal: 1.6, weight: 3 },
  { az: 0.5, el: -0.05, dist: 110, target: [0, 14, 0], focal: 1.7, weight: 2 },
  { az: 0.35, el: -0.05, dist: 26, target: [0, 24, 0], focal: 1.6, weight: 2 },
  { az: -0.4, el: -0.45, dist: 32, target: [0, 18, 0], focal: 1.3, weight: 2 },
  { az: -1.1, el: -0.18, dist: 55, target: [0, 16, 0], focal: 1.55, weight: 2 },
  // the build: wide, the fireworks over him
  { az: 0.2, el: -0.1, dist: 90, target: [0, 24, 0], focal: 1.35, weight: 2, tag: "build" },
  // the burn
  { az: 0.1, el: -0.16, dist: 75, target: [0, 17, 0], focal: 1.45, weight: 3, tag: "burn" },
  { az: -0.6, el: -0.22, dist: 62, target: [0, 15, 0], focal: 1.45, weight: 2, tag: "burn" },
];

type Shell = { x: number; y: number; z: number; age: number; r: number; g: number; b: number; seed: number };
type State = {
  seed: number;
  arms: number;
  burnT: number;
  fall: number;
  shells: Shell[];
  next: number;
  embers: Embers;
};
const states = new WeakMap<object, State>();
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** The fireworks' colours (linear light). */
const SHELL_C: [number, number, number][] = [
  [1, 0.75, 0.35],
  [1, 0.35, 0.6],
  [0.4, 0.8, 1],
  [0.7, 1, 0.45],
  [1, 0.95, 0.85],
];

/**
 * Le Géant de bois: a giant of our own design, a lattice of wooden slats round a hollow body, standing on a stepped
 * pyramid that is a lantern; lights glow inside both and pour out through the lattice, the head a lantern of its own;
 * round him on the playa, a ring of art cars' lights. Through the build he slowly raises his arms and fireworks burst
 * over him. On the drop he catches fire: the flames climb him from the foot of the pyramid, the slats glow and char,
 * a tornado of fire turns round him, and he falls, still burning, under a column of smoke lit from below.
 */
export const effigy = defineShaderScene({
  id: "tanit-effigy",
  name: "Le Géant de bois",
  energy: "intense",
  hdr: true,
  renderScale: 0.7,
  camera: { framings: FRAMINGS, glideBars: 3 },
  description:
    "Un géant en treillis de bois, de notre dessin, sur une pyramide-lanterne, illuminé de l'intérieur, un anneau d'art cars autour. À la montée il lève les bras sous les feux d'artifice ; au drop il s'embrase : les flammes le gravissent, une tornade de feu tourne autour de lui, il s'effondre.",
  params: [
    paletteParam("tanitNuit"),
    { type: "range", key: "night", label: "Nuit", min: 0, max: 1, step: 0.05, default: 0.9 },
    {
      type: "select",
      key: "start",
      label: "Au départ",
      options: [
        { value: "standing", label: "Debout" },
        { value: "burning", label: "En feu" },
      ],
      default: "standing",
    },
  ],
  uniforms: () => ({
    ...wantCloudNoise(),
    ...emberUniforms(),
    uNight: { value: 0.9 },
    uArms: { value: 0 },
    uBurnY: { value: -5 },
    uBurnT: { value: -1 },
    uFire: { value: 0 },
    uTornado: { value: 0 },
    uFall: { value: 0 },
    uLantern: { value: 1 },
    uFlash: { value: 0 },
    uShell: { value: Array.from({ length: NS }, () => new THREE.Vector4(0, 0, 0, -9)) },
    uShellC: { value: Array.from({ length: NS }, () => new THREE.Vector4()) },
  }),
  update(u, f, p, dt, ctx) {
    const bar = f.bpm > 0 ? 240 / f.bpm : 2;
    let s = states.get(u);
    // back on screen (a new seed): a new giant, standing, or already burning when the plan comes in on a drop
    if (!s || s.seed !== u.uSeed.value) {
      states.set(u, (s = { seed: u.uSeed.value as number, arms: 0, burnT: -1, fall: 0, shells: [], next: 0, embers: new Embers() }));
      if (p.start === "burning" || f.section === "drop") s.burnT = bar * 0.5;
    }
    u.uNight.value = num(p.night, 0.9);
    const cam = ctx.camera;

    // ---- the build: he raises his arms, slowly; fireworks burst over him, more and more often
    const build = f.section === "build" ? f.buildProgress : 0;
    const armsGoal = s.burnT >= 0 ? s.arms : build > 0 ? Math.min(1, build * 1.15) : f.section === "drop" ? 1 : s.arms > 0.99 ? 1 : 0;
    s.arms += (armsGoal - s.arms) * (1 - Math.exp(-dt * 0.6));
    u.uArms.value = s.arms;
    if (build > 0 && s.burnT < 0) {
      // (asked once, as the build begins: the camera may then cut between its framings)
      if (build < 0.03) cam?.request("build");
      s.next -= dt;
      if ((f.beat && Math.random() < 0.25 + 0.6 * build) || s.next <= 0) {
        s.next = rnd(1.5, 3);
        const a = Math.random() * Math.PI * 2, r = rnd(40, 90);
        const c = SHELL_C[Math.floor(Math.random() * SHELL_C.length)];
        if (s.shells.length >= NS) s.shells.shift();
        s.shells.push({ x: Math.cos(a) * r, y: rnd(60, 100), z: Math.sin(a) * r - 20, age: -0.9, r: c[0], g: c[1], b: c[2], seed: Math.random() * 6 });
      }
    }
    s.shells.forEach((sh) => (sh.age += dt));
    s.shells = s.shells.filter((sh) => sh.age < 3.4);
    (u.uShell.value as THREE.Vector4[]).forEach((v, i) => {
      const sh = s!.shells[i];
      if (sh) v.set(sh.x, sh.y, sh.z, sh.age);
      else v.set(0, 0, 0, -9);
    });
    (u.uShellC.value as THREE.Vector4[]).forEach((v, i) => {
      const sh = s!.shells[i];
      if (sh) v.set(sh.r * 2.5, sh.g * 2.5, sh.b * 2.5, sh.seed);
    });

    // ---- the burn: lit on the drop; the flames climb him over four bars, a tornado of fire from the third bar to
    // the eighth, he falls in the seventh; the fire dies down after sixteen
    if (f.drop && s.burnT < 0) s.burnT = 0;
    let flash = 0;
    if (s.burnT >= 0) {
      s.burnT += dt;
      const t = s.burnT;
      if (t - dt < 0.6 && t >= 0.6 - 1e-6) cam?.request("burn");
      u.uBurnY.value = 31 * Math.min(1, Math.pow(t / (bar * 4), 0.8)) - 1;
      u.uFire.value = Math.min(1, t / 0.8) * (t < bar * 16 ? 1 : Math.max(0.25, 1 - (t - bar * 16) / (bar * 12)));
      const tw = (x: number) => Math.min(1, Math.max(0, x));
      u.uTornado.value = tw((t - bar * 2.5) / bar) * tw((bar * 9 - t) / (bar * 2));
      if (t > bar * 6.5) s.fall = Math.min(1, s.fall + dt / 2.6);
      u.uFall.value = s.fall * s.fall;
      flash = t < 1.5 ? (f.safeFlash ? Math.min(1, t / 0.6) * 0.4 : 1) * Math.exp(-t * 2.5) : 0;
      // embers flung up from the burning parts
      const n = Math.random() < dt * 30 ? 2 : 0;
      if (n) s.embers.spawn(rnd(-6, 6), rnd(2, Math.max(3, u.uBurnY.value as number)), rnd(-6, 6), n, 2, 6);
    } else {
      u.uBurnY.value = -5;
      u.uFire.value = 0;
      u.uTornado.value = 0;
      u.uFall.value = 0;
    }
    u.uBurnT.value = s.burnT;
    u.uFlash.value = flash;
    s.embers.step(u, dt, 2.5, -1);
    // the lanterns inside him: a slow breath, a pulse on the kick
    u.uLantern.value = (0.85 + 0.15 * Math.sin(ctx.time * 0.7)) * (1 + 0.4 * f.beatPulse + 0.6 * build);
    if (cam) cam.allow = (fr) => (fr.tag === "burn" ? s!.burnT >= 0 : fr.tag === "build" ? build > 0 && s!.burnT < 0 : true);
  },
  fragment: /* glsl */ `
uniform float uNight;
uniform float uArms;
uniform float uBurnY;
uniform float uBurnT;
uniform float uFire;
uniform float uTornado;
uniform float uFall;
uniform float uLantern;
uniform float uFlash;
uniform vec4 uShell[${NS}];
uniform vec4 uShellC[${NS}];
${ART_LIB}
${CAMERA_GLSL}
${PLAYA_GLSL}
${FIRE_GLSL}
float sdCone2(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.);
  return length(pa - ba * h) - mix(ra, rb, h);
}

const float PYR_H = 10.;
const vec3 LANTERN = vec3(1., .66, .32);
// set per frame
float gW;        // the slats' half width (they thin as they burn)

/** From the world into the giant's frame (his feet on the pyramid's top): as he falls, he turns back about his feet. */
vec3 figSpace(vec3 p) {
  vec3 q = p - vec3(0., PYR_H - 3. * uFall, 0.);
  q.yz = rot(1.32 * uFall) * q.yz;
  return q;
}

/** The giant's body, solid (his lattice is cut from its skin): legs, a torso flaring to the shoulders, a round head. */
float figProxy(vec3 q) {
  vec3 l = vec3(abs(q.x), q.y, q.z);
  float d = sdCone2(l, vec3(1.5, 0., 0.), vec3(.95, 7.2, 0.), .75, 1.05);
  vec3 t = vec3(q.x, q.y, q.z * 1.45);
  d = smin(d, sdCone2(t, vec3(0., 6.6, 0.), vec3(0., 12.4, 0.), 1.5, 2.6) / 1.45, .8);
  d = min(d, sdCapsule(q, vec3(0., 12.3, 0.), vec3(0., 13.9, 0.), .7));
  d = min(d, length(q - vec3(0., 15.7, 0.)) - 2.1);
  // the arms: down along him, or raised high in a V
  vec3 sh = vec3(2.35, 12.1, 0.);
  vec3 dir = normalize(mix(normalize(vec3(.9, -6.2, .45)), normalize(vec3(2.6, 6.4, 0.)), uArms));
  return min(d, sdCone2(l, sh, sh + dir * 7., .72, .46));
}

/** The pyramid: four stepped tiers. */
float pyrProxy(vec3 p) {
  float d = 1e3;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float hw = 12. - 3. * fi;
    d = min(d, sdBox(p - vec3(0., 1.25 + 2.5 * fi, 0.), vec3(hw, 1.25, hw)));
  }
  return d;
}

float slab(float v, float s, float w) { return abs(fract(v / s) - .5) * s - w; }
/** A lattice cut from the skin of a body (proxy distance pd): two families of diagonal slats and level hoops. */
float lattice(vec3 q, float pd, float sp) {
  float shell = abs(pd + .12) - .14;
  float diag = min(slab(q.y + q.x + q.z, sp, gW), slab(q.y - q.x - q.z, sp, gW)) * .577;
  float hoop = slab(q.y, sp * 1.2, gW * .8);
  return max(shell, min(diag, hoop));
}

float gDP, gDF;
vec3 gQ;
float effD(vec3 p) {
  gDP = pyrProxy(p);
  gQ = figSpace(p);
  gDF = figProxy(gQ);
  float dp = gDP > .6 ? gDP - .3 : lattice(p, gDP, 1.7);
  float df = gDF > .6 ? gDF - .3 : lattice(gQ, gDF, 1.6);
  return min(dp, df);
}

/** How burnt a point of the structure is (world height y): 0 not yet, toward 1 long burning. */
float charAt(float y) { return clamp((uBurnY - y) / 9., 0., 1.); }

/** The light from inside: the lanterns in the pyramid and the body, the bright one in his head; fire once burning. */
vec3 innerLight(vec3 p, vec3 q) {
  float burn = charAt(p.y) > 0. ? 1. : 0.;
  vec3 c = LANTERN * uLantern * (gDP < 0. ? .9 : .85);
  c += LANTERN * uLantern * 2.2 / (1. + dot(q - vec3(0., 15.7, 0.), q - vec3(0., 15.7, 0.)) * .25);
  return mix(c, vec3(1., .45, .12) * 2.5 * uFire, burn);
}

/** The fire: flames licking up off every burning surface, the tornado turning round him, and the smoke above. */
vec4 fireO(vec3 ro, vec3 rd, float tmax) {
  if (uFire <= .01) return vec4(0., 0., 0., 1.);
  float R = 18.;
  float A = dot(rd.xz, rd.xz), B = dot(ro.xz, rd.xz), C = dot(ro.xz, ro.xz) - R * R;
  float disc = B * B - A * C;
  if (disc < 0. || A < 1e-6) return vec4(0., 0., 0., 1.);
  disc = sqrt(disc);
  float t0 = max((-B - disc) / A, .2), t1 = min((-B + disc) / A, tmax);
  if (abs(rd.y) > 1e-4) {
    float s0 = -ro.y / rd.y, s1 = (60. - ro.y) / rd.y;
    t0 = max(t0, min(s0, s1));
    t1 = min(t1, max(s0, s1));
  }
  if (t0 >= t1) return vec4(0., 0., 0., 1.);
  const int S = 30;
  float ds = (t1 - t0) / float(S);
  float t = t0 + ds * hash12(gl_FragCoord.xy + 3.1);
  vec3 L = vec3(0.);
  float T = 1.;
  for (int i = 0; i < S; i++) {
    vec3 p = ro + rd * t;
    float rr = length(p.xz);
    // the tornado turns the fire round him, faster low down
    vec3 pw = p;
    pw.xz = rot(uTornado * (uTime * 1.6 - p.y * .07)) * pw.xz;
    float n = textureLod(uCloudTex, pw * vec3(.05, .025, .05) - vec3(0., uTime * .3, 0.), 0.).r;
    float n2 = textureLod(uCloudTex, pw * vec3(.15, .07, .15) - vec3(0., uTime * .8, 0.), 0.).b;
    vec3 lo = p - vec3(0., 3.5, 0.);
    float near = min(pyrProxy(p), figProxy(figSpace(p)));
    float below = min(pyrProxy(lo), figProxy(figSpace(lo)));
    float burning = 1. - smoothstep(uBurnY - 1., uBurnY + 4., p.y - 2.);
    // tongues of flame: thin where they leave a surface, torn by two octaves of turbulence rushing up
    float lick = (exp(-max(near, 0.) * 1.1) + .5 * exp(-max(below, 0.) * .7)) * burning;
    float tor = uTornado * exp(-pow((rr - 2.5 - .1 * p.y) / (1.4 + .05 * p.y), 2.)) * (1. - smoothstep(25., 50., p.y));
    float turb = smoothstep(.42, .8, n * .55 + n2 * .55);
    float dens = (lick + tor * .7) * turb * turb * uFire;
    if (dens > .01) {
      float heat = clamp(dens * (1.3 - p.y / 40.) * (.45 + .8 * n2), 0., 1.);
      L += T * fireRamp(heat) * dens * ds * .16;
      T *= exp(-dens * ds * .04);
    }
    // the smoke over it, lit from below by the fire
    float smoke = uFire * smoothstep(20., 40., p.y) * (1. - smoothstep(42., 58., p.y)) * exp(-rr * rr / (30. + p.y * 2.)) *
      (1. - smoothstep(11., 17., rr)) * smoothstep(.35, .7, n);
    if (smoke > .002) {
      L += T * smoke * ds * vec3(.35, .14, .05) * .3 * exp(-(p.y - 20.) * .04);
      T *= exp(-smoke * ds * .08);
    }
    t += ds;
  }
  return vec4(L, T);
}

/** Distance from the ray to the segment ab (and where along the ray). */
float raySeg(vec3 ro, vec3 rd, vec3 a, vec3 b, out float tc) {
  vec3 ba = b - a, oa = ro - a;
  float bb = dot(ba, ba), rb = dot(rd, ba), ro2 = dot(rd, oa), bo = dot(ba, oa);
  float den = bb - rb * rb;
  float s = den > 1e-6 ? clamp((bo - rb * ro2) / den, 0., 1.) : 0.;
  tc = max(dot(a + ba * s - ro, rd), 0.);
  vec3 c = ro + rd * tc - (a + ba * s);
  return length(c);
}

/** The fireworks: the rocket rising, then a sphere of sparks with short trails, falling and fading. */
vec3 fireworks(vec3 ro, vec3 rd) {
  vec3 col = vec3(0.);
  for (int k = 0; k < ${NS}; k++) {
    float age = uShell[k].w;
    if (age < -1. || age > 3.4) continue;
    vec3 C = uShell[k].xyz;
    vec3 sc = uShellC[k].rgb;
    if (age < 0.) {
      // the rocket
      float h = 55. * (-age) / .9;
      float tc;
      float d = raySeg(ro, rd, C - vec3(0., h + 6., 0.), C - vec3(0., h, 0.), tc);
      float w = max(.25, tc * gPix);
      col += vec3(1., .8, .5) * exp(-d * d / (w * w)) * (.25 / w) * 2.;
      continue;
    }
    float R = 24. * (1. - exp(-age * 2.2));
    vec3 oc = ro - C;
    float b = dot(oc, rd), hh = b * b - dot(oc, oc) + (R + 10.) * (R + 10.);
    if (hh < 0.) continue;
    float fade = exp(-age * 1.1) * (1. - smoothstep(2.4, 3.4, age));
    float drop = 1.8 * age * age;
    for (int i = 0; i < 44; i++) {
      float fi = float(i) + .5;
      float z = 1. - 2. * fi / 44.;
      float r = sqrt(1. - z * z);
      float a = fi * 2.39996 + uShellC[k].w;
      vec3 dir = vec3(cos(a) * r, z, sin(a) * r);
      vec3 sp = C + dir * R - vec3(0., drop, 0.);
      vec3 tl = C + dir * R * .8 - vec3(0., drop * .7, 0.);
      float tc;
      float d = raySeg(ro, rd, tl, sp, tc);
      float w = max(.2, tc * gPix);
      col += sc * fade * exp(-d * d / (w * w)) * (.2 / w) * (.6 + .4 * hash12(vec2(fi, uShellC[k].w)));
    }
  }
  return col;
}

/** The art cars parked round the burn: a ring of coloured lights a metre or three over the playa. */
vec3 ringLights(vec3 ro, vec3 rd, float tmax) {
  const float R = 85.;
  float A = dot(rd.xz, rd.xz), B = dot(ro.xz, rd.xz), C = dot(ro.xz, ro.xz) - R * R;
  float disc = B * B - A * C;
  if (disc < 0. || A < 1e-6) return vec3(0.);
  disc = sqrt(disc);
  vec3 col = vec3(0.);
  for (int k = 0; k < 2; k++) {
    float t = (-B + (k == 0 ? -disc : disc)) / A;
    if (t < 1. || t > tmax) continue;
    vec3 p = ro + rd * t;
    if (p.y > 6. || p.y < 0.) continue;
    float ang = atan(p.z, p.x);
    const float NL = 320.;
    float cell = floor(ang / 6.2831853 * NL);
    float h = hash12(vec2(cell, 3.7));
    if (h < .2) continue;
    float ac = (cell + .2 + .6 * hash12(vec2(cell, 9.1))) / NL * 6.2831853;
    vec3 lp = vec3(cos(ac) * R, .6 + 3.4 * hash12(vec2(cell, 5.3)), sin(ac) * R);
    vec3 v = lp - ro;
    float tc = dot(v, rd);
    float d2 = max(dot(v, v) - tc * tc, 0.);
    float w = max(.2, tc * gPix);
    float hue = hash12(vec2(cell, 1.9));
    vec3 lc = hue < .3 ? vec3(1., .3, .7) : hue < .55 ? vec3(.3, .85, 1.) : hue < .8 ? vec3(1., .7, .35) : vec3(.6, 1., .4);
    col += lc * exp(-d2 / (w * w)) * (.2 / w) * (.2 / w) * 4. * (.6 + .6 * uBeat * step(.7, h));
  }
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  gMoon = normalize(vec3(-.6, .3, -1.));
  gDusk = normalize(vec3(-.7, 0., -.7));
  gCity = normalize(vec3(.3, 0., -1.));
  gNight = uNight;
  gStorm = 0.;
  gSnake = 0.;
  gLaser = .5;
  gBeat = uBeat;
  gPix = 1. / (uRes.y * uFocal);
  vec3 ro = uCamPos;
  ro.y = max(ro.y, 1.2);
  vec3 rd = lookAt(ro, uCamTarget) * normalize(vec3(uv, uFocal));
  gW = .11;

  // ---- the ground or the sky
  float tG = rd.y < -1e-5 ? -ro.y / rd.y : 1e5;
  float tHit = tG < 3000. ? tG : 1e4;

  // ---- the giant and his pyramid: marched inside their box, the light inside them gathered on the way
  vec3 glow = vec3(0.);
  float Tg = 1.;
  bool hit = false;
  vec3 bmin = vec3(-13., 0., -22.), bmax = vec3(13., 31., 13.);
  vec3 m = 1. / rd;
  vec3 ta = (bmin - ro) * m, tb = (bmax - ro) * m;
  vec3 tmn = min(ta, tb), tmx = max(ta, tb);
  float te = max(max(tmn.x, tmn.y), max(tmn.z, 0.)), tx = min(min(tmx.x, tmx.y), tmx.z);
  float t = te;
  if (te < tx && te < tHit) {
    tx = min(tx, tHit);
    for (int i = 0; i < 160; i++) {
      vec3 p = ro + rd * t;
      gW = .11 * (1. - .5 * charAt(p.y));
      float d = effD(p);
      if (d < .002 * t) { hit = true; break; }
      float st = clamp(d, .03, 1.1);
      // inside a body: the lanterns' light hanging in the air between the slats
      if (gDP < 0. || gDF < 0.) glow += Tg * innerLight(p, gQ) * st * .09;
      t += st;
      if (t > tx) break;
    }
  }
  vec3 col;
  if (hit) {
    tHit = t;
    vec3 p = ro + rd * t;
    const vec2 e = vec2(1., -1.) * .004;
    vec3 n = normalize(e.xyy * effD(p + e.xyy) + e.yyx * effD(p + e.yyx) + e.yxy * effD(p + e.yxy) + e.xxx * effD(p + e.xxx));
    effD(p);
    // which side of the slat: facing into the body (lit by the lanterns) or out (the night)
    float into = gDF < gDP ? -dot(n, normalize(vec3(gQ.x, 0., gQ.z) + 1e-3)) : -dot(n, normalize(vec3(p.x, 0., p.z) + 1e-3));
    vec3 wood = vec3(.42, .28, .16);
    vec3 inner = innerLight(p, gQ);
    vec3 lit = inner * 1.6 * smoothstep(-.2, .6, into);
    lit += vec3(.62, .7, .95) * .5 * gNight * max(dot(n, gMoon), 0.) + skyLight() * .4;
    lit += vec3(1., .5, .15) * 1.6 * uFire * max(dot(n, normalize(vec3(0., 14., 0.) - p)) * .5 + .5, 0.);
    col = wood * lit;
    // burning: the slats glow along their grain and char black
    float ch = charAt(p.y);
    if (ch > 0.) {
      float n1 = textureLod(uCloudTex, p * .21 + vec3(0., -uTime * .2, 0.), 0.).g;
      float heat = ch * (.4 + .8 * n1) * (1. - .5 * smoothstep(.6, 1., ch)) * uFire;
      col = mix(col, vec3(.02, .015, .01), smoothstep(0., .5, ch));
      col += fireRamp(clamp(heat, 0., 1.)) * .9;
    }
  } else if (tG < 3000.) {
    vec3 p = ro + rd * tG;
    vec3 alb = playaAlbedo(p, rd, tG);
    vec3 n = gGroundN;
    vec3 lit = skyLight() * (.55 + .45 * n.y);
    lit += vec3(.62, .7, .95) * 1.1 * gNight * max(dot(n, gMoon), 0.);
    // the lanterns and the fire on the playa round him
    vec3 g = vec3(0., 8., 0.) - p;
    float d2 = dot(g, g);
    lit += LANTERN * uLantern * 60. / (d2 + 80.) * max(dot(n, normalize(g)), 0.);
    lit += vec3(1., .45, .14) * uFire * 2600. / (d2 + 400.) * max(dot(n, normalize(g + vec3(0., 10., 0.))), 0.);
    col = alb * lit;
    col = mix(col, playaHaze(rd), 1. - exp(-tG * .0025));
  } else {
    col = playaSky(rd) + fireworks(ro, rd);
  }
  col = col * Tg + glow;
  col += ringLights(ro, rd, tHit);
  vec4 fi = fireO(ro, rd, tHit);
  col = col * fi.a + fi.rgb;
  col += embersO(ro, rd, tHit);
  // the ignition's flash
  col += vec3(1., .7, .4) * uFlash * 1.2;
  gl_FragColor = vec4(hdrOut(col), 1.);
}
`,
});

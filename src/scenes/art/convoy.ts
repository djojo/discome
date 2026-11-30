import * as THREE from "three";
import { defineShaderScene } from "../shader/defineShaderScene";
import { paletteParam } from "../palettes";
import { num } from "../utils";
import { ART_LIB } from "./lib.glsl";
import { FLIGHT_GLSL, flightParams } from "./flight";
import { wantCloudNoise } from "./cloudnoise";
import { PLAYA_GLSL } from "./playa.glsl";
import { FIRE_GLSL } from "./fire.glsl";

/** The vehicles of the convoy: their kind (0 the armoured truck, 1 a buggy, 2 the low car), their place. */
const KINDS = [0, 1, 2, 1, 2];
const NV = KINDS.length;

/** The camera's places for each plan, relative to the convoy (x across, y up, z along it: + ahead). */
const SHOTS = {
  // (the chase stays behind the whole column or out beside its lanes, which wander ±3 m: never among the vehicles)
  convoi: [
    { cam: [10.5, 0.8, 2], look: [0, 1.2, -2], lens: 1.5 },
    { cam: [-9, 0.5, 18], look: [0, 1.4, 0], lens: 1.6 },
    { cam: [6, 5.5, -18], look: [0, 0.8, 6], lens: 1.5 },
    { cam: [-10.5, 1.2, -4], look: [0, 1.5, 4], lens: 1.5 },
  ],
  poursuite: [
    { cam: [1.2, 0.7, -18.5], look: [0.5, 1.3, 0], lens: 2.3 },
    { cam: [-7.5, 0.9, -18], look: [0, 1.4, 4], lens: 2.1 },
    { cam: [10.5, 0.5, -8], look: [0, 1.2, 8], lens: 1.9 },
  ],
};

type State = { seed: number; phrase: number; shot: number; cam: number[]; look: number[]; gcam: number[]; glook: number[]; lens: number; glens: number; flames: number[]; zoff: number[] };
const states = new WeakMap<object, State>();

/**
 * Le Convoi: vehicles of the wasteland, of our own making, racing through a night dust storm on the playa: an armoured
 * truck with a spiked ram and smoking stacks, buggies under their roll cages, a low car with its supercharger through
 * the hood and its pipes along its sides. Rust, plates, spikes; their headlights cut beams in the dust, their wheels
 * throw it up behind them, their exhausts spit flames on the kick, the stacks blow fire on the drop. The camera rides
 * at the level of the wheels, beside the column or chasing one of them.
 */
export const convoy = defineShaderScene({
  id: "tanit-convoy",
  name: "Le Convoi",
  energy: "intense",
  hdr: true,
  renderScale: 0.7,
  flight: { cruise: 14, pump: 0.15, roll: false },
  description:
    "Des véhicules mutants de notre dessin foncent dans une tempête de poussière de nuit : un porteur blindé à pointes et cheminées, des buggys à arceaux, une voiture basse à compresseur. Phares dans la poussière, rouille, flammes d'échappement sur le kick, caméra au ras des roues.",
  params: [
    paletteParam("tanitNuit"),
    {
      type: "select",
      key: "shot",
      label: "Plan",
      options: [
        { value: "convoi", label: "Le convoi" },
        { value: "poursuite", label: "La poursuite" },
      ],
      default: "convoi",
    },
    { type: "range", key: "dust", label: "Poussière", min: 0, max: 1, step: 0.05, default: 0.5 },
    ...flightParams(),
  ],
  uniforms: () => ({
    ...wantCloudNoise(),
    uVeh: { value: Array.from({ length: NV }, () => new THREE.Vector4()) },
    uFlame: { value: Array.from({ length: NV }, () => 0) },
    uStack: { value: new THREE.Vector2(99, 0) },
    uCam: { value: new THREE.Vector3() },
    uLook: { value: new THREE.Vector3() },
    uDust: { value: 0.5 },
    uLens: { value: 1.5 },
    uSpin: { value: 0 },
  }),
  update(u, f, p, dt, ctx) {
    const shots = p.shot === "poursuite" ? SHOTS.poursuite : SHOTS.convoi;
    let s = states.get(u);
    if (!s || s.seed !== u.uSeed.value) {
      const sh = shots[Math.floor(Math.random() * shots.length)];
      states.set(u, (s = { seed: u.uSeed.value as number, phrase: -1, shot: 0, cam: [...sh.cam], look: [...sh.look], gcam: [...sh.cam], glook: [...sh.look], lens: sh.lens, glens: sh.lens, flames: KINDS.map(() => 0), zoff: KINDS.map(() => 0) }));
    }
    const phrase = f.bpm > 0 ? Math.floor(f.bar / 8) : Math.floor(ctx.time / 16);
    if (phrase !== s.phrase || f.camCut) {
      s.phrase = phrase;
      const sh = shots[Math.floor(Math.random() * shots.length)];
      s.gcam = [...sh.cam];
      s.glook = [...sh.look];
      s.glens = sh.lens;
      if (f.camCut) {
        s.cam = [...sh.cam];
        s.look = [...sh.look];
        s.lens = sh.lens;
      }
    }
    const e = 1 - Math.exp(-dt * 0.5);
    for (let k = 0; k < 3; k++) {
      s.cam[k] += (s.gcam[k] - s.cam[k]) * e;
      s.look[k] += (s.glook[k] - s.look[k]) * e;
    }
    s.lens += (s.glens - s.lens) * e;
    u.uLens.value = s.lens;
    (u.uCam.value as THREE.Vector3).fromArray(s.cam);
    (u.uLook.value as THREE.Vector3).fromArray(s.look);
    u.uDust.value = num(p.dust, 0.5) * (f.section === "drop" ? 1.25 : 1);
    // the vehicles: in a loose column, overtaking one another slowly; bouncing over the crust
    const t = ctx.time;
    const veh = u.uVeh.value as THREE.Vector4[];
    const lanes = [0, -4.6, 4.2, -3.4, 4.8];
    const ahead = [0, -8, 6, 12, -13];
    KINDS.forEach((k, i) => {
      const z = ahead[i] + 3 * Math.sin(t * 0.07 + i * 2.1);
      const x = lanes[i] + 0.6 * Math.sin(t * 0.21 + i);
      veh[i].set(x, z, k, i * 1.7);
    });
    u.uSpin.value = (u.uSpin.value as number) + dt * 14 * (ctx.flight?.speed ?? 1);
    // the exhausts: a burst of flame on the kick, one vehicle after another
    const fl = u.uFlame.value as number[];
    if (f.beat) s.flames[Math.floor(Math.random() * NV)] = 1;
    s.flames = s.flames.map((v) => v * Math.exp(-dt * 5));
    s.flames.forEach((v, i) => (fl[i] = v));
    // the truck's stacks blow fire on the drop
    const st = u.uStack.value as THREE.Vector2;
    if (f.drop) st.set(0, 1);
    st.x += dt;
  },
  fragment: /* glsl */ `
uniform vec4 uVeh[${NV}];
uniform float uFlame[${NV}];
uniform vec2 uStack;
uniform vec3 uCam;
uniform vec3 uLook;
uniform float uDust;
uniform float uSpin;
uniform float uLens;
${ART_LIB}
${FLIGHT_GLSL}
${PLAYA_GLSL}
${FIRE_GLSL}
float sdCone2(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.);
  return length(pa - ba * h) - mix(ra, rb, h);
}

float gZ0;     // the convoy's place along the way (world z of its middle)
float gMat;    // 0 rusted plates, 1 tyres, 2 chrome and pipes, 4 glass
float gVeh;    // which vehicle
float gBob;

/** A wheel at c (axle along x), its tread turning. */
float wheel(vec3 q, vec3 c, float r, float w) {
  vec3 v = q - c;
  float a = atan(v.y, v.z) + uSpin / r * .1;
  float tread = .025 * step(.5, fract(a * 9.55));
  return max(length(v.yz) - r - tread, abs(v.x) - w);
}

/** The frame of a box's edges, in bars of half thickness r (a roll cage). */
float cage(vec3 p, vec3 b, float r) {
  p = abs(p) - b;
  vec3 q = abs(p + r) - r;
  return min(min(length(max(vec3(p.x, q.y, q.z), 0.)) + min(max(p.x, max(q.y, q.z)), 0.),
                 length(max(vec3(q.x, p.y, q.z), 0.)) + min(max(q.x, max(p.y, q.z)), 0.)),
             length(max(vec3(q.x, q.y, p.z), 0.)) + min(max(q.x, max(q.y, p.z)), 0.));
}

/** The armoured truck: cab, cargo box, spiked ram, stacks, six wheels. */
float truck(vec3 q) {
  float w = 10.;
  gMat = 1.;
  for (int k = 0; k < 3; k++) {
    float z = k == 0 ? 2.4 : k == 1 ? -.8 : -2.4;
    w = min(w, wheel(vec3(abs(q.x), q.y, q.z), vec3(1.15, .62, z), .62, .22));
  }
  float d = sdBox(q - vec3(0., 1., 0.), vec3(1.05, .3, 3.6));
  float cab = sdBox(q - vec3(0., 2.05, 2.3), vec3(1.15, .85, 1.05)) - .06;
  cab = max(cab, dot(q - vec3(0., 2.6, 3.2), normalize(vec3(0., .5, 1.))));
  d = min(d, cab);
  d = min(d, sdBox(q - vec3(0., 2.15, -1.4), vec3(1.22, 1., 2.15)) - .04);
  // spikes along the cargo box's top edges
  vec3 sq = vec3(abs(q.x) - 1.22, q.y - 3.15, (fract((q.z + 1.4) / .7 + .5) - .5) * .7);
  d = min(d, max(sdCone2(sq, vec3(0.), vec3(.2, .45, 0.), .09, 0.), abs(q.z + 1.4) - 2.1));
  // the grille: slats across the cab's front
  vec3 gq = q - vec3(0., 1.6, 3.38);
  d = min(d, max(sdBox(gq, vec3(.9, .45, .08)), -max(abs(fract(gq.x / .18) - .5) * .18 - .05, abs(gq.y) - .38)));
  // the ram and its spikes
  d = min(d, sdBox(q - vec3(0., 1.05, 3.85), vec3(1.3, .28, .18)));
  vec3 sp = vec3((fract(q.x / .52 + .5) - .5) * .52, q.y - 1.05, q.z - 4.);
  float spikes = max(sdCone2(sp, vec3(0.), vec3(0., 0., .55), .13, .0), abs(q.x) - 1.25);
  d = min(d, spikes);
  // the stacks behind the cab
  float stk = sdCapsule(vec3(abs(q.x), q.y, q.z), vec3(1.02, 1.5, 1.05), vec3(1.02, 3.9, 1.05), .11);
  float m = 0.;
  // the cab's windows: dark slits
  float win = sdBox(q - vec3(0., 2.45, 2.4), vec3(1.18, .2, .95));
  if (win < d + .02 && win < .0) m = 4.;
  if (stk < d) { d = stk; m = 2.; }
  if (w < d) { d = w; m = 1.; }
  gMat = m;
  return d;
}

/** A buggy: its floor, its roll cage, the engine with its blower behind, big wheels. */
float buggy(vec3 q) {
  float d = sdBox(q - vec3(0., .55, 0.), vec3(.8, .12, 1.7));
  float c = cage(q - vec3(0., 1.2, -.1), vec3(.75, .55, .95), .05);
  c = min(c, sdCapsule(vec3(abs(q.x), q.y, q.z), vec3(.75, .65, 1.6), vec3(.75, 1.75, .85), .05));
  float eng = sdBox(q - vec3(0., .9, -1.45), vec3(.45, .35, .42)) - .03;
  eng = min(eng, sdBox(q - vec3(0., 1.35, -1.4), vec3(.22, .14, .25)));
  d = min(d, eng);
  float m = 0.;
  if (c < d) { d = c; m = 2.; }
  vec3 a = vec3(abs(q.x), q.y, q.z);
  float w = min(wheel(a, vec3(.98, .46, 1.35), .46, .2), wheel(a, vec3(1.02, .62, -1.3), .62, .3));
  if (w < d) { d = w; m = 1.; }
  gMat = m;
  return d;
}

/** The low car: a flat armoured body, its supercharger through the hood, pipes along its sides, spiked hubs. */
float lowCar(vec3 q) {
  float d = sdBox(q - vec3(0., .72, 0.), vec3(.92, .3, 2.3)) - .08;
  float cabin = sdBox(q - vec3(0., 1.2, -.35), vec3(.78, .28, .95)) - .05;
  cabin = max(cabin, dot(q - vec3(0., 1.4, .45), normalize(vec3(0., .8, .6))));
  d = min(d, cabin);
  d = min(d, sdBox(q - vec3(0., 1.2, 1.35), vec3(.28, .22, .3)) - .02);
  d = min(d, sdBox(q - vec3(0., 1.48, 1.45), vec3(.2, .08, .18)));
  vec3 a = vec3(abs(q.x), q.y, q.z);
  float pipe = sdCapsule(a, vec3(1.05, .45, .9), vec3(1.05, .45, -1.9), .09);
  float m = 0.;
  if (pipe < d) { d = pipe; m = 2.; }
  float w = wheel(a, vec3(.98, .45, 1.45), .45, .2);
  w = min(w, wheel(a, vec3(.98, .45, -1.5), .48, .22));
  float hub = sdCone2(a - vec3(1.18, .45, 0.), vec3(0., 0., 1.45), vec3(.28, 0., 1.45), .07, .0);
  hub = min(hub, sdCone2(a - vec3(1.18, .45, 0.), vec3(0., 0., -1.5), vec3(.28, 0., -1.5), .07, .0));
  if (min(w, hub) < d) { d = min(w, hub); m = 1.; }
  gMat = m;
  return d;
}

/** A vehicle's frame: from the world into its own (x across, y up, z forward along -z of the world). */
vec3 vehLocal(vec3 p, vec4 v) {
  float bob = .05 * sin(uTime * 7. + v.w * 3.) + .03 * sin(uTime * 13. + v.w);
  return vec3(p.x - v.x, p.y - bob, -(p.z - (gZ0 - v.y)));
}
float vehD(vec3 p, vec4 v) {
  vec3 q = vehLocal(p, v);
  return v.z < .5 ? truck(q) : v.z < 1.5 ? buggy(q) : lowCar(q);
}
float sceneD(vec3 p) {
  float d = 1e3;
  float m = 0.;
  for (int i = 0; i < ${NV}; i++) {
    vec4 v = uVeh[i];
    vec3 c = vec3(v.x, 1.6, gZ0 - v.y);
    float b = length(p - c) - (v.z < .5 ? 4.6 : 3.);
    if (b > d) continue;
    float e = vehD(p, v);
    if (e < d) { d = e; m = gMat; gVeh = float(i); }
  }
  gMat = m;
  return d;
}

/** The headlights: two at the front of each vehicle, a bar of four on the buggies' cages. */
vec3 lampAt(int i, int k) {
  vec4 v = uVeh[i];
  vec3 l = v.z < .5 ? vec3(k == 0 ? -.85 : .85, 1.35, 3.78) : v.z < 1.5 ? vec3(k == 0 ? -.4 : .4, 1.8, .9) : vec3(k == 0 ? -.7 : .7, .8, 2.42);
  return vec3(v.x + l.x, l.y, gZ0 - v.y - l.z);
}
const vec3 LAMP_D = vec3(0., -.05, -.9987);
const vec3 LAMP_C = vec3(1., .9, .72);

/** The light falling in the dust and on things at p: the headlights' beams, the sky's glow, the city in the dust. */
vec3 beams(vec3 p, vec3 rd, bool scatter) {
  vec3 c = vec3(0.);
  for (int i = 0; i < ${NV}; i++)
    for (int k = 0; k < 2; k++) {
      vec3 w = p - lampAt(i, k);
      float d = length(w);
      vec3 wd = w / d;
      float cone = smoothstep(.9, .985, dot(wd, LAMP_D));
      if (scatter) {
        float g = .5, ct = dot(wd, -rd);
        float ph = (1. - g * g) / pow(1. + g * g - 2. * g * ct, 1.5);
        c += LAMP_C * 1.6 * cone * ph / (1. + d * d * .25);
      } else c += LAMP_C * 16. * cone / (1. + d * d * .12);
    }
  // the tail lights' red glow in the dust behind each of them
  if (scatter)
    for (int i = 0; i < ${NV}; i++) {
      vec4 v = uVeh[i];
      vec3 tl = vec3(v.x, .9, gZ0 - v.y + (v.z < .5 ? 3.8 : v.z < 1.5 ? 1.9 : 2.5));
      vec3 w = p - tl;
      c += vec3(1., .1, .05) * .3 / (1. + dot(w, w) * 1.5);
    }
  return c;
}

/** The dust: the storm's, and the plumes the wheels throw up behind each vehicle. */
float convoyDust(vec3 p) {
  float d = dustDensity(p);
  for (int i = 0; i < ${NV}; i++) {
    vec4 v = uVeh[i];
    float back = p.z - (gZ0 - v.y) + 1.5;
    if (back < 0.) continue;
    float wdt = 1.4 + back * .25;
    float n = textureLod(uCloudTex, vec3(p.x * .3, p.y * .4, p.z * .12 - uTime * .9) + v.w, 0.).r;
    d += exp(-pow((p.x - v.x) / wdt, 2.)) * exp(-p.y / (1. + back * .12)) * exp(-back * .05) * smoothstep(.3, .8, n) * .25;
  }
  return d;
}

vec4 dustMarch(vec3 ro, vec3 rd, float tmax) {
  float t1 = min(tmax, 90.);
  vec3 alb = mix(uInk, uPal1, .35) * vec3(1., .86, .66);
  vec3 L = vec3(0.);
  float T = 1.;
  float t = .2 + .4 * hash12(gl_FragCoord.xy);
  for (int i = 0; i < 34; i++) {
    float dt = .35 + .1 * t;
    vec3 p = ro + rd * t;
    if (p.y < 14.) {
      float den = convoyDust(p);
      if (den > .002) {
        float a = 1. - exp(-den * dt);
        L += T * a * alb * (skyLight() * .55 + beams(p, rd, true)) * max(1.2 - 2.4 * den, .5);
        T *= 1. - a;
        if (T < .02) break;
      }
    }
    t += dt;
    if (t > t1) break;
  }
  return vec4(L, T);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  gMoon = normalize(vec3(-.4, .25, -1.));
  gDusk = normalize(vec3(-.7, 0., -.7));
  gCity = normalize(vec3(.5, 0., -1.));
  gNight = 1.;
  gStorm = uDust;
  gSnake = 0.;
  gWindDir = vec2(.8, .6);
  gWindOff = uTime * 9.;
  gLaser = 0.;
  gBeat = uBeat;
  gZ0 = -uTravel;

  vec3 ro = vec3(uCam.x, uCam.y, gZ0 - uCam.z);
  vec3 ta = vec3(uLook.x, uLook.y, gZ0 - uLook.z);
  uv += flightShake();
  float focal = flightFocal(uLens);
  vec3 rd = lookAt(ro, ta) * normalize(vec3(uv, focal));
  gPix = 1. / (uRes.y * focal);

  float tG = rd.y < -1e-5 ? -ro.y / rd.y : 1e5;
  float tHit = tG < 3000. ? tG : 1e4;
  // ---- the vehicles
  bool hit = false;
  float t = .1;
  for (int i = 0; i < 110; i++) {
    vec3 p = ro + rd * t;
    float d = sceneD(p);
    if (d < .0015 * t) { hit = true; break; }
    t += d;
    if (t > min(tHit, 80.)) break;
  }
  vec3 col;
  if (hit) {
    tHit = t;
    vec3 p = ro + rd * t;
    const vec2 e = vec2(1., -1.) * .003;
    vec3 n = normalize(e.xyy * sceneD(p + e.xyy) + e.yyx * sceneD(p + e.yyx) + e.yxy * sceneD(p + e.yxy) + e.xxx * sceneD(p + e.xxx));
    sceneD(p);
    float m = gMat;
    vec3 lq = vehLocal(p, uVeh[int(gVeh)]);
    // rusted steel: streaks of rust running down, the plates' seams and their rivets
    float streak = textureLod(uCloudTex, lq * vec3(1.6, .35, 1.6) + gVeh * .37, 0.).g;
    float blot = textureLod(uCloudTex, lq * 2.2 + 1.7, 0.).r;
    vec3 base = mix(vec3(.09, .07, .06), vec3(.36, .16, .07), smoothstep(.35, .75, streak * .6 + blot * .5));
    float seamZ = abs(fract(lq.z / .75) - .5) * .75, seamY = abs(fract(lq.y / .55) - .5) * .55;
    base *= .55 + .45 * smoothstep(.0, .03, min(seamZ, seamY));
    if (m > .5 && m < 1.5) base = vec3(.03);
    if (m > 1.5 && m < 2.5) base = vec3(.22, .21, .2);
    vec3 lit = skyLight() * (.5 + .5 * n.y) * .55 + beams(p + n * .1, rd, false) * max(dot(n, -LAMP_D), .12);
    // the dust's glow catching its edges
    float rim = pow(1. - max(dot(n, -rd), 0.), 3.);
    vec3 r = reflect(rd, n);
    col = base * lit + skyLight() * rim * .45 * (1. - .7 * float(m > .5 && m < 1.5));
    if (m > 1.5) col += (playaSky(normalize(r + vec3(0., .3, 0.))) * .3 + beams(p + n * .2, r, false) * .06) * (m > 3.5 ? .6 : 1.);
  } else if (tG < 3000.) {
    vec3 p = ro + rd * tG;
    vec3 alb = playaAlbedo(p, rd, tG);
    vec3 n = gGroundN;
    vec3 lit = skyLight() * (.55 + .45 * n.y) + beams(p + vec3(0., .05, 0.), rd, false) * .4;
    col = alb * lit;
    col = mix(col, playaHaze(rd), 1. - exp(-tG * .004));
  } else {
    col = playaSky(rd);
  }
  // ---- the exhaust flames: out of the back of the pipes, on the kick
  for (int i = 0; i < ${NV}; i++) {
    float fl = uFlame[i];
    vec4 v = uVeh[i];
    if (fl < .02 || v.z < .5) continue;
    for (int k = 0; k < 2; k++) {
      vec3 a = v.z < 1.5 ? vec3(v.x + (k == 0 ? -.3 : .3), 1.1, gZ0 - v.y + 1.9) : vec3(v.x + (k == 0 ? -1.05 : 1.05), .45, gZ0 - v.y + 1.95);
      vec3 b = a + vec3(0., .1, .4 + 1.6 * fl);
      vec3 ba = b - a, oa = ro - a;
      float bb = dot(ba, ba), rb = dot(rd, ba), ro2 = dot(rd, oa), bo = dot(ba, oa);
      float den = bb - rb * rb;
      float s = den > 1e-6 ? clamp((bo - rb * ro2) / den, 0., 1.) : 0.;
      float tc = dot(a + ba * s - ro, rd);
      if (tc < 0. || tc > tHit) continue;
      float dd = length(ro + rd * tc - (a + ba * s));
      float w = max(.1 * (1. - .6 * s), tc * gPix);
      col += fireRamp(fl * (1. - .7 * s)) * exp(-dd * dd / (w * w)) * (.1 / w) * 2.;
    }
  }
  // the truck's stacks blowing fire on the drop
  for (int k = 0; k < 2; k++) {
    vec4 v = uVeh[0];
    vec4 fj = flameJet(ro, rd, vec3(v.x + (k == 0 ? -1.02 : 1.02), 3.95, gZ0 - v.y - 1.05), uStack.x, .9, 5., float(k) * 3.1, tHit);
    col = col * fj.a + fj.rgb;
  }
  // ---- the lamps themselves, then the dust in front of it all
  for (int i = 0; i < ${NV}; i++)
    for (int k = 0; k < 2; k++) {
      vec3 v = lampAt(i, k) - ro;
      float d = length(v);
      if (d < tHit + .5) {
        float c2 = 2. * (1. - dot(rd, v / d));
        float s = max(gPix * 1.3, .1 / d);
        float facing = smoothstep(.1, .6, -dot(LAMP_D, v / d));
        col += LAMP_C * (22. * exp(-c2 / (s * s)) + .4 * exp(-sqrt(c2) * 20.)) * facing * exp(-d * .03 * uDust);
      }
      // the tail light
      vec4 vv = uVeh[i];
      vec3 tl = vec3(vv.x + (k == 0 ? -.7 : .7), .9, gZ0 - vv.y + (vv.z < .5 ? 3.66 : vv.z < 1.5 ? 1.76 : 2.42)) - ro;
      float dt2 = length(tl);
      if (dt2 > tHit + .3) continue;
      float ct = 2. * (1. - dot(rd, tl / dt2));
      float st = max(gPix * 1.3, .07 / dt2);
      col += vec3(1., .08, .04) * (6. * exp(-ct / (st * st)) + .15 * exp(-sqrt(ct) * 25.)) * smoothstep(.1, .6, dot(LAMP_D, tl / dt2)) * exp(-dt2 * .03 * uDust);
    }
  vec4 du = dustMarch(ro, rd, tHit);
  col = col * du.a + du.rgb;
  gl_FragColor = vec4(hdrOut(col), 1.);
}
`,
});

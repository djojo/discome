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
import { DustCrowd } from "./dust/crowd";

/** Tentacles, the points along each, and the flame cannons (one at each tip, one on top of the head). */
const NT = 8;
const NP = 10;
const NJ = NT + 1;

/**
 * Framings round the octopus (metres; it faces +z, its head ~6.6 m up, its tentacles reaching ~7 m out; the crowd in
 * four rows from 11.3 m to 17.6 m).
 */
const FRAMINGS: Framing[] = [
  // behind the crowd: their dust lit by the fire
  { az: -0.3, el: -0.15, dist: 24, target: [0, 5.5, 0], focal: 1.5, weight: 3 },
  { az: 0.1, el: -0.05, dist: 26, target: [0, 5, 0], focal: 1.5, weight: 2 },
  { az: 0.7, el: 0.05, dist: 20, target: [0, 5.5, 0], focal: 1.45, weight: 2 },
  // in front of the crowd, close under it
  { az: 0.25, el: -0.12, dist: 10, target: [0, 6.3, 0], focal: 1.35, weight: 2 },
  // its eyes
  { az: 0.15, el: 0.05, dist: 9.5, target: [0, 6.6, 0.8], focal: 1.7, weight: 2 },
  { az: 0.4, el: 0.12, dist: 34, target: [0, 4, 0], focal: 1.5, weight: 2 },
  // the drop: wide, the fireball over it
  { az: 0, el: -0.03, dist: 30, target: [0, 9, 0], focal: 1.3, weight: 3, tag: "drop" },
];

type State = { seed: number; jets: Jet[]; embers: Embers; beats: number; raise: number; dropT: number; kickT: number };
const states = new WeakMap<object, State>();
/** The crowd of dust round it (over the shader, hidden behind it). */
const crowds = new WeakMap<object, DustCrowd>();
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const V = () => new THREE.Vector3();
const P0 = V(), P1 = V(), P2 = V(), P3 = V(), Q = V();

/**
 * El Pulpo Mecánico, rebuilt from public photographs of the art car (Duane Flatmo's work; reproduced with the camp's
 * permission): a great octopus head of riveted copper plates gone green, telescope eyes, a mouth full of teeth, a flame
 * cannon on top; its body a cage of bent pipes on an old truck; eight tentacles of armoured segments curling round it,
 * each with a torch at its tip. It moves at its own slow pace, swaying its tentacles; on the kick its torches fire one
 * after another round the circle; on the drop it raises its tentacles and the head shoots a fireball into the night.
 * Round it, the crowd in dust, lit by its fire, their glow sticks and LEDs, their arms up on the drop.
 */
export const pulpo = defineShaderScene({
  id: "tanit-pulpo",
  name: "El Pulpo Mecánico",
  energy: "intense",
  hdr: true,
  renderScale: 0.7,
  camera: { framings: FRAMINGS, glideBars: 3 },
  // the crowd, in dust lit by its fire, hidden behind it
  depth: true,
  overlay: (u) => {
    const crowd = new DustCrowd(
      [11.3, 13.4, 15.5, 17.6].map((radius) => ({ radius, spacing: 1.05 })),
      900,
      u,
      { gain: 1, spacing: 0.05, gaps: 0.38, glow: 0.22, depth: true },
    );
    crowd.uniforms.uMoonD.value.set(-0.5, 0.3, -1).normalize();
    crowd.uniforms.uWindV.value.set(0.45, 0, -0.15);
    crowds.set(u, crowd);
    return { object: crowd.object, dispose: () => crowd.dispose() };
  },
  description:
    "Le poulpe mécanique reconstitué d'après les photos : tête en plaques de cuivre rivetées, yeux en longues-vues, bouche à dents, corps en cage de tubes sur un vieux camion, huit tentacules blindés aux torches de feu. Les torches crachent sur le kick, une boule de feu jaillit de sa tête au drop ; la foule autour, ses lumières.",
  params: [paletteParam("tanitNuit"), { type: "range", key: "night", label: "Nuit", min: 0, max: 1, step: 0.05, default: 0.95 }],
  uniforms: () => ({
    ...wantCloudNoise(),
    ...emberUniforms(),
    uNight: { value: 0.95 },
    uTen: { value: Array.from({ length: NT * NP }, () => new THREE.Vector4()) },
    uTenB: { value: Array.from({ length: NT }, () => new THREE.Vector4()) },
    uJet: { value: Array.from({ length: NJ }, () => new THREE.Vector4(0, 0, 0, 99)) },
    uJetOn: { value: Array.from({ length: NJ }, () => new THREE.Vector2(0.3, 5)) },
    uJetL: { value: Array.from({ length: NJ }, () => 0) },
    uEyes: { value: 1 },
  }),
  update(u, f, p, dt, ctx) {
    let s = states.get(u);
    if (!s || s.seed !== u.uSeed.value) {
      states.set(u, (s = { seed: u.uSeed.value as number, jets: Array.from({ length: NJ }, () => new Jet()), embers: new Embers(), beats: 0, raise: 0, dropT: 99, kickT: 9 }));
    }
    u.uNight.value = num(p.night, 0.95);
    const t = ctx.time;
    // ---- the drop: tentacles up, the fireball out of its head, every torch
    if (f.drop) {
      s.dropT = 0;
      ctx.camera?.request("drop");
      s.jets[NT].fire(1.1, 16);
      s.jets.slice(0, NT).forEach((j) => j.fire(0.7, 7));
    }
    s.dropT += dt;
    const raiseGoal = f.section === "drop" ? 1 : f.section === "build" ? 0.3 * f.buildProgress : 0;
    s.raise += (raiseGoal - s.raise) * (1 - Math.exp(-dt * (raiseGoal > s.raise ? 1.2 : 0.3)));
    // ---- the kick: the torches fire one after another round the circle (every beat through a build and a drop, every
    // other one otherwise); the head now and then
    if (f.beat && !f.drop) {
      s.beats++;
      const every = f.section === "build" || f.section === "drop" ? 1 : 2;
      if (s.beats % every === 0) s.jets[(s.beats / every) % NT | 0].fire(rnd(0.18, 0.32), rnd(3.5, 6));
      if (f.section === "drop" && s.beats % 4 === 0) s.jets[NT].fire(0.4, 10);
    }
    // ---- the tentacles: each a curve out from under the head, down near the playa and curling up at its tip,
    // swaying at its own pace; raised on the drop
    const ten = u.uTen.value as THREE.Vector4[];
    const tb = u.uTenB.value as THREE.Vector4[];
    for (let i = 0; i < NT; i++) {
      const a0 = ((i + 0.5) / NT) * Math.PI * 2;
      const sway = 0.16 * Math.sin(t * 0.37 + i * 1.7) + 0.06 * Math.sin(t * 0.9 + i * 2.3);
      const lift = s.raise * (0.8 + 0.4 * Math.sin(i * 1.3));
      const curl = 0.6 * Math.sin(t * 0.29 + i * 2.1);
      const pt = (r: number, y: number, da: number, out: THREE.Vector3) => {
        const a = a0 + da;
        return out.set(Math.sin(a) * r, y, Math.cos(a) * r - 0.2);
      };
      pt(1.35, 4.8, 0, P0);
      pt(4.3, 4.7 + 1.2 * lift, sway * 0.5, P1);
      pt(6.3, 0.7 + 4.5 * lift + 0.3 * curl, sway, P2);
      pt(7.1 - 0.6 * lift, 3.3 + 2.8 * lift + curl, sway * 1.3, P3);
      let cx = 0, cy = 0, cz = 0;
      for (let k = 0; k < NP; k++) {
        const v = k / (NP - 1), w = 1 - v;
        Q.set(0, 0, 0)
          .addScaledVector(P0, w * w * w)
          .addScaledVector(P1, 3 * w * w * v)
          .addScaledVector(P2, 3 * w * v * v)
          .addScaledVector(P3, v * v * v);
        ten[i * NP + k].set(Q.x, Q.y, Q.z, 0.58 - 0.4 * v);
        cx += Q.x / NP;
        cy += Q.y / NP;
        cz += Q.z / NP;
      }
      let r = 0;
      for (let k = 0; k < NP; k++) {
        const e = ten[i * NP + k];
        r = Math.max(r, Math.hypot(e.x - cx, e.y - cy, e.z - cz) + e.w);
      }
      tb[i].set(cx, cy, cz, r + 0.3);
    }
    // ---- the cannons: the torch at each tip, the one on top of the head
    const jet = u.uJet.value as THREE.Vector4[];
    const jon = u.uJetOn.value as THREE.Vector2[];
    const jl = u.uJetL.value as number[];
    s.jets.forEach((j, i) => {
      j.step(dt);
      const tip = i < NT ? ten[i * NP + NP - 1] : null;
      const x = tip ? tip.x : 0, y = tip ? tip.y + 0.35 : 9.15, z = tip ? tip.z : -0.2;
      jet[i].set(x, y, z, j.age);
      jon[i].set(j.on, j.h);
      jl[i] = j.light;
      if (j.age < 0.02 + dt) s!.embers.spawn(x, y + j.h * 0.6, z, i === NT ? 8 : 2, 0.5, 3);
    });
    s.embers.step(u, dt, 1.5, -0.5);
    // its eyes: a lantern inside each, a pulse on the kick
    u.uEyes.value = 0.8 + 0.6 * f.beatPulse + 0.8 * Math.exp(-s.dropT * 1.5);
    // ---- the crowd: lit by every torch and the fireball, the lanterns and the glow of its head; the arms up on the drop
    const crowd = crowds.get(u);
    if (crowd) {
      s.jets.forEach((j, i) => {
        const l = j.light * (i === NT ? 3 : 2);
        crowd.light(i, jet[i].x, jet[i].y + j.h * 0.4, jet[i].z, i === NT ? 10 : 6, l, l * 0.5, l * 0.15);
      });
      crowd.light(NJ, 0, 4.2, -0.2, 6, 0.25, 0.17, 0.09);
      const glow = 2.4 * (1 + 1.5 * jl[NT]) * (0.85 + 0.3 * f.beatPulse);
      crowd.light(NJ + 1, 0, 5, 0, 9, glow, glow * 0.6, glow * 0.3);
      s.kickT = f.beat ? 0 : s.kickT + dt;
      crowd.uniforms.uKickT.value = s.kickT;
      crowd.uniforms.uCheer.value = f.section === "drop" ? 1 : 0.15 + 0.6 * (f.section === "build" ? f.buildProgress : 0);
    }
  },
  fragment: /* glsl */ `
uniform float uNight;
uniform vec4 uTen[${NT * NP}];
uniform vec4 uTenB[${NT}];
uniform vec4 uJet[${NJ}];
uniform vec2 uJetOn[${NJ}];
uniform float uJetL[${NJ}];
uniform float uEyes;
${ART_LIB}
${CAMERA_GLSL}
${PLAYA_GLSL}
${FIRE_GLSL}
float sdCone2(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.);
  return length(pa - ba * h) - mix(ra, rb, h);
}
/** A cylinder along unit axis d from a, length l, radius r. */
float sdCyl(vec3 p, vec3 a, vec3 d, float l, float r) {
  vec3 q = p - a;
  float h = dot(q, d);
  vec2 w = vec2(length(q - d * h) - r, abs(h - .5 * l) - .5 * l);
  return min(max(w.x, w.y), 0.) + length(max(w, 0.));
}

const vec3 HEAD = vec3(0., 6.6, -.2);
const vec3 EYE_D = vec3(.287, .048, .957);
// what the hit is made of: 0 copper plates, 1 tentacle armour, 2 eye glass, 3 brass rims and teeth, 4 pipes and truck
float gMat;
float gDetMat;
vec3 gTen; // (tentacle, its point along, its segment's own coordinate)

/** The head: a dome of riveted plates, its seams sunk, rivets along them; the mouth's slot under its front. */
float headD(vec3 p) {
  vec3 q = p - HEAD;
  float d = sdEllipsoid(q, vec3(1.95, 2.15, 2.));
  if (d > .25) return d;
  vec3 n = normalize(q / vec3(1.95, 2.15, 2.));
  float lat = asin(clamp(n.y, -1., 1.)), lon = atan(n.x, n.z);
  float u1 = lat * 2.4, u2 = lon * 2.;
  float s1 = abs(fract(u1) - .5) * 2.1, s2 = abs(fract(u2) - .5) * 2. * cos(lat) * 2.;
  float seam = min(.5 * 2.1 - s1, 2. * cos(lat) * 2. * .5 - s2);
  d += .025 * (1. - smoothstep(0., .05, seam));
  // rivets along the seams
  float rv = length(vec2(fract(u2 * 6.) - .5, (.5 - abs(fract(u1) - .5)) * 4.)) - .12;
  float rv2 = length(vec2(fract(u1 * 6.) - .5, (.5 - abs(fract(u2) - .5)) * 4.)) - .12;
  d -= .022 * (1. - smoothstep(0., .08, min(rv, rv2)));
  // the mouth: a slot under its front, sunk in
  vec3 m = q - vec3(0., -1.25, 1.55);
  float slot = sdBox(m, vec3(.75, .2, .5));
  d = smax(d, -slot, .05);
  return d;
}

/** The eyes: two telescopes out of the front of the head, brass rims, glass lenses; the mouth's teeth. */
float detailD(vec3 p) {
  vec3 q = p - HEAD;
  vec3 e = vec3(abs(q.x), q.y, q.z) - vec3(.9, .15, 1.15);
  vec3 dd = EYE_D;
  // the tube, its end a brass ring round the lens set back inside it
  float tube = sdCyl(e, vec3(0.), dd, .98, .42);
  float rim = max(sdCyl(e, dd * .96, dd, .2, .5), -sdCyl(e, dd * .9, dd, .4, .35));
  float lens = sdCyl(e, dd * .97, dd, .03, .37);
  float d = min(tube, rim);
  gDetMat = lens < d ? 2. : 3.;
  d = min(d, lens);
  // the teeth: two rows of cones in the mouth
  vec3 m = q - vec3(0., -1.25, 1.85);
  float tx = (fract(m.x / .21 + .5) - .5) * .21;
  vec3 tq = vec3(tx, abs(m.y), m.z);
  float tooth = max(sdCone2(tq, vec3(0., .2, 0.), vec3(0., .03, 0.), .075, .01), abs(m.x) - .7);
  if (tooth < d) { d = tooth; gDetMat = 3.; }
  // the cannon on top of the head
  float can = sdCyl(q, vec3(0., 1.95, 0.), vec3(0., 1., 0.), .6, .18);
  if (can < d) { d = can; gDetMat = 4.; }
  return d;
}

/** The body: a cage of bent pipes on an old truck, the collar under the head, the cannon on top. */
float bodyD(vec3 p) {
  vec3 q = p - vec3(0., 0., -.2);
  // the truck: its chassis, its cab under the front, its wheels
  float d = sdBox(q - vec3(0., 1.05, 0.), vec3(1.15, .4, 3.1));
  d = min(d, sdBox(q - vec3(0., 1.75, 2.1), vec3(1.05, .7, .85)) - .08);
  vec3 w = vec3(abs(q.x) - 1.2, q.y - .55, abs(q.z) - 2.1);
  d = min(d, max(length(w.yz) - .55, abs(w.x) - .2));
  // the cage of pipes
  float a = atan(q.z, q.x);
  const float N = 10.;
  float ai = (floor(a / 6.2831853 * N) + .5) / N * 6.2831853;
  float ca = cos(ai), sa = sin(ai);
  vec3 b0 = vec3(ca * 1.3, 1.45, sa * 1.3), b1 = vec3(ca * 1.6, 3.2, sa * 1.6), b2 = vec3(ca * 1.1, 4.8, sa * 1.1);
  float pipe = min(sdCapsule(q, b0, b1, .08), sdCapsule(q, b1, b2, .08));
  for (int k = 0; k < 3; k++) {
    float y = 2. + 1.25 * float(k);
    pipe = min(pipe, length(vec2(length(q.xz) - (k == 1 ? 1.6 : k == 0 ? 1.42 : 1.4), q.y - y)) - .07);
  }
  // the collar under the head, the cannon on top
  pipe = min(pipe, length(vec2(length(q.xz) - 1.45, q.y - 4.75)) - .14);
  return min(d, pipe);
}

/** The tentacles: each a chain of armoured segments, ringed where its plates overlap, a torch at its tip. */
float tentaclesD(vec3 p, float dmax) {
  float d = dmax;
  for (int i = 0; i < ${NT}; i++) {
    vec4 b = uTenB[i];
    if (length(p - b.xyz) - b.w > d) continue;
    for (int k = 0; k < ${NP - 1}; k++) {
      vec4 a = uTen[i * ${NP} + k], c = uTen[i * ${NP} + k + 1];
      vec3 pa = p - a.xyz, ba = c.xyz - a.xyz;
      float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.);
      float u = (float(k) + h) / ${(NP - 1).toFixed(1)};
      // the plates: each segment a drum swelling between two grooves
      // overlapping plates, each swelling from its front edge to the next one's lip
      float ring = fract(u * 13.);
      float r = mix(a.w, c.w, h) * (.84 + .2 * ring);
      float s = length(pa - ba * h) - r;
      if (s < d) { d = s; gTen = vec3(float(i), u, ring); }
    }
    // the torch at its tip
    vec4 tip = uTen[i * ${NP} + ${NP - 1}];
    float torch = sdCyl(p, tip.xyz, vec3(0., 1., 0.), .38, .11);
    if (torch < d) { d = torch; gTen = vec3(float(i), 1., .5); }
  }
  return d;
}

/** The octopus's parts are all within 8.5 m of its axis; the body below its head, the head's details round it. */
float sceneD(vec3 p) {
  float d = 1e3;
  gMat = 0.;
  float r = length(p.xz - vec2(0., -.2));
  if (r > 9.) {
    float o = r - 8.5;
    if (o < d) { d = o; gMat = 0.; }
    return d;
  }
  if (sdBox(p - vec3(0., 2.6, -.2), vec3(1.75, 2.7, 3.95)) < d) {
    float b = bodyD(p);
    if (b < d) { d = b; gMat = 4.; }
  }
  if (length(p - HEAD) - 2.95 < d) {
    float h = headD(p);
    if (h < d) { d = h; gMat = 0.; }
    float dd = detailD(p);
    if (dd < d) { d = dd; gMat = gDetMat; }
  }
  float t = tentaclesD(p, d);
  if (t < d) { d = t; gMat = 1.; }
  return d;
}
float shapeD(vec3 p) { return sceneD(p); }

/** The light the fires throw at p (normal n): each cannon by how much it burns. */
vec3 fireLight(vec3 p, vec3 n) {
  vec3 c = vec3(0.);
  for (int i = 0; i < ${NJ}; i++) {
    float l = uJetL[i];
    if (l <= .01) continue;
    vec3 lp = uJet[i].xyz + vec3(0., uJetOn[i].y * .4, 0.);
    vec3 v = lp - p;
    float d2 = dot(v, v);
    c += vec3(1., .5, .15) * l * (i == ${NT} ? 90. : 35.) * max(dot(n, v) * inversesqrt(d2), 0.) / (d2 + 6.);
  }
  return c;
}

/** The lanterns hung in its cage, warm, under its head. */
vec3 lanterns(vec3 p, vec3 n) {
  vec3 v = vec3(0., 4.2, -.2) - p;
  float d2 = dot(v, v);
  return vec3(1., .7, .38) * 9. * max(dot(n, v) * inversesqrt(d2) * .7 + .3, 0.) / (d2 + 3.);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  gMoon = normalize(vec3(-.5, .3, -1.));
  gDusk = normalize(vec3(-.7, 0., -.7));
  gCity = normalize(vec3(.6, 0., -1.));
  gNight = uNight;
  gStorm = 0.;
  gSnake = .3;
  gWindDir = vec2(1., 0.);
  gWindOff = uTime * 1.5;
  gLaser = .6;
  gBeat = uBeat;
  gPix = 1. / (uRes.y * uFocal);
  vec3 ro = uCamPos;
  ro.y = max(ro.y, .9);
  vec3 rd = lookAt(ro, uCamTarget) * normalize(vec3(uv, uFocal));

  float tG = rd.y < -1e-5 ? -ro.y / rd.y : 1e5;
  float tHit = tG < 3000. ? tG : 1e4;
  // ---- the octopus, inside its box (the crowd is dust, over it all, hidden behind it by the depth written below)
  bool hit = false;
  vec3 bmin = vec3(-9.2, 0., -9.4), bmax = vec3(9.2, 11., 9.);
  vec3 m = 1. / rd;
  vec3 ta = (bmin - ro) * m, tb = (bmax - ro) * m;
  vec3 tmn = min(ta, tb), tmx = max(ta, tb);
  float te = max(max(tmn.x, tmn.y), max(tmn.z, 0.)), tx = min(min(tmx.x, tmx.y), tmx.z);
  float t = te;
  if (te < tx && te < tHit) {
    tx = min(tx, tHit);
    for (int i = 0; i < 110; i++) {
      float d = shapeD(ro + rd * t);
      if (d < .0015 * t) { hit = true; break; }
      t += d;
      if (t > tx) break;
    }
  }
  vec3 col;
  if (hit) {
    tHit = t;
    vec3 p = ro + rd * t;
    const vec2 e = vec2(1., -1.) * .003;
    vec3 n = normalize(e.xyy * shapeD(p + e.xyy) + e.yyx * shapeD(p + e.yyx) + e.yxy * shapeD(p + e.yxy) + e.xxx * shapeD(p + e.xxx));
    sceneD(p);
    float mat = gMat;
    vec3 tn = gTen;
    // the light: the night, the moon, the lanterns in its cage, the fires
    vec3 lit = skyLight() * (.5 + .5 * n.y) + vec3(.62, .7, .95) * .5 * gNight * max(dot(n, gMoon), 0.);
    lit += lanterns(p, n) + fireLight(p, n);
    vec3 r = reflect(rd, n);
    vec3 env = playaSky(normalize(r + vec3(0., .25, 0.))) * .6 + fireLight(p + n * .3, r) * .5;
    if (mat < .5) {
      // copper plates gone green in patches, the rivets bright
      vec3 q = p - HEAD;
      float pat = textureLod(uCloudTex, q * .22 + .3, 0.).g;
      vec3 copper = vec3(.62, .33, .17), verd = vec3(.22, .48, .42);
      vec3 base = mix(copper, verd, smoothstep(.45, .7, pat));
      col = base * lit * .8 + env * base * .9;
    } else if (mat < 1.5) {
      // the tentacles' armour: copper plates gone brown and green, each plate's lip dark
      float pat = textureLod(uCloudTex, p * .3 + 2.1, 0.).g;
      vec3 base = mix(vec3(.5, .27, .14), vec3(.26, .36, .3), smoothstep(.5, .75, pat) * .7);
      base *= .45 + .55 * smoothstep(.0, .25, tn.z);
      col = base * lit * .9 + env * base * .7;
    } else if (mat < 2.5) {
      // the eyes' glass: a lantern behind, a glint of the sky
      col = vec3(1., .62, .25) * 2.4 * uEyes * (.5 + .5 * max(dot(n, -rd), 0.)) + env * .3;
    } else if (mat < 3.5) {
      vec3 brass = vec3(.8, .6, .3);
      col = brass * lit * .6 + env * brass;
    } else {
      vec3 rust = vec3(.32, .2, .13);
      col = rust * lit * .9 + env * .08;
    }
  } else if (tG < 3000.) {
    vec3 p = ro + rd * tG;
    vec3 alb = playaAlbedo(p, rd, tG);
    vec3 n = gGroundN;
    vec3 lit = skyLight() * (.55 + .45 * n.y) + vec3(.62, .7, .95) * 1.1 * gNight * max(dot(n, gMoon), 0.);
    lit += lanterns(p, n) * .6 + fireLight(p, n);
    col = alb * lit;
    col = mix(col, playaHaze(rd), 1. - exp(-tG * .0025));
  } else {
    col = playaSky(rd);
  }
  for (int j = 0; j < ${NJ}; j++) {
    vec4 fj = flameJet(ro, rd, uJet[j].xyz, uJet[j].w, uJetOn[j].x, uJetOn[j].y, float(j) * 5.7, tHit);
    col = col * fj.a + fj.rgb;
  }
  col += embersO(ro, rd, tHit);
  gl_FragColor = vec4(hdrOut(col), 1.);
  // its depth, for the crowd of dust to hide behind it
  gl_FragDepth = tHit < 5000. ? fragDepth(tHit * dot(rd, normalize(uCamTarget - ro))) : 1.;
}
`,
});

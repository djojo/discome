import * as THREE from "three";
import { defineShaderScene } from "../shader/defineShaderScene";
import { paletteParam } from "../palettes";
import { num } from "../utils";
import { ART_LIB } from "./lib.glsl";
import { FLIGHT_GLSL, flightParams, flightView, type FlightView } from "./flight";
import { wantCloudNoise } from "./cloudnoise";
import { PLAYA_GLSL } from "./playa.glsl";
import { DustFigures } from "./dust/figures";
import { GEAR, riderPose, wheelCentres } from "./dust/rider";

/** The riders of the peloton. */
const NB = 14;

/** The LED colours the wheels and trails are drawn in (linear light). */
const LED: [number, number, number][] = [
  [1, 0.22, 0.62],
  [0.22, 0.85, 1],
  [0.6, 1, 0.3],
  [1, 0.6, 0.18],
  [0.7, 0.4, 1],
  [1, 0.9, 0.7],
];

type Rider = { lane: number; ahead: number; phase: number; c1: number; c2: number; seed: number };
type State = { seed: number; riders: Rider[]; shot: number; phrase: number; x: number; y: number; yaw: number; pitch: number; gx: number; gy: number; gyaw: number; gpitch: number };
const states = new WeakMap<object, State>();
/** The riders of dust (over the shader), and the camera they are drawn with. */
const dusts = new WeakMap<object, { figs: DustFigures; view: FlightView; ro: THREE.Vector3; fwd: THREE.Vector3 }>();
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** The camera's places beside the peloton: across from it, low by a wheel, behind its last riders, up over it. */
const SHOTS: { x: number; y: number; yaw: number; pitch: number }[] = [
  { x: -5, y: 1.1, yaw: 1.2, pitch: 0.02 },
  { x: -4.4, y: 0.45, yaw: 1.35, pitch: 0.06 },
  { x: -5, y: 1.3, yaw: 0.45, pitch: -0.04 },
  { x: -5, y: 3.2, yaw: 0.9, pitch: -0.4 },
  { x: 5, y: 0.9, yaw: -1.25, pitch: 0.03 },
];

/**
 * Les Roues: the night on the playa, a peloton of bikes wound with light riding through it, the camera rolling along
 * with them. On every wheel the LEDs of its spokes draw a mandala as it turns (persistence of vision), each rider's
 * its own, turning slowly, changing with every phrase; the rear lights leave trails of light behind them. The riders
 * are dust, lit by their wheels, pedalling as they turn. Through the build the peloton draws tight, speeds up, the
 * trails stretch out to the horizon and the mandalas bloom.
 */
export const wheels = defineShaderScene({
  id: "tanit-wheels",
  name: "Les Roues",
  energy: "medium",
  hdr: true,
  renderScale: 0.75,
  flight: { cruise: 5.5, pump: 0.12, roll: false },
  description:
    "Un peloton de vélos lumineux dans la nuit de la playa, la caméra roule avec lui : les LED des rayons dessinent des mandalas en tournant, les feux arrière laissent des traînées de lumière. À la montée, le peloton se resserre, accélère, les traînées s'étirent jusqu'à l'horizon et les mandalas s'épanouissent.",
  params: [paletteParam("tanitNuit"), ...flightParams(), { type: "range", key: "night", label: "Nuit", min: 0, max: 1, step: 0.05, default: 1 }],
  uniforms: () => ({
    ...wantCloudNoise(),
    uNight: { value: 1 },
    uBk: { value: Array.from({ length: NB }, () => new THREE.Vector4()) },
    uBkC: { value: Array.from({ length: NB }, () => new THREE.Vector4()) },
    uBkF: { value: Array.from({ length: NB }, () => new THREE.Vector4()) },
    uCam: { value: new THREE.Vector4(-4, 1.1, -1.2, 0) },
    uTrail: { value: 6 },
    uBloom: { value: 0 },
    uSpin: { value: 0 },
    uTight: { value: 0 },
  }),
  overlay: (u) => {
    const figs = new DustFigures(NB, 4000, u, { gain: 1, spacing: 0.021, skirt: false });
    figs.uniforms.uMoonD.value.set(-0.4, 0.3, -1).normalize();
    // pale dust: the colours of the LEDs on it
    figs.uniforms.uPale.value = 0.75;
    // the riders passing right by the lens: faint ghosts
    figs.uniforms.uNear.value.set(1.2, 3.2);
    dusts.set(u, { figs, view: { pos: new THREE.Vector3(), target: new THREE.Vector3(), focal: 1.5, roll: 0 }, ro: new THREE.Vector3(), fwd: new THREE.Vector3() });
    return { object: figs.object, dispose: () => figs.dispose() };
  },
  update(u, f, p, dt, ctx) {
    let s = states.get(u);
    if (!s || s.seed !== u.uSeed.value) {
      const riders = Array.from({ length: NB }, (_, i) => ({
        lane: rnd(-1, 1),
        ahead: (i - NB / 2) * 2.2 + rnd(-0.8, 0.8),
        phase: Math.random() * 6,
        c1: Math.floor(Math.random() * LED.length),
        c2: Math.floor(Math.random() * LED.length),
        seed: Math.random() * 10,
      }));
      const sh = SHOTS[Math.floor(Math.random() * SHOTS.length)];
      states.set(u, (s = { seed: u.uSeed.value as number, riders, shot: 0, phrase: -1, x: sh.x, y: sh.y, yaw: sh.yaw, pitch: sh.pitch, gx: sh.x, gy: sh.y, gyaw: sh.yaw, gpitch: sh.pitch }));
    }
    u.uNight.value = num(p.night, 1);
    const build = f.section === "build" ? f.buildProgress : f.section === "drop" ? 1 : 0;
    // the peloton draws tight through the build
    const tight = (u.uTight.value as number) + ((build - (u.uTight.value as number)) * (1 - Math.exp(-dt * 0.8)));
    u.uTight.value = tight;
    u.uTrail.value = 6 + 70 * tight * tight;
    u.uBloom.value = tight;
    u.uSpin.value = (u.uSpin.value as number) + dt * (0.3 + 1.2 * tight);
    // a new place for the camera on every phrase (every 16 s without a tempo)
    const phrase = f.bpm > 0 ? Math.floor(f.bar / 8) : Math.floor(ctx.time / 16);
    if (phrase !== s.phrase) {
      s.phrase = phrase;
      const sh = SHOTS[Math.floor(Math.random() * SHOTS.length)];
      Object.assign(s, { gx: sh.x, gy: sh.y, gyaw: sh.yaw, gpitch: sh.pitch });
    }
    const e = 1 - Math.exp(-dt * 0.4);
    s.x += (s.gx * (1 - 0.3 * tight) - s.x) * e;
    s.y += (s.gy - s.y) * e;
    s.yaw += (s.gyaw - s.yaw) * e;
    s.pitch += (s.gpitch - s.pitch) * e;
    (u.uCam.value as THREE.Vector4).set(s.x, s.y, s.yaw, s.pitch);
    // the riders: each in its lane, weaving slowly; their wheels turn with the speed
    const travel = ctx.flight?.travel ?? 0;
    const speed = 5.5 * (ctx.flight?.speed ?? 1);
    const bk = u.uBk.value as THREE.Vector4[];
    const bc = u.uBkC.value as THREE.Vector4[];
    const bf = u.uBkF.value as THREE.Vector4[];
    s.riders.forEach((r, i) => {
      r.phase += (dt * speed) / 0.34;
      const spread = 3.5 - 2 * tight;
      const x = r.lane * spread + 0.5 * Math.sin(travel * 0.06 + r.seed);
      const z = r.ahead * (1 - 0.45 * tight) + 0.8 * Math.sin(ctx.time * 0.13 + r.seed * 2);
      bk[i].set(x, z, r.phase, r.seed);
      const c = LED[r.c1], c2 = LED[r.c2];
      bc[i].set(c[0], c[1], c[2], 1 + 0.6 * f.beatPulse);
      bf[i].set(c2[0], c2[1], c2[2], 0.03 * Math.cos(travel * 0.06 + r.seed));
    });
    // ---- the riders of dust: on their bikes (in the camera's frame along the way: the shader's z less ro.z), pedalling
    // with their wheels, lit by them
    const dust = dusts.get(u);
    if (dust) {
      const fw: [number, number, number] = [0, 0, -1];
      s.riders.forEach((r, i) => {
        const b = bk[i];
        const o: [number, number, number] = [b.x, 0, b.y];
        dust.figs.pose(i, riderPose(o, fw, r.phase / GEAR, (r.seed * 7.3) % 1 < 0.3, ctx.time + r.seed));
        // (the peloton drawn tight lights each rider with its neighbours' wheels too: no more per wheel)
        const k = bc[i].w * 1.3;
        const c = LED[r.c1], c2 = LED[r.c2];
        wheelCentres(o, fw).forEach((w, j) => dust.figs.light(i * 2 + j, w[0], w[1], w[2], 0.55, (c[0] * 0.75 + c2[0] * 0.25) * k, (c[1] * 0.75 + c2[1] * 0.25) * k, (c[2] * 0.75 + c2[2] * 0.25) * k));
      });
      dust.figs.commit();
      const night = num(p.night, 1);
      dust.figs.uniforms.uMoonC.value.set(0.07, 0.08, 0.13).multiplyScalar(0.3 + 0.7 * night);
      // the dust off them streams behind
      dust.figs.uniforms.uWindV.value.set(0.15, 0.1, 1 + 0.25 * speed);
      dust.figs.uniforms.uKickT.value = f.beat ? 0 : (dust.figs.uniforms.uKickT.value as number) + dt;
      dust.ro.set(s.x + (u.uSway.value as number) * 0.4, s.y, 0);
      dust.fwd.set(Math.sin(s.yaw), s.pitch, -Math.cos(s.yaw));
      ctx.view = flightView(u, dust.view, dust.ro, dust.fwd, 1.5, 0.5);
    }
  },
  fragment: /* glsl */ `
uniform float uNight;
uniform vec4 uBk[${NB}];
uniform vec4 uBkC[${NB}];
uniform vec4 uBkF[${NB}];
uniform vec4 uCam;
uniform float uTrail;
uniform float uBloom;
uniform float uSpin;
uniform float uTight;
${ART_LIB}
${FLIGHT_GLSL}
${PLAYA_GLSL}

/** Distance from p to the segment ab (2D). */
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.)); }

/**
 * The image the LEDs of a turning wheel leave in the eye: rings and petals in the rider's colours, turning slowly, a
 * new figure for every rider; it blooms through the build. (r: 0 hub .. 1 rim, a: the angle)
 */
vec3 mandala(float r, float a, float seed, vec3 c1, vec3 c2) {
  float k = floor(3. + 5. * fract(seed * 1.7));
  float tw = uSpin * (fract(seed) < .5 ? 1. : -1.) * (.6 + fract(seed * 3.1));
  float pet = cos(a * k + tw + sin(r * (6. + 6. * uBloom) - uSpin * .7) * (1. + 1.5 * uBloom));
  float petals = smoothstep(.55 - .3 * uBloom, .95, pet) * smoothstep(.15, .3, r);
  float rings = smoothstep(.7, .95, cos(r * (18. + 10. * fract(seed * 5.3)) - uSpin * 2.));
  float rim = exp(-pow((r - .97) * 30., 2.));
  vec3 col = (c1 * petals * (.5 + .4 * r) + c2 * rings * .5 * (.4 + uBloom) + c1 * rim * .9) * .7;
  return col * (1. - smoothstep(.98, 1.02, r));
}

/**
 * The bikes, each drawn in its own upright plane (they all ride toward -z): the mandala of each wheel, the dark tyres,
 * the frame wound with wire (the riders are dust, over it all: art/dust/rider.ts). rgb: their light, a: how much the
 * tyres hide; t: the nearest.
 */
vec4 ridersO(vec3 ro, vec3 rd, float tmax, out float tBike) {
  tBike = 1e5;
  vec3 L = vec3(0.);
  float occ = 0.;
  float edge = smoothstep(.05, .25, abs(rd.x));
  if (edge <= 0.) return vec4(0.);
  for (int i = 0; i < ${NB}; i++) {
    vec4 bk = uBk[i];
    float t = (bk.x - ro.x) / rd.x;
    if (t < .2 || t > tmax) continue;
    vec3 h = ro + rd * t;
    // along the bike (its front toward -z), up
    vec2 q = vec2(-(h.z - (ro.z + bk.y)), h.y);
    if (abs(q.x) > 1.2 || q.y > 1.9 || q.y < -.05) continue;
    float px = t * gPix;
    float w = max(.02, px * .9);
    float kk = .02 / w;
    vec3 c1 = uBkC[i].rgb, c2 = uBkF[i].rgb;
    vec3 led = vec3(0.);
    for (int j = 0; j < 2; j++) {
      vec2 c = vec2(j == 0 ? -.52 : .52, .34);
      vec2 v = q - c;
      float r = length(v) / .34;
      if (r < 1.05) led += mandala(r, atan(v.y, v.x) + float(j) * .7, bk.w + float(j) * 3.7, c1, c2) * uBkC[i].w;
      // the tyre, dark
      occ = max(occ, (1. - smoothstep(.0, .025 + px, abs(length(v) - .355) - .02)) * .9 * edge);
    }
    vec2 R = vec2(-.52, .34), BB = vec2(0., .3), S = vec2(-.14, .82), H = vec2(.4, .9), F = vec2(.52, .34);
    float fd = min(min(seg(q, R, BB), seg(q, BB, S)), min(min(seg(q, S, R), seg(q, S, H)), min(seg(q, H, F), seg(q, BB, H))));
    led += c2 * exp(-pow(fd / w, 2.)) * kk * .8;
    // the rear light
    led += vec3(1., .1, .08) * exp(-dot(q - vec2(-.62, .55), q - vec2(-.62, .55)) / (w * w * 4.)) * kk * kk * 3.;
    L += led * edge;
    if (fd < w) tBike = min(tBike, t);
  }
  return vec4(L, occ);
}

/**
 * The trails of the rear lights, in the level plane they ride in: where each rider was, behind it, as far back as
 * the trail reaches (long exposure).
 */
vec3 trails(vec3 ro, vec3 rd, float tmax) {
  const float Y = .55;
  if (abs(rd.y) < 1e-4) return vec3(0.);
  float t = (Y - ro.y) / rd.y;
  if (t < .2 || t > tmax) return vec3(0.);
  vec3 p = ro + rd * t;
  float w = max(.025, t * gPix * 1.2);
  vec3 col = vec3(0.);
  for (int i = 0; i < ${NB}; i++) {
    vec4 bk = uBk[i];
    // how far behind the rider (it rides toward -z)
    float back = p.z - (ro.z + bk.y) - .62;
    if (back < 0. || back > uTrail) continue;
    // where it was then: its weave, back along the way
    float x = bk.x - uBkF[i].w * back;
    float d = abs(p.x - x);
    float fade = 1. - back / uTrail;
    col += mix(vec3(1., .1, .08), uBkC[i].rgb, .5) * exp(-d * d / (w * w)) * (.025 / w) * fade * fade * 2.5;
  }
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  gMoon = normalize(vec3(-.4, .3, -1.));
  gDusk = normalize(vec3(-.7, 0., -.7));
  gCity = normalize(vec3(.8, 0., -.6));
  gNight = uNight;
  gStorm = 0.;
  gSnake = .35 + .4 * uTight;
  gWindDir = vec2(.6, .8);
  gWindOff = uTime * 2.;
  gLaser = .4 + .6 * uTight;
  gBeat = uBeat;

  // ---- the camera rolls with the peloton (along -z), beside it
  vec3 ro = vec3(uCam.x + uSway * .4, uCam.y, -uTravel);
  vec3 fwd = vec3(sin(uCam.z), uCam.w, -cos(uCam.z));
  uv += flightShake() * .5;
  float focal = flightFocal(1.5);
  vec3 rd = lookAt(ro, ro + fwd) * normalize(vec3(uv, focal));
  gPix = 1. / (uRes.y * focal);

  float tG = rd.y < -1e-5 ? -ro.y / rd.y : 1e5;
  float tHit = tG < 3000. ? tG : 1e4;
  vec3 col;
  if (tG < 3000.) {
    vec3 p = ro + rd * tG;
    vec3 alb = playaAlbedo(p, rd, tG);
    vec3 n = gGroundN;
    vec3 lit = skyLight() * (.55 + .45 * n.y) + vec3(.62, .7, .95) * 1.1 * gNight * max(dot(n, gMoon), 0.);
    // the riders' light on the crust
    for (int i = 0; i < ${NB}; i++) {
      vec3 bp = vec3(uBk[i].x, .5, ro.z + uBk[i].y);
      vec3 v = bp - p;
      float d2 = dot(v, v);
      lit += uBkC[i].rgb * .5 * max(dot(n, v) * inversesqrt(d2), 0.) / (1. + d2 * .8);
    }
    col = alb * lit;
    col = mix(col, playaHaze(rd), 1. - exp(-tG * .0025));
  } else {
    col = playaSky(rd);
  }
  float tBike;
  vec4 bk = ridersO(ro, rd, tHit, tBike);
  col += trails(ro, rd, min(tHit, tBike));
  col = mix(col, uBase * .12, bk.a) + bk.rgb;
  gl_FragColor = vec4(hdrOut(col), 1.);
}
`,
});

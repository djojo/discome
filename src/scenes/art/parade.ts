import * as THREE from "three";
import { defineShaderScene } from "../shader/defineShaderScene";
import { paletteParam } from "../palettes";
import { num } from "../utils";
import { ART_LIB } from "./lib.glsl";
import { wantCloudNoise } from "./cloudnoise";
import { PLAYA_GLSL } from "./playa.glsl";
import { FIRE_GLSL } from "./fire.glsl";
import { Embers, emberUniforms, Jet } from "./tanit";
import { ArtCars, BALEINE, CAR_COLORS, CAR_HEIGHT, CAR_JETS, CAR_LEN, GALION, LOTUS, LUNE, MEDUSE, type V3 } from "./artcars";

/** The cars, in the order they come; the flame cannons (car, cannon): the whale's blowhole, the galleon's masts. */
const ORDER = [LUNE, BALEINE, LOTUS, MEDUSE, GALION];
const NCAR = ORDER.length;
const JETS: [number, number][] = [
  [1, 0],
  [4, 0],
  [4, 1],
  [4, 2],
];
const NJ = JETS.length;
/** How fast the parade goes (m/s). */
const SPEED = 2.2;

/**
 * The camera's places, in the parade's own frame (x across, y up, z along it: the first car at 0, the others behind it,
 * every ~18 m; it goes toward -z). still: the camera stands on the playa and the parade passes it.
 */
type Shot = { cam: V3; look: V3; lens: number; still?: boolean };
const WIDE: Shot[] = [
  // along the parade: the cars one behind the other, going away
  { cam: [-11, 1.8, -12], look: [0, 3.2, 28], lens: 1.35 },
  // up high, behind and beside it, looking along it
  { cam: [18, 14, 62], look: [0, 1.5, 22], lens: 1.3 },
  // standing in its way, the cars coming at us and passing
  { cam: [-5.5, 1, -26], look: [-1.2, 3.4, 0], lens: 1.35, still: true },
  // at the level of the wheels beside the whale, looking up
  { cam: [13, 0.7, 14], look: [0, 3.6, 4], lens: 1.45 },
  // from behind, up, the line going away
  { cam: [-7, 9, 96], look: [0, 3, 50], lens: 1.4 },
  // out on the side, wide
  { cam: [-28, 3, 40], look: [0, 3.5, 34], lens: 1.3 },
];
/** Close on one car (its own place added; heights scaled by the car's). */
const CLOSE: Shot[] = [
  { cam: [8, 0.8, 2], look: [0, 0.5, 0], lens: 1.5 },
  { cam: [-6.5, 1.5, -9], look: [0, 0.45, 0], lens: 1.45 },
  { cam: [4.8, 0.5, -2], look: [0, 0.72, 1], lens: 1.3 },
  { cam: [-7.5, 1.2, -16], look: [-1, 0.5, 0], lens: 1.5, still: true },
];

type State = {
  seed: number;
  travel: number;
  phrase: number;
  shot: Shot;
  car: number;
  cam: number[];
  look: number[];
  lens: number;
  gcam: number[];
  glook: number[];
  glens: number;
  still: number[];
  build: number;
  on: number[];
  open: number;
  kickT: number;
  flash: number;
  hue: number;
  beats: number;
  jets: Jet[];
  embers: Embers;
  view: { pos: THREE.Vector3; target: THREE.Vector3; focal: number };
};
const states = new WeakMap<object, State>();
const overlays = new WeakMap<object, ArtCars>();
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/**
 * Le Défilé: a parade of art cars of our own design, made only of light (art/artcars.ts) — the moon of Tanit, a whale
 * of glowing ribs, a lotus, a jellyfish, a galleon with sails of LEDs — going slowly through the night of the playa,
 * plumes of dust lit in their colours behind them, pools of their light on the crust. Their LEDs chase and run on the
 * kick, the colours glide on the hats; on the drop everything flashes and the flame cannons fire (the whale's blowhole,
 * the galleon's mast tops). Two plans: the parade from afar (beside it at the level of the wheels, standing in its way,
 * up high), and « Les Art Cars », close on one of them, the cars lighting up one by one through the build.
 */
export const parade = defineShaderScene({
  id: "tanit-parade",
  name: "Le Défilé",
  energy: "intense",
  hdr: true,
  renderScale: 0.75,
  description:
    "Un défilé d'art cars de notre dessin, faites seulement de lumière : la lune de Tanit, une baleine de côtes lumineuses, un lotus qui s'ouvre, une méduse qui bat, un galion aux voiles de LED. Elles avancent lentement dans la nuit de la playa, des panaches de poussière colorés derrière elles ; les LED courent sur le kick, les couleurs glissent sur les charleys, tout flashe au drop et les canons à flammes crachent.",
  params: [
    paletteParam("tanitNuit"),
    {
      type: "select",
      key: "shot",
      label: "Plan",
      options: [
        { value: "defile", label: "Le défilé" },
        { value: "artcars", label: "Les art cars, de près" },
      ],
      default: "defile",
    },
    { type: "range", key: "night", label: "Nuit", min: 0, max: 1, step: 0.05, default: 1 },
  ],
  uniforms: () => ({
    ...wantCloudNoise(),
    ...emberUniforms(),
    uNight: { value: 1 },
    uTrav: { value: 0 },
    uCam: { value: new THREE.Vector3() },
    uLook: { value: new THREE.Vector3() },
    uLens: { value: 1.4 },
    uCarP: { value: Array.from({ length: NCAR }, () => new THREE.Vector4()) },
    uCarC: { value: ORDER.map((k) => new THREE.Vector3(...CAR_COLORS[k][0])) },
    uFlashS: { value: 0 },
    uJet: { value: Array.from({ length: NJ }, () => new THREE.Vector4(0, 0, 0, 99)) },
    uJetOn: { value: Array.from({ length: NJ }, () => new THREE.Vector2(0.3, 6)) },
    uJetL: { value: Array.from({ length: NJ }, () => 0) },
  }),
  overlay: (u) => {
    const cars = new ArtCars(ORDER, u);
    overlays.set(u, cars);
    return { object: cars.object, dispose: () => cars.dispose() };
  },
  update(u, f, p, dt, ctx) {
    const plan = p.shot === "artcars" ? "artcars" : "defile";
    let s = states.get(u);
    if (!s || s.seed !== u.uSeed.value) {
      states.set(
        u,
        (s = {
          seed: u.uSeed.value as number,
          travel: 0,
          phrase: -1,
          shot: WIDE[0],
          car: 0,
          cam: [0, 0, 0],
          look: [0, 0, 0],
          lens: 1.4,
          gcam: [0, 0, 0],
          glook: [0, 0, 0],
          glens: 1.4,
          still: [0, 0],
          build: 0,
          on: ORDER.map(() => 0.5),
          open: 0.2,
          kickT: 9,
          flash: 0,
          hue: 0,
          beats: 0,
          jets: JETS.map(() => new Jet()),
          embers: new Embers(),
          view: { pos: new THREE.Vector3(), target: new THREE.Vector3(), focal: 1.4 },
        }),
      );
    }
    const t = ctx.time;
    u.uNight.value = num(p.night, 1);
    const buildGoal = f.section === "build" ? f.buildProgress : f.section === "drop" ? 1 : 0;
    s.build += (buildGoal - s.build) * (1 - Math.exp(-dt * 1.5));
    s.travel += SPEED * dt;
    u.uTrav.value = s.travel;

    // ---- the cars: in a line, weaving a little, closing up through the build of « Les Art Cars »
    const gap = plan === "artcars" ? 22 - 6 * s.build : 18;
    const pos = ORDER.map((_, i) => ({ x: 1.1 * Math.sin(t * 0.05 + i * 1.9), z: i * gap + 1.2 * Math.sin(t * 0.07 + i) }));
    // how lit: « Les Art Cars » light up one after another through the build
    ORDER.forEach((_, i) => {
      const goal =
        f.section === "drop"
          ? 1
          : plan === "artcars"
            ? f.section === "build"
              ? 0.15 + 0.85 * Math.min(1, Math.max(0, (s!.build - i * 0.14) / 0.25))
              : 0.6
            : 0.75 + 0.25 * s!.build;
      s!.on[i] += (goal - s!.on[i]) * (1 - Math.exp(-dt * 3));
    });
    // the lotus opens through the build; the jellyfish beats slowly, and on the kick
    s.open += ((f.section === "drop" ? 1 : f.section === "build" ? 0.2 + 0.8 * s.build : 0.2 + 0.08 * Math.sin(t * 0.3)) - s.open) * (1 - Math.exp(-dt * 1.2));
    s.kickT = f.beat ? 0 : s.kickT + dt;
    const pulse = Math.max(0.55 * (0.5 + 0.5 * Math.sin(t * 1.4)), Math.exp(-s.kickT * 3.5));
    s.flash = f.drop ? 1 : Math.max(s.flash * Math.exp(-dt * 1.4), f.section === "drop" && f.beat ? 0.35 : 0);
    s.hue += dt * (0.2 + 3 * f.onsetPulse);
    const cars = overlays.get(u);
    const cp = u.uCarP.value as THREE.Vector4[];
    ORDER.forEach((k, i) => {
      const heading = 0.08 * Math.cos(t * 0.05 + i * 1.9);
      cp[i].set(pos[i].x, pos[i].z, CAR_HEIGHT[k], s!.on[i]);
      cars?.place(i, pos[i].x, pos[i].z, heading, s!.on[i]);
      cars?.motion(i, s!.open, pulse);
    });
    if (cars) {
      cars.uniforms.uKickT.value = s.kickT;
      cars.uniforms.uFlash.value = s.flash;
      cars.uniforms.uChase.value = 4 + 8 * s.build;
      cars.uniforms.uHue.value = s.hue;
    }
    u.uFlashS.value = s.flash;

    // ---- the flame cannons: all on the drop; in a drop one after another on the kick; now and then otherwise
    if (f.beat) s.beats++;
    const fireOne = f.beat && (f.section === "drop" ? true : f.section === "build" ? s.build > 0.6 && s.beats % 2 === 0 : s.beats % 8 === 0);
    const jet = u.uJet.value as THREE.Vector4[];
    const jon = u.uJetOn.value as THREE.Vector2[];
    const jl = u.uJetL.value as number[];
    s.jets.forEach((j, n) => {
      const [ci, k] = JETS[n];
      const h = ci === 1 ? 6 : 9;
      if (f.drop) j.fire(0.9, h * 1.4);
      else if (fireOne && n === s!.beats % NJ) j.fire(0.25 + 0.15 * Math.random(), h);
      j.step(dt);
      const w = cars ? cars.world(ci, CAR_JETS[ORDER[ci]][k]) : ([0, 0, 0] as V3);
      // (the shader's frame: the playa itself, the parade gone `travel` metres along it)
      const z = w[2] - s!.travel;
      jet[n].set(w[0], w[1], z, j.age);
      jon[n].set(j.on, j.h);
      jl[n] = j.light * s!.on[ci];
      if (j.age < 0.02 + dt) s!.embers.spawn(w[0], w[1] + j.h * 0.5, z, f.drop ? 6 : 3, 0.6, 3);
    });
    s.embers.step(u, dt, 0.6, 0.3);

    // ---- the camera: a new place on every phrase (cut on the drop), gliding; standing on the playa for the « still »
    // shots, the parade passing it
    const phrase = f.bpm > 0 ? Math.floor(f.bar / 8) : Math.floor(t / 16);
    const choose = () => {
      s!.car = Math.floor(Math.random() * NCAR);
      s!.shot = plan === "artcars" ? pick(CLOSE) : pick(WIDE);
      s!.still = [0, 0];
    };
    if (phrase !== s.phrase || f.camCut || s.phrase < 0) {
      const first = s.phrase < 0;
      s.phrase = phrase;
      choose();
      if (f.camCut || first) s.lens = -1;
    }
    if (s.shot.still) s.still[0] += SPEED * dt;
    const sh = s.shot;
    if (plan === "artcars") {
      const H = CAR_HEIGHT[ORDER[s.car]];
      const at = s.shot.still ? { x: 0, z: s.car * gap } : pos[s.car];
      // (farther and higher for the tall ones)
      const far = 0.6 + 0.08 * H;
      s.gcam = [at.x + sh.cam[0] * far, sh.cam[1] * (0.6 + 0.1 * H), at.z + sh.cam[2] * far + s.still[0]];
      s.glook = [at.x + sh.look[0], (sh.look[1] + 0.05) * H, at.z + sh.look[2] + s.still[0]];
    } else {
      s.gcam = [sh.cam[0], sh.cam[1], sh.cam[2] + s.still[0]];
      s.glook = [sh.look[0], sh.look[1], sh.look[2] + s.still[0]];
    }
    s.glens = sh.lens;
    // the « still » camera, the whole parade past it: another place
    if (sh.still && s.still[0] > (plan === "artcars" ? 30 : 100)) choose();
    if (s.lens < 0) {
      s.cam = [...s.gcam];
      s.look = [...s.glook];
      s.lens = s.glens;
    }
    const e = 1 - Math.exp(-dt * 0.6);
    for (let k = 0; k < 3; k++) {
      s.cam[k] += (s.gcam[k] - s.cam[k]) * (sh.still ? 1 - Math.exp(-dt * 2) : e);
      s.look[k] += (s.glook[k] - s.look[k]) * (sh.still ? 1 - Math.exp(-dt * 2) : e);
    }
    s.lens += (s.glens - s.lens) * e;
    (u.uCam.value as THREE.Vector3).fromArray(s.cam);
    (u.uLook.value as THREE.Vector3).fromArray(s.look);
    u.uLens.value = s.lens;
    s.view.pos.fromArray(s.cam);
    s.view.target.fromArray(s.look);
    s.view.focal = s.lens;
    ctx.view = s.view;
  },
  fragment: /* glsl */ `
uniform float uNight;
uniform float uTrav;
uniform vec3 uCam;
uniform vec3 uLook;
uniform float uLens;
uniform vec4 uCarP[${NCAR}];
uniform vec3 uCarC[${NCAR}];
uniform float uFlashS;
uniform vec4 uJet[${NJ}];
uniform vec2 uJetOn[${NJ}];
uniform float uJetL[${NJ}];
const float CAR_LEN[${NCAR}] = float[${NCAR}](${ORDER.map((k) => CAR_LEN[k].toFixed(1)).join(", ")});
${ART_LIB}
${PLAYA_GLSL}
${FIRE_GLSL}

/** A light's reach: 1 / (1 + d²/r²), gone by 3 r. */
float reachOf(float d2, float r) { float w = max(1. - d2 / (9. * r * r), 0.); return w * w / (1. + d2 / (r * r)); }

/** The cars' light on the crust at p (normal n): three lamps along each, in its colour; the fire of the cannons. */
vec3 carPools(vec3 p, vec3 n) {
  vec3 c = vec3(0.);
  for (int i = 0; i < ${NCAR}; i++) {
    vec4 P = uCarP[i];
    if (P.w <= .01) continue;
    float L = CAR_LEN[i];
    vec3 k = uCarC[i] * P.w * (.9 + .3 * uBeat + 1.5 * uFlashS);
    for (int j = -1; j <= 1; j++) {
      vec3 lp = vec3(P.x, 1., P.y - uTrav + float(j) * L * .35);
      vec3 v = lp - p;
      float d2 = dot(v, v);
      c += k * reachOf(d2, 4.) * max(dot(n, v) * inversesqrt(d2 + 1e-4), 0.) * 1.6;
    }
  }
  for (int j = 0; j < ${NJ}; j++) {
    float l = uJetL[j];
    if (l <= .01) continue;
    vec3 v = uJet[j].xyz + vec3(0., uJetOn[j].y * .4, 0.) - p;
    float d2 = dot(v, v);
    c += vec3(1., .5, .15) * l * reachOf(d2, 9.) * max(dot(n, v) * inversesqrt(d2), 0.) * 3.;
  }
  return c;
}

/**
 * The dust each car raises behind it, lit in its colour: a tube of dust trailing from its back, growing and thinning
 * as it goes, integrated across the ray (its closest pass to the tube's axis), ragged by the drifting dust.
 */
vec3 plumes(vec3 ro, vec3 rd, float tmax) {
  vec3 col = vec3(0.);
  const float LP = 15.;
  vec3 D = normalize(vec3(.18, .1, 1.));
  for (int i = 0; i < ${NCAR}; i++) {
    vec4 P = uCarP[i];
    if (P.w <= .01) continue;
    vec3 A = vec3(P.x, .5, P.y - uTrav + CAR_LEN[i] * .45);
    vec3 w0 = ro - A;
    float b = dot(rd, D), d = dot(rd, w0), e = dot(D, w0);
    float den = max(1. - b * b, 1e-3);
    float u = clamp((e - b * d) / den, 0., LP);
    vec3 q = A + D * u;
    float t = dot(q - ro, rd);
    if (t < .2 || t > tmax) continue;
    float dm2 = dot(ro + rd * t - q, ro + rd * t - q);
    float sg = .7 + .22 * u;
    float dens = (1. - u / LP) * (1. - u / LP) * smoothstep(0., 1.5, u);
    float through = sg * 1.77 / max(sqrt(den), .25);
    vec3 wq = q + vec3(uTime * .6, 0., uTime * .3 + uTrav);
    float rag = smoothstep(.3, .8, textureLod(uCloudTex, wq * vec3(.09, .14, .09), 0.).r) * 2.2;
    // (fading out as it comes up to the lens)
    float glow = exp(-dm2 / (sg * sg)) * dens * through * rag * smoothstep(3., 10., t);
    col += (uCarC[i] * P.w * exp(-u / 6.) * (1. + 1.2 * uFlashS) + vec3(.03, .035, .05) * gNight) * glow * .13;
  }
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  gMoon = normalize(vec3(-.4, .32, -1.));
  gDusk = normalize(vec3(-.7, 0., -.7));
  gCity = normalize(vec3(.8, 0., -.6));
  gNight = uNight;
  gStorm = 0.;
  gSnake = .35;
  gWindDir = vec2(.6, .8);
  gWindOff = uTime * 1.5;
  gLaser = .5 + .5 * uFlashS;
  gBeat = uBeat;

  // ---- the camera, in the playa's frame (the parade has gone uTrav metres along it, toward -z)
  vec3 ro = uCam - vec3(0., 0., uTrav);
  vec3 rd = lookAt(ro, uLook - vec3(0., 0., uTrav)) * normalize(vec3(uv, uLens));
  gPix = 1. / (uRes.y * uLens);

  float tG = rd.y < -1e-5 ? -ro.y / rd.y : 1e5;
  float tHit = tG < 3000. ? tG : 1e4;
  vec3 col;
  if (tG < 3000.) {
    vec3 p = ro + rd * tG;
    vec3 alb = playaAlbedo(p, rd, tG);
    vec3 n = gGroundN;
    vec3 lit = skyLight() * (.55 + .45 * n.y) + vec3(.62, .7, .95) * 1.1 * gNight * max(dot(n, gMoon), 0.);
    lit += carPools(p, n);
    col = alb * lit;
    col = mix(col, playaHaze(rd), 1. - exp(-tG * .0025));
  } else {
    col = playaSky(rd);
  }
  col += plumes(ro, rd, tHit);
  for (int j = 0; j < ${NJ}; j++) {
    vec4 fj = flameJet(ro, rd, uJet[j].xyz, uJet[j].w, uJetOn[j].x, uJetOn[j].y, float(j) * 6.1, tHit);
    col = col * fj.a + fj.rgb;
  }
  col += embersO(ro, rd, tHit);
  gl_FragColor = vec4(hdrOut(col), 1.);
}
`,
});

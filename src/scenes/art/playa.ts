import * as THREE from "three";
import { defineShaderScene } from "../shader/defineShaderScene";
import { paletteParam } from "../palettes";
import { num } from "../utils";
import { ART_LIB } from "./lib.glsl";
import { FLIGHT_GLSL, flightParams, flightView, type FlightView } from "./flight";
import { wantCloudNoise } from "./cloudnoise";
import { PLAYA_GLSL } from "./playa.glsl";
import { FIRE_GLSL } from "./fire.glsl";
import { Embers, emberUniforms, Jet, Wind } from "./tanit";
import { DustFigures } from "./dust/figures";
import { GEAR, riderPose, wheelCentres } from "./dust/rider";
import { ArtCars, CAR_COLORS, CAR_JETS, GALION } from "./artcars";

/**
 * Bikes crossing at once, flame cannons on the art car (the galleon's three masts), dust devils, vehicles out of the
 * storm, point lights (the bikes', the cannons' fire, the galleon's glow).
 */
const NB = 5;
const NJ = 3;
const ND = 3;
const NC = 2;
const NL = NB + 2;

/** The LED colours of the bikes and the far art (linear light). */
const LED: [number, number, number][] = [
  [1, 0.22, 0.6],
  [0.22, 0.85, 1],
  [0.55, 1, 0.3],
  [1, 0.58, 0.18],
  [0.66, 0.36, 1],
  [1, 0.85, 0.6],
];

type Bike = { x: number; z: number; dir: number; speed: number; c: number; f: number; on: number; phase: number; crank: number; hair: boolean };
type Devil = { x: number; z: number; h: number; life: number; age: number };
type Car = { x: number; z: number; h: number; speed: number; on: number };
type State = {
  wind: Wind;
  embers: Embers;
  jets: Jet[];
  bikes: Bike[];
  devils: Devil[];
  cars: Car[];
  /** the art car with the flame cannons: its side, how far off to that side, its distance ahead (and their goals) */
  carSide: number;
  carDist: number;
  carAhead: number;
  carDistGoal: number;
  carAheadGoal: number;
  night: number;
  storm: number;
  beats: number;
  dropT: number;
  phrase: number;
  phraseT: number;
  alt: number;
  altGoal: number;
  pitch: number;
  pitchGoal: number;
  yaw: number;
  yawGoal: number;
  seen: number;
};
const states = new WeakMap<object, State>();
/** The riders of dust (over the shader), and the camera they are drawn with. */
const dusts = new WeakMap<object, { figs: DustFigures; car: ArtCars; view: FlightView; ro: THREE.Vector3; fwd: THREE.Vector3 }>();

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function newState(night: number): State {
  return {
    wind: new Wind(),
    embers: new Embers(),
    jets: Array.from({ length: NJ }, () => new Jet()),
    bikes: Array.from({ length: NB }, () => ({ x: 0, z: 0, dir: 0, speed: 0, c: 0, f: 1, on: 0, phase: 0, crank: 0, hair: false })),
    devils: Array.from({ length: ND }, () => ({ x: 0, z: 0, h: 0, life: 0, age: 99 })),
    cars: Array.from({ length: NC }, () => ({ x: 0, z: 0, h: 0, speed: 0, on: 0 })),
    carSide: Math.random() < 0.5 ? -1 : 1,
    carDist: 30,
    carAhead: 70,
    carDistGoal: rnd(18, 36),
    carAheadGoal: rnd(45, 85),
    night,
    storm: 0,
    beats: 0,
    dropT: 99,
    phrase: -1,
    phraseT: 0,
    alt: 1.6,
    altGoal: 1.6,
    pitch: 0,
    pitchGoal: 0,
    yaw: 0,
    yawGoal: 0,
    seen: 0,
  };
}

/** A new bike (or a little group of them) crossing ahead, from one side to the other. */
function launchBike(b: Bike, cx: number, cz: number, yaw: number) {
  const side = Math.random() < 0.5 ? -1 : 1;
  const ahead = rnd(14, 50);
  // ahead along the way the camera looks
  const fx = Math.sin(yaw), fz = -Math.cos(yaw);
  b.x = cx + fx * ahead - fz * side * rnd(16, 24);
  b.z = cz + fz * ahead + fx * side * rnd(16, 24);
  b.dir = Math.atan2(fz * side, fx * side) + rnd(-0.35, 0.35);
  b.speed = rnd(3, 5.5);
  b.c = Math.floor(Math.random() * LED.length);
  b.f = Math.floor(Math.random() * LED.length);
  b.on = 0;
  b.hair = Math.random() < 0.3;
}

/**
 * La Playa: a slow flight just above the dry lake bed of the desert, its crust cracked into plates, at dusk and then
 * through the night. The sky's dusty rose fades into navy, the Milky Way and Tanit's crescent come out; the city's
 * thousands of lights line the horizon under the ranges, its lasers sweep the sky. Dust snakes along the ground, dust
 * devils twist far off, bikes lit like jewels cross ahead, rings of light stand far out on the playa, an art car shoots
 * its flames on the kick. Through the build the wind rises; on the drop the storm: a whiteout of dust, out of which
 * come the headlights of vehicles. Then it clears and the stars come back.
 */
export const playa = defineShaderScene({
  id: "tanit-playa",
  name: "La Playa",
  energy: "calm",
  hdr: true,
  renderScale: 0.75,
  flight: { cruise: 3, pump: 0.1, roll: false },
  dof: () => ({ focus: 30, amount: 0.003 }),
  description:
    "Un vol lent au ras de la playa craquelée, du crépuscule rose à la nuit : la Voie lactée et le croissant de Tanit, la ville et ses lasers sur l'horizon, des tourbillons de poussière, des vélos lumineux qui traversent, une art car qui crache ses flammes au kick. À la montée le vent se lève ; au drop, la tempête de poussière, d'où surgissent des phares.",
  params: [
    paletteParam("tanitNuit"),
    { type: "range", key: "night", label: "Nuit", min: 0, max: 1, step: 0.05, default: 0.2 },
    ...flightParams(),
  ],
  uniforms: () => ({
    ...wantCloudNoise(),
    ...emberUniforms(),
    uNight: { value: 0.2 },
    uStorm: { value: 0 },
    uSnake: { value: 0.5 },
    uLaser: { value: 0 },
    uWind: { value: new THREE.Vector3(1, 0, 0) },
    uMoonDir: { value: new THREE.Vector3(-0.3, 0.2, -1) },
    uDuskDir: { value: new THREE.Vector3(-0.5, 0, -0.87) },
    uCityDir: { value: new THREE.Vector3(0.5, 0, -0.85) },
    uAlt: { value: 1.6 },
    uPitch: { value: 0 },
    uYaw: { value: 0 },
    uBike: { value: Array.from({ length: NB }, () => new THREE.Vector4()) },
    uBikeC: { value: Array.from({ length: NB }, () => new THREE.Vector4()) },
    uBikeF: { value: Array.from({ length: NB }, () => new THREE.Vector3()) },
    uJet: { value: Array.from({ length: NJ }, () => new THREE.Vector4(0, 0, 0, 99)) },
    uJetOn: { value: Array.from({ length: NJ }, () => new THREE.Vector2(0.3, 6)) },
    uDevil: { value: Array.from({ length: ND }, () => new THREE.Vector4()) },
    uCar: { value: Array.from({ length: NC }, () => new THREE.Vector4()) },
    uPL: { value: Array.from({ length: NL }, () => new THREE.Vector4(0, -100, 0, 1)) },
    uPLC: { value: Array.from({ length: NL }, () => new THREE.Vector3()) },
  }),
  overlay: (u) => {
    const figs = new DustFigures(NB, 3000, u, { gain: 1, spacing: 0.024, skirt: false });
    // pale dust: the colours of the LEDs on it
    figs.uniforms.uPale.value = 0.75;
    // the art car: the galleon of the parade (art/artcars.ts), its flame cannons on its mast tops
    const car = new ArtCars([GALION], u);
    dusts.set(u, { figs, car, view: { pos: new THREE.Vector3(), target: new THREE.Vector3(), focal: 1.5, roll: 0 }, ro: new THREE.Vector3(), fwd: new THREE.Vector3() });
    const group = new THREE.Group();
    group.add(car.object, figs.object);
    return {
      object: group,
      dispose: () => {
        figs.dispose();
        car.dispose();
      },
    };
  },
  update(u, f, p, dt, ctx) {
    const now = performance.now() / 1000;
    let s = states.get(u);
    // back on screen after a while: another dusk
    if (!s || now - s.seen > 30) states.set(u, (s = newState(num(p.night, 0.2) + Math.random() * 0.25)));
    s.seen = now;
    const bar = f.bpm > 0 ? 240 / f.bpm : 2;
    const travel = ctx.flight?.travel ?? 0;
    const camZ = -travel;

    // ---- the night falls over a minute and a half, and stays (never lighter than the plan's own night)
    s.night = Math.max(num(p.night, 0.2), Math.min(1, s.night + dt / 90));
    u.uNight.value = s.night * s.night * (3 - 2 * s.night);

    // ---- the storm: it rises on the drop within a bar, holds through it, clears over eight bars after
    if (f.drop) s.dropT = 0;
    s.dropT += dt;
    const stormGoal = f.section === "drop" || s.dropT < bar * 2 ? 1 : 0;
    const rate = stormGoal > s.storm ? (f.safeFlash ? 0.6 : 1.2) / bar : 1 / (bar * 8);
    s.storm = stormGoal > s.storm ? Math.min(1, s.storm + rate * dt) : Math.max(0, s.storm - rate * dt);
    u.uStorm.value = s.storm * s.storm * (3 - 2 * s.storm);
    const build = f.section === "build" ? f.buildProgress : 0;
    u.uSnake.value = 0.45 + 1.1 * build + 0.3 * s.storm;
    u.uLaser.value = (u.uNight.value as number) * (0.35 + 0.65 * Math.max(build, f.section === "drop" ? 1 : 0));

    // ---- the wind
    s.wind.step(dt, ctx.time, Math.max(s.storm, 0.25 * build));
    (u.uWind.value as THREE.Vector3).set(s.wind.dirX, s.wind.dirZ, s.wind.off);

    // ---- the framing: a new height, tilt and heading on every phrase (every 16 s without a tempo)
    s.phraseT += dt;
    const phrase = f.bpm > 0 ? Math.floor(f.bar / 8) : Math.floor(ctx.time / 16);
    if (phrase !== s.phrase) {
      s.phrase = phrase;
      const k = Math.random();
      // skimming the crust / standing height / looking up at the stars / up high over the playa
      const [alt, pitch] = k < 0.3 ? [rnd(0.5, 0.8), rnd(-0.06, -0.02)] : k < 0.6 ? [rnd(1.4, 1.9), rnd(-0.04, 0.02)] : k < 0.85 ? [rnd(1.2, 1.7), rnd(0.12, 0.22)] : [rnd(3.5, 5), rnd(-0.16, -0.1)];
      s.altGoal = alt;
      s.pitchGoal = pitch;
      s.yawGoal = rnd(-0.55, 0.55);
      // the art car drifts closer or farther, now and then over to the other side
      s.carDistGoal = rnd(16, 38);
      s.carAheadGoal = rnd(40, 85);
      if (Math.random() < 0.25) s.carSide = -s.carSide;
    }
    const storming = s.storm > 0.3;
    const ease = 1 - Math.exp(-dt * 0.35);
    s.alt += ((storming ? 1.3 : s.altGoal) - s.alt) * ease;
    s.pitch += ((storming ? -0.02 : s.pitchGoal) - s.pitch) * ease;
    s.yaw += ((storming ? 0 : s.yawGoal) - s.yaw) * (1 - Math.exp(-dt * 0.15));
    u.uAlt.value = s.alt;
    u.uPitch.value = s.pitch;
    u.uYaw.value = s.yaw;
    const camX = 0;

    // ---- the bikes crossing ahead
    s.bikes.forEach((b, i) => {
      const gone = b.speed <= 0 || Math.hypot(b.x - camX, b.z - camZ) > 70 || b.z - camZ > 4;
      if (gone) {
        b.on = Math.max(0, b.on - dt * 2);
        if (b.on <= 0 && Math.random() < dt * 0.4) launchBike(b, camX, camZ, s!.yaw);
      } else b.on = Math.min(1, b.on + dt * 0.8);
      b.x += Math.sin(b.dir) * b.speed * dt;
      b.z -= Math.cos(b.dir) * b.speed * dt;
      b.phase += b.speed * dt * 0.6;
      b.crank += (b.speed * dt) / 0.34 / GEAR;
      const c = LED[b.c], fc = LED[b.f];
      (u.uBike.value as THREE.Vector4[])[i].set(b.x, b.z, b.dir, b.phase);
      (u.uBikeC.value as THREE.Vector4[])[i].set(c[0], c[1], c[2], b.on * (0.8 + 0.4 * f.onsetPulse));
      (u.uBikeF.value as THREE.Vector3[])[i].set(fc[0], fc[1], fc[2]);
      (u.uPL.value as THREE.Vector4[])[i].set(b.x, 0.5, b.z, 1.8);
      (u.uPLC.value as THREE.Vector3[])[i].set(c[0] * b.on * 0.5, c[1] * b.on * 0.5, c[2] * b.on * 0.5);
    });

    // ---- the art car and its flame cannons: it keeps pace ahead, off to one side; in the storm it comes close, its
    // fire lighting the dust from inside
    const ce = 1 - Math.exp(-dt * (storming ? 0.5 : 0.08));
    s.carDist += (s.carSide * (storming ? 11 : s.carDistGoal) - s.carDist) * ce;
    s.carAhead += ((storming ? 22 : s.carAheadGoal) - s.carAhead) * ce;
    const carX = s.carDist, carZ = camZ - s.carAhead;
    // the galleon, its lights drowned in the storm (drawn in the camera's frame along the way: z less camZ)
    const dust = dusts.get(u);
    const carOn = 1 - 0.8 * (u.uStorm.value as number);
    // (turned three-quarters toward us: its sails one beside the other, not stacked behind its stern)
    let heading = Math.atan2(s.carAhead, -s.carDist);
    if (heading > Math.PI / 2) heading -= Math.PI;
    if (heading < -Math.PI / 2) heading += Math.PI;
    heading *= 0.75;
    if (dust) {
      dust.car.place(0, carX, carZ - camZ, heading, carOn);
      dust.car.motion(0, 0, 0);
      dust.car.uniforms.uKickT.value = f.beat ? 0 : (dust.car.uniforms.uKickT.value as number) + dt;
      dust.car.uniforms.uFlash.value = f.drop ? 1 : (dust.car.uniforms.uFlash.value as number) * Math.exp(-dt * 1.4);
      dust.car.uniforms.uChase.value = 4 + 6 * build;
      dust.car.uniforms.uHue.value = (dust.car.uniforms.uHue.value as number) + dt * (0.2 + 3 * f.onsetPulse);
    }
    if (f.beat) s.beats++;
    const fireAll = f.drop;
    const fireOne =
      f.beat &&
      (f.section === "drop"
        ? s.beats % 2 === 0
        : f.section === "build"
          ? f.buildProgress > 0.5 || s.beats % 2 === 0
          : s.beats % 8 === 0);
    s.jets.forEach((j, i) => {
      if (fireAll) j.fire(0.9, 14);
      else if (fireOne && (i === s!.beats % NJ || f.section === "drop")) j.fire(rnd(0.15, 0.35), rnd(5, 9));
      j.step(dt);
      const m = dust ? dust.car.world(0, CAR_JETS[GALION][i]) : CAR_JETS[GALION][i];
      const jx = dust ? m[0] : carX + m[0], jy = m[1], jz = dust ? m[2] + camZ : carZ + m[2];
      if (j.age < 0.02 + dt) s!.embers.spawn(jx, jy + j.h * 0.5, jz, fireAll ? 6 : 3, 0.6, 3);
      (u.uJet.value as THREE.Vector4[])[i].set(jx, jy, jz, j.age);
      (u.uJetOn.value as THREE.Vector2[])[i].set(j.on, j.h);
    });
    const fl = Math.max(...s.jets.map((j) => j.light));
    (u.uPL.value as THREE.Vector4[])[NB].set(carX, 12, carZ, 14);
    // the galleon's own glow on the crust
    const gc = CAR_COLORS[GALION][0];
    (u.uPL.value as THREE.Vector4[])[NB + 1].set(carX, 1.5, carZ, 6);
    (u.uPLC.value as THREE.Vector3[])[NB + 1].set(gc[0] * carOn * 0.6, gc[1] * carOn * 0.6, gc[2] * carOn * 0.6);
    (u.uPLC.value as THREE.Vector3[])[NB].set(fl * 3.4, fl * 1.3, fl * 0.25);
    s.embers.step(u, dt, s.wind.x, s.wind.z);

    // ---- the dust devils, far off, carried by the wind
    s.devils.forEach((d, i) => {
      d.age += dt;
      if (d.age > d.life || Math.hypot(d.x - camX, d.z - camZ) > 220 || d.z > camZ + 10) {
        if (Math.random() < dt * 0.1) {
          const a = s!.yaw + rnd(-0.7, 0.7), r = rnd(50, 150);
          Object.assign(d, { x: camX + Math.sin(a) * r, z: camZ - Math.cos(a) * r, h: rnd(14, 34), life: rnd(25, 60), age: 0 });
        } else d.age = d.life + 1;
      }
      d.x += s!.wind.x * 0.4 * dt;
      d.z += s!.wind.z * 0.4 * dt;
      const k = d.age > d.life ? 0 : Math.min(1, d.age / 6, (d.life - d.age) / 6);
      (u.uDevil.value as THREE.Vector4[])[i].set(d.x, d.z, d.h * (0.7 + 0.5 * build), k * (1 - s!.storm));
    });

    // ---- out of the storm, vehicles: their headlights first; one comes at us, another crosses ahead
    s.cars.forEach((c, i) => {
      const fx = Math.sin(c.h);
      const passed = c.z > camZ + 6 || Math.hypot(c.x - camX, c.z - camZ) > 95 || (i === 1 && (c.x - camX) * fx > 34);
      if (c.on <= 0 || passed) {
        if (storming && Math.random() < dt * 1.5) {
          const side = Math.random() < 0.5 ? -1 : 1;
          if (i === 0) Object.assign(c, { x: camX + side * rnd(6, 10), z: camZ - rnd(45, 70), h: Math.PI + side * rnd(0, 0.06), speed: rnd(6, 10), on: 1 });
          else Object.assign(c, { x: camX + side * 34, z: camZ - rnd(30, 45), h: -side * Math.PI * 0.5 + rnd(-0.15, 0.15), speed: rnd(7, 11), on: 1 });
        } else c.on = 0;
      }
      c.x += Math.sin(c.h) * c.speed * dt;
      c.z -= Math.cos(c.h) * c.speed * dt;
      (u.uCar.value as THREE.Vector4[])[i].set(c.x, c.z, c.on * Math.min(1, s!.storm * 1.5) * (0.85 + 0.3 * f.bass), c.h);
    });

    // ---- the riders of dust on the bikes (in the camera's frame along the way: z less camZ), lit by their wheels and
    // the art car's fire, outlined by the dusk and then the moon; the storm swallows them
    if (dust) {
      const figs = dust.figs;
      s.bikes.forEach((b, i) => {
        const on = b.on * (b.speed > 0 ? 1 : 0);
        if (on <= 0.01) {
          figs.pose(i, null);
          figs.light(i * 2, 0, 0, 0, 0, 0, 0, 0);
          figs.light(i * 2 + 1, 0, 0, 0, 0, 0, 0, 0);
          return;
        }
        const fw: [number, number, number] = [Math.sin(b.dir), 0, -Math.cos(b.dir)];
        const o: [number, number, number] = [b.x, 0, b.z - camZ];
        figs.pose(i, riderPose(o, fw, b.crank, b.hair, ctx.time + i * 3.1));
        const c = LED[b.c], fc = LED[b.f];
        const k = on * (0.8 + 0.4 * f.onsetPulse) * 2.4;
        wheelCentres(o, fw).forEach((w, j) => figs.light(i * 2 + j, w[0], w[1], w[2], 0.55, (c[0] * 0.7 + fc[0] * 0.3) * k, (c[1] * 0.7 + fc[1] * 0.3) * k, (c[2] * 0.7 + fc[2] * 0.3) * k));
      });
      figs.light(NB * 2, carX, 12, carZ - camZ, 10, fl * 1.1, fl * 0.42, fl * 0.08);
      figs.commit();
      const night = u.uNight.value as number;
      const pal1 = u.uPal1.value as THREE.Vector3;
      figs.uniforms.uMoonD.value.copy(u.uDuskDir.value as THREE.Vector3).setY(0.15).normalize().lerp((u.uMoonDir.value as THREE.Vector3).clone().normalize(), night).normalize();
      figs.uniforms.uMoonC.value.set(pal1.x * 0.35, pal1.y * 0.35, pal1.z * 0.35).lerp(new THREE.Vector3(0.1, 0.11, 0.18), night);
      figs.uniforms.uGain.value = 1 - 0.85 * (u.uStorm.value as number);
      figs.uniforms.uWindV.value.set(s.wind.x * 0.3, 0.1, s.wind.z * 0.3);
      figs.uniforms.uKickT.value = f.beat ? 0 : (figs.uniforms.uKickT.value as number) + dt;
      dust.ro.set((u.uSway.value as number) * 2, s.alt + (u.uDive.value as number) * 0.6, 0);
      dust.fwd.set(Math.sin(s.yaw), s.pitch, -Math.cos(s.yaw));
      ctx.view = flightView(u, dust.view, dust.ro, dust.fwd, 1.5, 1, (u.uBank.value as number) * 0.3);
    }
  },
  fragment: /* glsl */ `
uniform float uNight;
uniform float uStorm;
uniform float uSnake;
uniform float uLaser;
uniform vec3 uWind;
uniform vec3 uMoonDir;
uniform vec3 uDuskDir;
uniform vec3 uCityDir;
uniform float uAlt;
uniform float uPitch;
uniform float uYaw;
uniform vec4 uBike[${NB}];
uniform vec4 uBikeC[${NB}];
uniform vec3 uBikeF[${NB}];
uniform vec4 uJet[${NJ}];
uniform vec2 uJetOn[${NJ}];
uniform vec4 uDevil[${ND}];
uniform vec4 uCar[${NC}];
uniform vec4 uPL[${NL}];
uniform vec3 uPLC[${NL}];
${ART_LIB}
${FLIGHT_GLSL}
${PLAYA_GLSL}
${FIRE_GLSL}

// ---- the vehicles in the storm (x, z, on, heading): two headlights each at the front, dipped a little
vec3 carFwd(int k) { float h = uCar[k].w; return vec3(sin(h), 0., -cos(h)); }
vec3 lampPos(int i) {
  vec4 c = uCar[i / 2];
  vec3 f = carFwd(i / 2);
  return vec3(c.x, .95, c.y) + f * 2.3 + vec3(-f.z, 0., f.x) * (mod(float(i), 2.) < .5 ? -.75 : .75);
}
vec3 lampDir(int i) { return normalize(carFwd(i / 2) + vec3(0., -.06, 0.)); }
const vec3 LAMP_C = vec3(1., .9, .72);
/** A light's reach: falling as 1 / (1 + d²/r²), and gone by 3 r. */
float reach(float d2, float r) { float w = max(1. - d2 / (9. * r * r), 0.); return w * w / (1. + d2 / (r * r)); }

/** The light of the bikes, the fire and the headlights falling on the ground at p (normal n). */
vec3 groundLights(vec3 p, vec3 n) {
  vec3 c = vec3(0.);
  for (int i = 0; i < ${NL}; i++) {
    vec3 d = uPL[i].xyz - p;
    float r = uPL[i].w;
    float d2 = dot(d, d);
    c += uPLC[i] * max(dot(n, d) * inversesqrt(d2), 0.) * reach(d2, r);
  }
  for (int i = 0; i < ${NC * 2}; i++) {
    float on = uCar[i / 2].z;
    if (on <= 0.) continue;
    vec3 w = p - lampPos(i);
    float d = length(w);
    float cone = smoothstep(.9, .98, dot(w / d, lampDir(i)));
    c += LAMP_C * on * 14. * cone * max(-dot(n, w / d), 0.) / (1. + d * d * .25);
  }
  return c;
}

/** The light in the dust at p, toward the eye along rd: the sky's, the lights', the beams'. */
vec3 dustLight(vec3 p, vec3 rd) {
  vec3 c = skyLight();
  for (int i = 0; i < ${NL}; i++) {
    vec3 d = uPL[i].xyz - p;
    float r = uPL[i].w;
    c += uPLC[i] * .6 * reach(dot(d, d), r);
  }
  for (int i = 0; i < ${NC * 2}; i++) {
    float on = uCar[i / 2].z;
    if (on <= 0.) continue;
    vec3 w = p - lampPos(i);
    float d = length(w);
    vec3 wd = w / d;
    float cone = smoothstep(.9, .985, dot(wd, lampDir(i)));
    // the dust throws the light forward: brightest looking into the beam
    float g = .55, ct = dot(wd, -rd);
    float ph = (1. - g * g) / pow(1. + g * g - 2. * g * ct, 1.5);
    c += LAMP_C * on * 2.5 * cone * ph / (1. + d * d * .3);
  }
  return c;
}

/**
 * The snakes of dust along the ground, integrated exactly through their thin layer (no steps, no noise): the layer
 * thins as exp(-K y); the pattern over the playa is read at three points where the ray is lowest.
 */
vec4 snakesO(vec3 ro, vec3 rd, float tmax) {
  if (gSnake <= 0.) return vec4(0., 0., 0., 1.);
  const float TOP = 1.6;
  float t0 = 0., t1 = min(tmax, 220.);
  if (ro.y > TOP) {
    if (rd.y >= 0.) return vec4(0., 0., 0., 1.);
    t0 = (TOP - ro.y) / rd.y;
  } else if (rd.y > 0.) t1 = min(t1, (TOP - ro.y) / rd.y);
  if (t0 >= t1) return vec4(0., 0., 0., 1.);
  float ya = max(ro.y + rd.y * t0, 0.), yb = max(ro.y + rd.y * t1, 0.);
  float I = abs(rd.y) > 1e-4 ? (exp(-SNAKE_K * ya) - exp(-SNAKE_K * yb)) / (SNAKE_K * rd.y) : exp(-SNAKE_K * ya) * (t1 - t0);
  float sw = 0., sn = 0.;
  vec3 pm = ro + rd * t1;
  float wm = 0.;
  for (int i = 0; i < 3; i++) {
    float tt = mix(t0, t1, .4 + .28 * float(i));
    vec3 p = ro + rd * tt;
    float w = exp(-SNAKE_K * max(p.y, 0.));
    sn += w * snakeAt(p);
    sw += w;
    if (w > wm) { wm = w; pm = p; }
  }
  float tau = sn / max(sw, 1e-4) * max(I, 0.);
  float a = 1. - exp(-tau);
  vec3 alb = mix(uInk, uPal1, .35) * vec3(1., .92, .82);
  return vec4(alb * dustLight(pm, rd) * a, 1. - a);
}

/** The storm's dust in front of everything. rgb: its light, a: what shows through. */
vec4 stormO(vec3 ro, vec3 rd, float tmax) {
  if (gStorm <= .005) return vec4(0., 0., 0., 1.);
  float top = 70.;
  float t0 = 0., t1 = min(tmax, 110.);
  if (ro.y > top) {
    if (rd.y >= 0.) return vec4(0., 0., 0., 1.);
    t0 = (top - ro.y) / rd.y;
  }
  if (rd.y > 0.) t1 = min(t1, (top - ro.y) / rd.y);
  if (t0 >= t1) return vec4(0., 0., 0., 1.);
  vec3 alb = mix(uInk, uPal1, .35) * vec3(1., .88, .72);
  vec3 L = vec3(0.);
  float T = 1.;
  float t = t0 + (.3 + .12 * t0) * hash12(gl_FragCoord.xy);
  for (int i = 0; i < 36; i++) {
    float dt = .3 + .12 * t;
    vec3 p = ro + rd * t;
    float den = dustDensity(p);
    if (den > .002) {
      float a = 1. - exp(-den * dt);
      L += T * a * alb * dustLight(p, rd) * max(1.2 - 2.4 * den, .5);
      T *= 1. - a;
      if (T < .02) break;
    }
    t += dt;
    if (t > t1) break;
  }
  return vec4(L, T);
}

/** The dust devils: twisting columns of dust far off, lit by the dusk or the moon. */
vec4 devilsO(vec3 ro, vec3 rd, float tmax) {
  vec3 L = vec3(0.);
  float T = 1.;
  vec3 alb = mix(uInk, uPal1, .3) * vec3(1., .93, .84);
  for (int k = 0; k < ${ND}; k++) {
    vec4 dv = uDevil[k];
    if (dv.w <= .01) continue;
    float H = dv.z;
    float Rt = (.45 + .1 * H + .004 * H * H) * 1.5 + .12 * H + 1.5;
    vec2 oc = ro.xz - dv.xy;
    float A = dot(rd.xz, rd.xz);
    if (A < 1e-5) continue;
    float tc = -dot(oc, rd.xz) / A;
    float dmin = length(oc + rd.xz * tc);
    if (dmin > Rt) continue;
    float span = sqrt(Rt * Rt - dmin * dmin) / sqrt(A);
    float ta = max(tc - span, .1), tb = min(tc + span, tmax);
    if (abs(rd.y) > 1e-4) {
      float s0 = -ro.y / rd.y, s1 = (H - ro.y) / rd.y;
      ta = max(ta, min(s0, s1));
      tb = min(tb, max(s0, s1));
    }
    if (ta >= tb) continue;
    const int S = 8;
    float ds = (tb - ta) / float(S);
    float t = ta + ds * hash12(gl_FragCoord.xy + float(k));
    for (int i = 0; i < S; i++) {
      vec3 p = ro + rd * t;
      float y = p.y;
      // a column leaning and snaking, flaring toward its top, its dust wound round it in a helix
      vec2 ax = dv.xy + vec2(sin(y * .09 + uTime * .35 + dv.x), cos(y * .07 + uTime * .27 + dv.y)) * y * .12;
      vec2 q = p.xz - ax;
      float r = .45 + .1 * y + .004 * y * y;
      float d = length(q) / r;
      vec2 qr = rot(uTime * 2.2 - y * .9) * q / r;
      float n = textureLod(uCloudTex, vec3(qr.x * 1.1, y * .17 - uTime * .25, qr.y * 1.1) + float(k) * .3, 0.).r;
      float wall = exp(-pow(d - .8, 2.) * 4.) + .25 * exp(-d * d);
      float skirt = exp(-y * .9) * exp(-d * d * .2) * .9;
      float den = (wall * smoothstep(.3, .7, n) * 1.5 * smoothstep(0., .6, y) * (1. - smoothstep(.4 * H, H, y)) + skirt * n) * dv.w * .28;
      if (den > .002) {
        float a = 1. - exp(-den * ds);
        // the side facing the dusk is warm, the rest moonlit
        float lit = .5 + .5 * dot(normalize(q + 1e-4), gDusk.xz);
        vec3 lc = skyLight() * 1.1 + uPal1 * (1. - gNight) * lit * 1.3 + vec3(.6, .66, .9) * .3 * gNight * (.5 + .5 * lit);
        L += T * a * alb * lc;
        T *= 1. - a;
      }
      t += ds;
    }
  }
  return vec4(L, T);
}

/** Distance from p to the segment ab (2D). */
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.)); }

/**
 * The bikes: drawn in their own upright plane, wheels ringed with LEDs and spokes of light turning, the frame wound
 * with wire of another colour (the riders are dust, over it all: art/dust/rider.ts). rgb: their light; t: the nearest.
 */
vec4 bikesO(vec3 ro, vec3 rd, float tmax, out float tBike) {
  tBike = 1e5;
  vec3 L = vec3(0.);
  float occ = 0.;
  for (int i = 0; i < ${NB}; i++) {
    vec4 bk = uBike[i];
    float on = uBikeC[i].w;
    if (on <= .01) continue;
    vec3 fw = vec3(sin(bk.z), 0., -cos(bk.z));
    vec3 nr = vec3(-fw.z, 0., fw.x);
    float dn = dot(rd, nr);
    float edge = smoothstep(.03, .15, abs(dn));
    if (edge <= 0.) continue;
    vec3 o = vec3(bk.x, 0., bk.y);
    float t = dot(o - ro, nr) / dn;
    if (t < .3 || t > tmax) continue;
    vec3 q3 = ro + rd * t - o;
    vec2 q = vec2(dot(q3, fw), q3.y);
    if (abs(q.x) > 1.2 || q.y > 1.9 || q.y < -.1) continue;
    float px = t * gPix;
    float w = max(.022, px * .9);
    float k = .022 / w;
    // the wheels: LED rims, four spokes of light turning
    vec3 led = vec3(0.);
    for (int j = 0; j < 2; j++) {
      vec2 c = vec2(j == 0 ? -.52 : .52, .34);
      vec2 v = q - c;
      float r = length(v);
      led += uBikeC[i].rgb * exp(-pow((r - .33) / w, 2.)) * k * 1.6;
      if (r < .33) {
        vec2 vr = rot(bk.w + float(j)) * v;
        float sp = min(abs(vr.x), abs(vr.y));
        led += uBikeF[i] * exp(-pow(sp / w, 2.)) * k * .7 * smoothstep(.04, .1, r);
      }
    }
    // the frame wound with wire, the bars
    vec2 R = vec2(-.52, .34), BB = vec2(0., .3), S = vec2(-.14, .82), H = vec2(.4, .9), F = vec2(.52, .34);
    float fd = min(min(seg(q, R, BB), seg(q, BB, S)), min(min(seg(q, S, R), seg(q, S, H)), min(seg(q, H, F), seg(q, BB, H))));
    led += uBikeF[i] * exp(-pow(fd / w, 2.)) * k * .9;
    float halo = exp(-max(fd, 0.) * 3.) * .05;
    L += (led + uBikeC[i].rgb * halo) * on * edge;
    if (fd < w) tBike = min(tBike, t);
  }
  return vec4(L, occ);
}

/** The ray against a box (centre c, half sizes hs): where it enters, or 1e5. */
float boxT(vec3 ro, vec3 rd, vec3 c, vec3 hs) {
  vec3 m = 1. / rd;
  vec3 n = m * (ro - c);
  vec3 k = abs(m) * hs;
  vec3 t1 = -n - k, t2 = -n + k;
  float tn = max(max(t1.x, t1.y), t1.z), tf = min(min(t2.x, t2.y), t2.z);
  return tn > tf || tf < 0. ? 1e5 : max(tn, 0.);
}

/** The rings of light standing far out on the playa, turning slowly, their LEDs chasing round. */
vec3 ringsO(vec3 ro, vec3 rd, float tmax) {
  vec3 col = vec3(0.);
  const float RS = 260.;
  float i0 = floor((-ro.z - 120.) / RS);
  for (int k = 0; k < 3; k++) {
    float i = i0 + float(k);
    float h = hash12(vec2(i, 4.1));
    float side = mod(i, 2.) < .5 ? -1. : 1.;
    float R = 5. + 3. * h;
    vec3 C = vec3(side * (70. + 90. * hash12(vec2(i, 1.3))), R + .6, -(i * RS + 120. + 100. * h));
    float a = uTime * .08 + h * 6.28;
    vec3 nr = vec3(cos(a), 0., sin(a));
    float dn = dot(rd, nr);
    if (abs(dn) < 1e-3) continue;
    float t = dot(C - ro, nr) / dn;
    if (t < 1. || t > tmax) continue;
    vec3 q3 = ro + rd * t - C;
    vec2 q = vec2(dot(q3, vec3(-nr.z, 0., nr.x)), q3.y);
    float r = length(q);
    float w = max(.15, t * gPix * 1.1);
    float glow = exp(-pow((r - R) / w, 2.)) * (.15 / w);
    if (glow < 1e-3) continue;
    float chase = .45 + .55 * pow(.5 + .5 * sin(atan(q.y, q.x) * 10. - uTime * 2.5 + h * 9.), 3.);
    vec3 lc = mix(vec3(.25, .85, 1.), vec3(1., .3, .75), h);
    col += lc * glow * chase * (.5 + .5 * smoothstep(.0, .3, abs(dn))) * 3. * (.8 + .4 * uBeat);
  }
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  gMoon = normalize(uMoonDir);
  gDusk = normalize(uDuskDir);
  gCity = normalize(uCityDir);
  gNight = uNight;
  gStorm = uStorm;
  gSnake = uSnake;
  gWindDir = uWind.xy;
  gWindOff = uWind.z;
  gBeat = uBeat;
  gLaser = uLaser;

  // ---- the flight: along the way (-z), the heading turning slowly to one side or the other
  vec3 ro = vec3(uSway * 2., uAlt + uDive * .6, -uTravel);
  vec3 fwd = vec3(sin(uYaw), uPitch, -cos(uYaw));
  uv *= rot(uBank * .3);
  uv += flightShake();
  float focal = flightFocal(1.5);
  vec3 rd = lookAt(ro, ro + fwd) * normalize(vec3(uv, focal));
  gPix = 1. / (uRes.y * focal);

  // ---- the ground or the sky
  float tG = rd.y < -1e-5 ? -ro.y / rd.y : 1e5;
  float tHit = tG < 3000. ? tG : 1e4;
  vec3 col;
  if (tG < 3000.) {
    vec3 p = ro + rd * tG;
    vec3 alb = playaAlbedo(p, rd, tG);
    vec3 n = gGroundN;
    vec3 lit = skyLight() * (.55 + .45 * n.y);
    lit += vec3(.62, .7, .95) * 1.1 * gNight * max(dot(n, gMoon), 0.) * (1. - .8 * gStorm);
    lit += uPal1 * 1.3 * (1. - gNight) * max(dot(n, normalize(gDusk + vec3(0., .12, 0.))), 0.);
    lit += groundLights(p, n);
    col = alb * lit;
    col = mix(col, playaHaze(rd), 1. - exp(-tG * .0025));
  } else {
    col = playaSky(rd);
  }
  col += ringsO(ro, rd, tHit);

  // ---- the art car's flames (the galleon itself is light, drawn over: art/artcars.ts)
  for (int j = 0; j < ${NJ}; j++) {
    vec4 fj = flameJet(ro, rd, uJet[j].xyz, uJet[j].w, uJetOn[j].x, uJetOn[j].y, float(j) * 7.3, tHit);
    col = col * fj.a + fj.rgb;
  }

  // ---- the vehicles in the storm: dark hulls behind their headlights
  for (int i = 0; i < ${NC}; i++) {
    vec4 cr = uCar[i];
    if (cr.z <= 0.) continue;
    vec3 f = carFwd(i), r = vec3(-f.z, 0., f.x);
    vec3 lo = ro - vec3(cr.x, 1.1, cr.y);
    float tn = boxT(vec3(dot(lo, r), lo.y, dot(lo, f)), vec3(dot(rd, r), rd.y, dot(rd, f)), vec3(0.), vec3(1.1, .9, 2.3));
    if (tn < tHit) {
      // a dark hull, rust and dust, catching a little of the light in the air
      col = (vec3(.05, .035, .025) + dustLight(ro + rd * tn, -rd) * vec3(.09, .07, .05)) * (.8 + .2 * hash12(floor((ro.xz + rd.xz * tn) * 3.)));
      tHit = tn;
    }
  }

  vec4 dv = devilsO(ro, rd, tHit);
  col = col * dv.a + dv.rgb;
  float tBike;
  vec4 bk = bikesO(ro, rd, tHit, tBike);
  col = mix(col, uBase * .15, bk.a) + bk.rgb;
  float tFront = min(tHit, tBike);
  col += embersO(ro, rd, tFront);

  // ---- the dust in front of all of it, and the headlights' glare through it
  vec4 sn = snakesO(ro, rd, tFront);
  col = col * sn.a + sn.rgb;
  vec4 du = stormO(ro, rd, tFront);
  col = col * du.a + du.rgb;
  for (int i = 0; i < ${NC * 2}; i++) {
    float on = uCar[i / 2].z;
    if (on <= 0.) continue;
    vec3 v = lampPos(i) - ro;
    float d = length(v);
    if (d > tFront + 1.) continue;
    float c2 = 2. * (1. - dot(rd, v / d));
    float s = max(gPix * 1.3, .13 / d);
    float tr = exp(-d * (.012 + .07 * gStorm));
    float facing = smoothstep(.1, .6, -dot(lampDir(i), v / d));
    col += LAMP_C * on * (30. * exp(-c2 / (s * s)) + .6 * exp(-sqrt(c2) * 18.)) * tr * facing;
    // the tail light behind it, red
    vec3 vt = lampPos(i) - carFwd(i / 2) * 4.6 - ro;
    float dt2 = length(vt);
    float ct2 = 2. * (1. - dot(rd, vt / dt2));
    float st = max(gPix * 1.3, .08 / dt2);
    col += vec3(1., .08, .04) * on * (8. * exp(-ct2 / (st * st)) + .2 * exp(-sqrt(ct2) * 25.)) * exp(-dt2 * (.012 + .07 * gStorm)) * smoothstep(.1, .6, dot(lampDir(i), vt / dt2));
  }
  gl_FragColor = vec4(hdrOut(col), depthOut(tFront));
}
`,
});

import * as THREE from "three";

/**
 * What the scenes of the Tanit world share on the CPU side: the playa's wind, the flame cannons' timing and the
 * embers flying up from the fires (computed once a frame, handed to the shader in uniform arrays: fire.glsl.ts).
 */

/** How many embers a scene draws at once (fire.glsl.ts, uEmb). */
export const N_EMBERS = 48;

export const emberUniforms = () => ({
  uEmb: { value: Array.from({ length: N_EMBERS }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uEmbBound: { value: new THREE.Vector4(0, 0, 0, 0) },
});

/** The embers: each rises on the fire's heat, drifts with the wind, cools and goes out. */
export class Embers {
  private p = new Float32Array(N_EMBERS * 3);
  private v = new Float32Array(N_EMBERS * 3);
  private heat = new Float32Array(N_EMBERS);
  private life = new Float32Array(N_EMBERS);
  private next = 0;

  /** n embers from the point (x, y, z), spread over r metres, thrown up at about `up` m/s. */
  spawn(x: number, y: number, z: number, n: number, r: number, up: number) {
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % N_EMBERS;
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
      this.p.set([x + Math.cos(a) * d, y + Math.random() * r, z + Math.sin(a) * d], i * 3);
      this.v.set([(Math.random() - 0.5) * 1.2, up * (0.5 + Math.random()), (Math.random() - 0.5) * 1.2], i * 3);
      this.heat[i] = 0.7 + 0.3 * Math.random();
      this.life[i] = 1.5 + 2.5 * Math.random();
    }
  }

  /** Move them (wind: m/s along x and z), and write them into the scene's uniforms. */
  step(u: Record<string, THREE.IUniform>, dt: number, windX: number, windZ: number) {
    const out = u.uEmb.value as THREE.Vector4[];
    let minX = 1e9, minY = 1e9, minZ = 1e9, maxX = -1e9, maxY = -1e9, maxZ = -1e9, any = false;
    for (let i = 0; i < N_EMBERS; i++) {
      if (this.heat[i] <= 0) {
        out[i].set(0, 0, 0, 0);
        continue;
      }
      const j = i * 3;
      // buoyancy fading as it cools, drag toward the wind, a flutter
      this.v[j] += ((windX - this.v[j]) * 0.8 + (Math.random() - 0.5) * 3) * dt;
      this.v[j + 1] += (this.heat[i] * 1.5 - this.v[j + 1] * 0.6) * dt;
      this.v[j + 2] += ((windZ - this.v[j + 2]) * 0.8 + (Math.random() - 0.5) * 3) * dt;
      for (let k = 0; k < 3; k++) this.p[j + k] += this.v[j + k] * dt;
      this.heat[i] = Math.max(0, this.heat[i] - dt / this.life[i]);
      const [x, y, z] = [this.p[j], this.p[j + 1], this.p[j + 2]];
      // a flicker as it tumbles
      out[i].set(x, y, z, this.heat[i] * (0.75 + 0.25 * Math.random()));
      if (this.heat[i] > 0) {
        any = true;
        minX = Math.min(minX, x); minY = Math.min(minY, y); minZ = Math.min(minZ, z);
        maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); maxZ = Math.max(maxZ, z);
      }
    }
    const b = u.uEmbBound.value as THREE.Vector4;
    if (!any) b.set(0, 0, 0, 0);
    else b.set((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2 + 0.3);
  }
}

/**
 * A flame cannon: fired, it stays open `on` seconds and reaches `h` metres; its age drives the jet in the shader
 * (fire.glsl.ts, flameJet) and the light it throws.
 */
export class Jet {
  age = 99;
  on = 0.3;
  h = 6;

  fire(on: number, h: number) {
    this.age = 0;
    this.on = on;
    this.h = h;
  }

  step(dt: number) {
    this.age += dt;
  }

  /** The light it throws round it now (0..1). */
  get light() {
    if (this.age > this.on + 1.2) return 0;
    const rise = Math.min(1, this.age / 0.12);
    return rise * Math.exp(-Math.max(0, this.age - this.on) * 3.2);
  }
}

/**
 * The playa's wind: a steady breeze from one quarter (another one each time), with gusts; through a storm it blows
 * hard. How far it has carried the dust along its way moves the dust in the shader (playa.glsl.ts, dustDensity, in the
 * wind's own frame: a direction that turned would swing the far dust round).
 */
export class Wind {
  /** m/s along x and z. */
  x = 2;
  z = 0;
  /** Its direction (unit, xz). */
  dirX: number;
  dirZ: number;
  /** How far it has carried the dust along its way (m). */
  off = 0;
  private gust = 0;

  constructor() {
    const a = Math.random() * Math.PI * 2;
    this.dirX = Math.cos(a);
    this.dirZ = Math.sin(a);
  }

  step(dt: number, time: number, storm: number) {
    this.gust += ((Math.random() < dt * 0.3 ? 1 : 0) - this.gust * 0.4) * Math.min(1, dt * 3);
    const speed = 2 + 1.5 * Math.sin(time * 0.23) * Math.sin(time * 0.071) + 3 * this.gust + 16 * storm;
    this.x = this.dirX * speed;
    this.z = this.dirZ * speed;
    // the dust's noise repeats every 50 m along the wind: a wrap by a multiple of that is seamless
    this.off = (this.off + speed * dt) % 500;
  }
}

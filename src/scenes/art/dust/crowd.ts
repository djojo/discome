import * as THREE from "three";
import { dustBlend, DUST_FRAG, DUST_GLSL } from "./dust.glsl";
import { bodyGrains, bonesOf, dustUniforms, grainAt, standing, type Pose, type V3 } from "./figures";

/**
 * A crowd of dust: rows of people standing round a centre, facing it, made of grains like the dust figures but placed
 * once (no skeleton each, so there can be hundreds): some with an arm or both raised, some with a glow stick or an LED
 * that lights their face and hands. They sway, their raised arms wave with the music, lit by the light at the centre
 * (a fire, a stage) and outlined by the moon.
 */

/** A row: its radius round the centre, the room each person takes along it (m). */
export type CrowdRow = { radius: number; spacing: number };

/** The glow sticks' and LEDs' colours (linear light). */
const GLOW: V3[] = [
  [1, 0.25, 0.7],
  [0.3, 0.9, 1],
  [0.5, 1, 0.35],
];

const CROWD_VERT = /* glsl */ `
uniform vec3 uCenter;
uniform float uKickT;
uniform float uCheer;
${DUST_GLSL}
attribute vec3 aN;
attribute vec4 aQ;
attribute vec3 aE;
out vec3 vCol;
void main() {
  vec3 p = position;
  float h = aQ.x;
  vec3 outw = normalize(vec3(p.x - uCenter.x, 0., p.z - uCenter.z) + 1e-5);
  vec3 side = vec3(-outw.z, 0., outw.x);
  // they sway, each at its own pace (more at the shoulders than at the feet)
  float up = clamp(p.y / aQ.w, 0., 1.);
  p += side * sin(uTime * (.8 + .6 * h) + h * 40.) * .04 * up;
  // raised arms wave, more as the music lifts; they jump up on the kick
  if (aQ.y > .5) {
    float k = clamp((p.y - aQ.z) / .6, 0., 1.);
    p += side * sin(uTime * (2.5 + h) + h * 30.) * .12 * k * (.4 + uCheer) + vec3(0., .1 * k * exp(-uKickT * 5.) * uCheer, 0.);
  }
  uint id = uint(gl_VertexID);
  float h1 = hashU(id), h2 = hashU(id + 0x9e3779b9U), h3 = hashU(id + 0x3c6ef372U), h4 = hashU(id + 0xdaa66d2bU);
  float near = nearFade(p);
  // a glow stick's own grains: its light, twinkling with the hats
  if (dot(aN, aN) < .25) {
    vec2 sz = grainSize(p, 1.8);
    vCol = aE * (.7 + .5 * uHat) * (.85 + .3 * sin(uTime * 3. + h1 * 40.)) * sz.y * uGain * near;
    gl_PointSize = sz.x;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
    return;
  }
  float leak = step(.98, h4);
  float lp = fract(uTime * (.2 + .2 * h2) + h1);
  p += leak * (uWindV * lp * (.5 + h3) + vec3(0., .3 * h2, 0.) * lp);
  float fade = mix(1., (1. - lp) * (1. - lp), leak) * near;
  vec3 n = aN;
  vec3 V = normalize(cameraPosition - p);
  float facing = dot(n, V);
  vec3 lit = dustLight(p, n) + aE * (.7 + .5 * uHat);
  float rim = pow(1. - abs(facing), 3.);
  lit += uMoonC * (rim * (.5 + .5 * max(dot(n, uMoonD), 0.)) + .06);
  float b = .3 + .7 * smoothstep(-.3, .5, facing);
  float tw = .7 + .3 * sin(uTime * (1.5 + 4. * h3) + h1 * 60.);
  float glit = step(.98, fract(h4 * 7. + floor(uTime * 9.) * .1377)) * uHat * 2.;
  vec2 sz = grainSize(p, 1.2);
  vCol = dustTint(h2) * lit * b * (tw + glit) * fade * sz.y * uGain;
  gl_PointSize = sz.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}
`;

export class DustCrowd {
  readonly object: THREE.Points;
  readonly uniforms: Record<string, THREE.IUniform>;
  /** How many people stand in it. */
  readonly people: number;

  /**
   * gaps: the share of places left empty; glow: the share of people holding a glow stick or an LED (in a raised hand,
   * or at the chest); depth: hidden behind what the scene drew (its depth).
   */
  constructor(
    rows: CrowdRow[],
    perPerson: number,
    scene: Record<string, THREE.IUniform>,
    opts: { center?: V3; gain?: number; spacing?: number; rnd?: () => number; gaps?: number; glow?: number; depth?: boolean } = {},
  ) {
    const rnd = opts.rnd ?? Math.random;
    const c = opts.center ?? [0, 0, 0];
    const template = bodyGrains(perPerson, rnd);
    const pos: number[] = [];
    const nrm: number[] = [];
    const info: number[] = [];
    const emit: number[] = [];
    let people = 0;
    for (const row of rows) {
      const step = row.spacing / row.radius;
      const n = Math.floor((Math.PI * 2) / step);
      for (let i = 0; i < n; i++) {
        if (rnd() < (opts.gaps ?? 0.08)) continue;
        const a = (i + 0.5 + (rnd() - 0.5) * 0.6) * step;
        const r = row.radius + (rnd() - 0.5) * 0.4;
        const out: V3 = [Math.sin(a), 0, Math.cos(a)];
        const base: V3 = [c[0] + out[0] * r, 0, c[2] + out[2] * r];
        const facing: V3 = [-out[0], 0, -out[2]];
        const side: V3 = [-out[2], 0, out[0]];
        const H = 1.55 + 0.3 * rnd();
        const w = 0.88 + 0.25 * rnd();
        const arms = rnd();
        const raiseL = arms > 0.83 || (arms > 0.55 && arms < 0.68);
        const raiseR = arms > 0.68;
        // the person, standing, in its own frame (x across, y up, z toward the centre), then in the world
        const local = standing(H);
        const sh = local.shoulderL[1];
        if (raiseL) Object.assign(local, { elbowL: [-0.28 * w, sh + 0.28, 0.05], handL: [-0.3 * w, sh + 0.6, 0.08] });
        if (raiseR) Object.assign(local, { elbowR: [0.28 * w, sh + 0.28, 0.05], handR: [0.3 * w, sh + 0.6, 0.08] });
        const skirt = rnd() < 0.15 ? 0.2 + 0.08 * rnd() : 0;
        const hair = rnd() < 0.2;
        const world = (v: V3): V3 => [
          base[0] + side[0] * v[0] * w + facing[0] * v[2],
          v[1],
          base[2] + side[2] * v[0] * w + facing[2] * v[2],
        ];
        const pose = { facing, skirt, hair: hair ? world([0, local.head[1] - 0.25, -0.12]) : null } as Pose;
        for (const k of ["head", "neck", "chest", "pelvis", "shoulderL", "shoulderR", "elbowL", "elbowR", "handL", "handR", "hipL", "hipR", "kneeL", "kneeR", "footL", "footR"] as const)
          pose[k] = world(local[k]);
        const bones = bonesOf(pose);
        const hash = rnd();
        // a glow stick: in the raised hand, or held at the chest; its light on its holder
        const glow = rnd() < (opts.glow ?? 0) ? GLOW[Math.floor(rnd() * GLOW.length)] : null;
        const inHand = raiseR || raiseL;
        const stick: V3 = raiseR ? pose.handR : raiseL ? pose.handL : world([0.05, H * 0.72, 0.18]);
        for (let g = 0; g < perPerson; g++) {
          const o = g * 4;
          const at = grainAt(bones, facing, template, o);
          if (!at) continue;
          const bone = template[o] | 0;
          const arm = (raiseL && (bone === 5 || bone === 6)) || (raiseR && (bone === 7 || bone === 8)) ? 1 : 0;
          pos.push(...at.p);
          nrm.push(...at.n);
          info.push(hash, arm, sh, H);
          if (glow) {
            const dx = at.p[0] - stick[0], dy = at.p[1] - stick[1], dz = at.p[2] - stick[2];
            const d2 = dx * dx + dy * dy + dz * dz;
            const reach = Math.max(0, 1 - d2 / 0.81) ** 2 / (1 + d2 / 0.09);
            emit.push(glow[0] * reach, glow[1] * reach, glow[2] * reach);
          } else emit.push(0, 0, 0);
        }
        if (glow) {
          for (let g = 0; g < 24; g++) {
            const along = (rnd() - 0.5) * 0.16;
            pos.push(stick[0] + (rnd() - 0.5) * 0.03, stick[1] + along + (inHand ? 0.08 : 0), stick[2] + (rnd() - 0.5) * 0.03);
            nrm.push(0, 0, 0);
            info.push(hash, inHand ? 1 : 0, sh, H);
            emit.push(glow[0] * 2.5, glow[1] * 2.5, glow[2] * 2.5);
          }
        }
        people++;
      }
    }
    this.people = people;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute("aN", new THREE.BufferAttribute(new Float32Array(nrm), 3));
    geo.setAttribute("aQ", new THREE.BufferAttribute(new Float32Array(info), 4));
    geo.setAttribute("aE", new THREE.BufferAttribute(new Float32Array(emit), 3));
    this.uniforms = {
      ...scene,
      ...dustUniforms(opts.gain ?? 1, opts.spacing ?? 0.04),
      uCenter: { value: new THREE.Vector3(c[0], c[1], c[2]) },
      uKickT: { value: 9 },
      uCheer: { value: 0 },
    };
    (this.uniforms.uNear.value as THREE.Vector2).set(0.5, 2.5);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: CROWD_VERT,
      fragmentShader: DUST_FRAG,
      ...dustBlend(opts.depth),
    });
    this.object = new THREE.Points(geo, mat);
    this.object.frustumCulled = false;
  }

  /** Light i: where, how far it reaches (0: off), its colour × intensity. */
  light(i: number, x: number, y: number, z: number, reach: number, r: number, g: number, b: number) {
    (this.uniforms.uLight.value as THREE.Vector4[])[i].set(x, y, z, reach);
    (this.uniforms.uLightC.value as THREE.Vector3[])[i].set(r, g, b);
  }

  dispose() {
    this.object.geometry.dispose();
    (this.object.material as THREE.Material).dispose();
  }
}

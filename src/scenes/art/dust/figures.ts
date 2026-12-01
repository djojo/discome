import * as THREE from "three";
import { dustBlend, DUST_FRAG, DUST_GLSL, DUST_NL } from "./dust.glsl";

/**
 * People made of dust, like the goddess: grains on the surface of a body of capsules ("bones"), each grain tied to its
 * bone (along it, round it), so it follows the body as it moves without sliding. The scene poses the bodies every
 * frame (where the head, the hands, the feet… are); the bones go to the graphics card in a small texture and the
 * grains are placed there, lit by the scene's lights.
 */

export type V3 = [number, number, number];

/** Where a body's joints are (metres, world), and what it wears. */
export interface Pose {
  head: V3;
  neck: V3;
  chest: V3;
  pelvis: V3;
  shoulderL: V3;
  shoulderR: V3;
  elbowL: V3;
  elbowR: V3;
  handL: V3;
  handR: V3;
  hipL: V3;
  hipR: V3;
  kneeL: V3;
  kneeR: V3;
  footL: V3;
  footR: V3;
  /** The front of the body (unit, horizontal): the bones' grains are laid round it. */
  facing: V3;
  /** A skirt: its hem's radius (0: none); and where a ponytail's tip is (null: none). */
  skirt: number;
  hair: V3 | null;
}

/** A bone: from a (radius ra) to b (radius rb); caps: 0 none, 1 at b, 2 at both ends. */
type Bone = { a: V3; b: V3; ra: number; rb: number; caps: 0 | 1 | 2 };
export const NB = 15;

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => mul(a, 1 / (len(a) || 1));
const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The body's bones from its joints. */
export function bonesOf(p: Pose): Bone[] {
  const dn = norm(sub(p.head, p.neck));
  const waist = mix(p.pelvis, p.chest, 0.45);
  return [
    { a: sub(p.head, mul(dn, 0.035)), b: add(p.head, mul(dn, 0.04)), ra: 0.1, rb: 0.092, caps: 2 },
    { a: p.neck, b: sub(p.head, mul(dn, 0.07)), ra: 0.05, rb: 0.045, caps: 0 },
    { a: waist, b: sub(p.chest, [0, 0.02, 0]), ra: 0.13, rb: 0.15, caps: 1 },
    { a: p.pelvis, b: waist, ra: 0.135, rb: 0.125, caps: 2 },
    { a: p.shoulderL, b: p.shoulderR, ra: 0.06, rb: 0.06, caps: 2 },
    { a: p.shoulderL, b: p.elbowL, ra: 0.048, rb: 0.04, caps: 0 },
    { a: p.elbowL, b: p.handL, ra: 0.04, rb: 0.03, caps: 1 },
    { a: p.shoulderR, b: p.elbowR, ra: 0.048, rb: 0.04, caps: 0 },
    { a: p.elbowR, b: p.handR, ra: 0.04, rb: 0.03, caps: 1 },
    { a: p.hipL, b: p.kneeL, ra: 0.075, rb: 0.055, caps: 0 },
    { a: p.kneeL, b: p.footL, ra: 0.05, rb: 0.035, caps: 1 },
    { a: p.hipR, b: p.kneeR, ra: 0.075, rb: 0.055, caps: 0 },
    { a: p.kneeR, b: p.footR, ra: 0.05, rb: 0.035, caps: 1 },
    // the skirt: a cone flaring from the waist (no grains when there is none)
    { a: add(p.pelvis, [0, 0.08, 0]), b: add(p.pelvis, [0, -0.55, 0]), ra: p.skirt > 0 ? 0.15 : 0, rb: p.skirt, caps: 0 },
    // the ponytail: from the back of the head to its tip
    { a: p.hair ? add(p.head, mul(p.facing, -0.07)) : p.head, b: p.hair ?? p.head, ra: p.hair ? 0.04 : 0, rb: p.hair ? 0.016 : 0, caps: 1 },
  ];
}

/** A standing body, to share the grains out among the bones by their area. */
export function standing(height = 1.75): Pose {
  const k = height / 1.75;
  const v = (x: number, y: number, z = 0): V3 => [x * k, y * k, z * k];
  return {
    head: v(0, 1.65), neck: v(0, 1.47), chest: v(0, 1.42), pelvis: v(0, 0.95),
    shoulderL: v(-0.18, 1.4), shoulderR: v(0.18, 1.4), elbowL: v(-0.22, 1.12), elbowR: v(0.22, 1.12),
    handL: v(-0.24, 0.84), handR: v(0.24, 0.84), hipL: v(-0.09, 0.95), hipR: v(0.09, 0.95),
    kneeL: v(-0.1, 0.5), kneeR: v(0.1, 0.5), footL: v(-0.11, 0.05), footR: v(0.11, 0.05),
    facing: [0, 0, 1], skirt: 0.3, hair: v(-0.05, 1.45, -0.1),
  };
}

/**
 * The grains of one body: [bone, t, angle, depth] each. t: 0..1 along the bone's side; -1..0 on the cap at its start
 * (-1 its pole), 1..2 on the cap at its end (2 its pole), spread evenly over the area (~2 m², ~3 m² with a skirt:
 * grains `sqrt(area / n)` apart). skirt: false for bodies that never wear one (none of their grains wasted on it).
 */
export function bodyGrains(n: number, rnd: () => number = Math.random, skirt = true): Float32Array {
  const bones = bonesOf({ ...standing(), skirt: skirt ? 0.3 : 0 });
  const parts = bones.map((b) => {
    const L = len(sub(b.b, b.a));
    const side = Math.PI * (b.ra + b.rb) * L;
    const capA = b.caps === 2 ? 2 * Math.PI * b.ra * b.ra : 0;
    const capB = b.caps >= 1 ? 2 * Math.PI * b.rb * b.rb : 0;
    return { side, capA, capB, all: side + capA + capB };
  });
  const total = parts.reduce((s, p) => s + p.all, 0);
  const out = new Float32Array(n * 4);
  let k = 0;
  parts.forEach((p, bi) => {
    const count = bi === parts.length - 1 ? n - k : Math.round((n * p.all) / total);
    for (let j = 0; j < count && k < n; j++, k++) {
      const r = rnd() * p.all;
      const ph = Math.acos(rnd()) / (Math.PI / 2);
      const t = r < p.side ? rnd() : r < p.side + p.capA ? ph - 1 : 2 - ph;
      out.set([bi, t, rnd() * Math.PI * 2, rnd()], k * 4);
    }
  });
  return out;
}

/** Where a grain of a body lies (and its surface's normal), for grains placed once on the CPU (crowds). */
export function grainAt(bones: Bone[], facing: V3, g: ArrayLike<number>, o: number): { p: V3; n: V3 } | null {
  const b = bones[g[o] | 0];
  if (b.ra <= 0 && b.rb <= 0) return null;
  const ax = sub(b.b, b.a);
  const L = len(ax);
  const d: V3 = L > 1e-5 ? mul(ax, 1 / L) : [0, 1, 0];
  const ref = Math.abs(dot(d, facing)) < 0.95 ? facing : ([0, 1, 0] as V3);
  const u = norm(cross(d, ref));
  const v = cross(u, d);
  const t = g[o + 1], ang = g[o + 2];
  const rad = add(mul(u, Math.cos(ang)), mul(v, Math.sin(ang)));
  if (t < 0) {
    const ph = (t + 1) * (Math.PI / 2);
    const n = norm(add(mul(d, -Math.cos(ph)), mul(rad, Math.sin(ph))));
    return { p: add(b.a, mul(n, b.ra)), n };
  }
  if (t > 1) {
    const ph = (2 - t) * (Math.PI / 2);
    const n = norm(add(mul(d, Math.cos(ph)), mul(rad, Math.sin(ph))));
    return { p: add(b.b, mul(n, b.rb)), n };
  }
  return { p: add(add(b.a, mul(ax, t)), mul(rad, b.ra + (b.rb - b.ra) * t)), n: rad };
}

/** The uniforms an object of grains brings of its own: its lights, the moon, the wind, its brightness. */
export function dustUniforms(gain: number, spacing: number) {
  return {
    uLight: { value: Array.from({ length: DUST_NL }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uLightC: { value: Array.from({ length: DUST_NL }, () => new THREE.Vector3()) },
    uMoonD: { value: new THREE.Vector3(0, 0.3, -1).normalize() },
    uMoonC: { value: new THREE.Vector3(0.08, 0.09, 0.15) },
    uWindV: { value: new THREE.Vector3(0.6, 0, 0.4) },
    uGain: { value: gain },
    uSpacing: { value: spacing },
    uPale: { value: 0 },
    uNear: { value: new THREE.Vector2(0.2, 0.5) },
  };
}

const FIGURE_VERT = (perFigure: number) => /* glsl */ `
#define NG ${perFigure}
#define NBONE ${NB}
uniform sampler2D uBones;
uniform float uKickT;
${DUST_GLSL}
attribute vec4 aG;
out vec3 vCol;
void hide() { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; }
void main() {
  int fig = gl_VertexID / NG;
  int bone = int(aG.x + .5);
  vec4 F = texelFetch(uBones, ivec2(NBONE * 2, fig), 0);
  vec4 A = texelFetch(uBones, ivec2(bone * 2, fig), 0);
  vec4 B = texelFetch(uBones, ivec2(bone * 2 + 1, fig), 0);
  if (F.w <= 0. || (A.w <= 0. && B.w <= 0.)) { hide(); return; }
  vec3 ax = B.xyz - A.xyz;
  float L = length(ax);
  vec3 d = L > 1e-5 ? ax / L : vec3(0., 1., 0.);
  vec3 ref = abs(dot(d, F.xyz)) < .95 ? F.xyz : vec3(0., 1., 0.);
  vec3 u = normalize(cross(d, ref)), v = cross(u, d);
  float t = aG.y;
  vec3 rad = u * cos(aG.z) + v * sin(aG.z);
  vec3 p, n;
  if (t < 0.) {
    float ph = (t + 1.) * 1.5708;
    n = normalize(-d * cos(ph) + rad * sin(ph));
    p = A.xyz + n * A.w;
  } else if (t > 1.) {
    float ph = (2. - t) * 1.5708;
    n = normalize(d * cos(ph) + rad * sin(ph));
    p = B.xyz + n * B.w;
  } else {
    n = rad;
    p = A.xyz + ax * t + rad * mix(A.w, B.w, t);
  }
  // a little depth: not all of the dust on the very skin
  p -= n * aG.w * aG.w * .02;
  uint id = uint(gl_VertexID);
  float h1 = hashU(id), h2 = hashU(id + 0x9e3779b9U), h3 = hashU(id + 0x3c6ef372U), h4 = hashU(id + 0xdaa66d2bU);
  p += (vec3(h1, h2, h3) - .5) * .004 * sin(uTime * (.7 + h4) + h1 * 20.);
  // a few grains leaking off it downwind, fading as they go
  float leak = step(.965, h4);
  float lp = fract(uTime * (.3 + .25 * h2) + h1);
  p += leak * (uWindV * lp * (.5 + .8 * h3) + vec3(0., .25 * h2, 0.) * lp + (vec3(h3, h1, h2) - .5) * lp * .3);
  float fade = mix(1., (1. - lp) * (1. - lp), leak) * nearFade(p);

  vec3 V = normalize(cameraPosition - p);
  float facing = dot(n, V);
  vec3 lit = dustLight(p, n);
  // the moon outlining it from behind, the night's faint blue on it
  float rim = pow(1. - abs(facing), 3.);
  lit += uMoonC * (rim * (.5 + .5 * max(dot(n, uMoonD), 0.)) + .05);
  // the kick: a band of light rising through the body, over the light already on it
  lit *= 1. + exp(-pow((p.y - uKickT * 4.) * 3., 2.)) * exp(-uKickT * 2.) * .8;
  float b = .3 + .7 * smoothstep(-.3, .5, facing);
  float tw = .7 + .3 * sin(uTime * (1.5 + 4. * h3) + h1 * 60.);
  float glit = step(.975, fract(h4 * 7. + floor(uTime * 9.) * .1377)) * uHat * 2.;
  vec2 sz = grainSize(p, 1.3);
  vCol = dustTint(h2) * lit * b * (tw + glit) * fade * sz.y * uGain;
  gl_PointSize = sz.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}
`;

/**
 * A set of bodies of dust. Pose each one every frame (or hide it), set the lights, then commit.
 */
export class DustFigures {
  readonly object: THREE.Points;
  readonly uniforms: Record<string, THREE.IUniform>;
  private readonly data: Float32Array;
  private readonly tex: THREE.DataTexture;
  private readonly width = NB * 2 + 1;

  constructor(
    private readonly count: number,
    perFigure: number,
    scene: Record<string, THREE.IUniform>,
    opts: { gain?: number; spacing?: number; depth?: boolean; skirt?: boolean } = {},
  ) {
    this.data = new Float32Array(this.width * count * 4);
    this.tex = new THREE.DataTexture(this.data, this.width, count, THREE.RGBAFormat, THREE.FloatType);
    this.tex.needsUpdate = true;
    const grains = bodyGrains(perFigure, Math.random, opts.skirt ?? true);
    const all = new Float32Array(perFigure * count * 4);
    for (let i = 0; i < count; i++) all.set(grains, i * perFigure * 4);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(perFigure * count * 3), 3));
    geo.setAttribute("aG", new THREE.BufferAttribute(all, 4));
    this.uniforms = { ...scene, ...dustUniforms(opts.gain ?? 1, opts.spacing ?? 0.02), uBones: { value: this.tex }, uKickT: { value: 9 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: FIGURE_VERT(perFigure),
      fragmentShader: DUST_FRAG,
      ...dustBlend(opts.depth),
    });
    this.object = new THREE.Points(geo, mat);
    this.object.frustumCulled = false;
  }

  /** Pose body i (null: hidden). */
  pose(i: number, p: Pose | null) {
    const o = i * this.width * 4;
    if (!p) {
      this.data[o + NB * 2 * 4 + 3] = 0;
      return;
    }
    bonesOf(p).forEach((b, k) => {
      this.data.set([b.a[0], b.a[1], b.a[2], b.ra, b.b[0], b.b[1], b.b[2], b.rb], o + k * 8);
    });
    this.data.set([p.facing[0], p.facing[1], p.facing[2], 1], o + NB * 2 * 4);
  }

  /** Light i: where, how far it reaches (0: off), its colour × intensity. */
  light(i: number, x: number, y: number, z: number, reach: number, r: number, g: number, b: number) {
    (this.uniforms.uLight.value as THREE.Vector4[])[i].set(x, y, z, reach);
    (this.uniforms.uLightC.value as THREE.Vector3[])[i].set(r, g, b);
  }

  commit() {
    this.tex.needsUpdate = true;
  }

  dispose() {
    this.object.geometry.dispose();
    (this.object.material as THREE.Material).dispose();
    this.tex.dispose();
  }

  get size() {
    return this.count;
  }
}

/** The elbow (or knee) between two joints .3 m apart each, bent away from `away` (a unit vector). */
export function bend(a: V3, b: V3, limb: number, away: V3): V3 {
  const d = sub(b, a);
  const L = len(d);
  const m = mix(a, b, 0.5);
  const k = Math.sqrt(Math.max(limb * limb - L * L * 0.25, 0));
  // the bend: perpendicular to the limb, toward `away`
  const dn = mul(d, 1 / (L || 1));
  const w = sub(away, mul(dn, dot(away, dn)));
  const wl = len(w);
  return wl > 1e-4 ? add(m, mul(w, k / wl)) : m;
}

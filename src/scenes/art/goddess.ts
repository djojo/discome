import * as THREE from "three";
import type { SceneGLDef } from "../types";
import { applyPalette, PALETTE_GLSL, paletteParam, paletteUniforms } from "../palettes";
import { num } from "../utils";
import { ART_LIB } from "./lib.glsl";
import { Cadrage, type Framing } from "./camera";
import { headParam, headUniforms, setHead, TITLE_HEAD } from "./heads";
import { wantCloudNoise } from "./cloudnoise";
import { PLAYA_GLSL } from "./playa.glsl";

/** The grains of the goddess: one per texel of the texture holding their places on her surface. */
const SIDE = 512;
const N = SIDE * SIDE;
/** The grains of the sign of Tanit. */
const SIGN_N = 16000;
/** The playa lies GROUND head units below the goddess, and a head unit is M metres: she is a colossus in the sky. */
const GROUND = 4.5;
const M = 12;
/** The sign of Tanit stands behind her: its circle her halo, its bar at her shoulders, its body down to the playa. */
const SIGN_C = new THREE.Vector3(0, 0.25, -1.1);
const SIGN_S = 1.9;

/** Framings round the goddess (head units, her face toward +z), all of them from below or level: she is up there. */
const FRAMINGS: Framing[] = [
  // from the playa, looking up at her
  { az: 0, el: -0.45, dist: 5.6, target: [0, 0.25, 0], focal: 1.45, weight: 3 },
  // far off on the playa: the horizon, the goddess and her sign over it
  { az: 0.3, el: -0.5, dist: 7.2, target: [0, 0, 0], focal: 1.35, weight: 3 },
  // her face
  { az: 0.25, el: -0.15, dist: 2.7, target: [0, 0.3, 0], focal: 1.8, weight: 2 },
  { az: -0.8, el: -0.25, dist: 3.7, target: [0, 0.3, 0], focal: 1.6, weight: 2 },
  // her profile: the crescent, the veil
  { az: 1.45, el: -0.12, dist: 3.6, target: [0, 0.35, 0], focal: 1.6, weight: 2 },
  // the drop: wide, the whirlwind from the playa up through her
  { az: 0.1, el: -0.3, dist: 8.5, target: [0, -1.2, 0], focal: 1.3, weight: 3, tag: "drop" },
  { az: -0.5, el: -0.2, dist: 8, target: [0, -1, 0], focal: 1.35, weight: 2, tag: "drop" },
  // the build: in front, the sign drawing itself behind her
  { az: 0, el: -0.3, dist: 6.8, target: [0, -0.4, 0], focal: 1.3, weight: 2, tag: "sign" },
  { az: 0.2, el: -0.4, dist: 7.6, target: [0, -0.8, 0], focal: 1.3, weight: 2, tag: "sign" },
  // the night's title, written in her dust, the sign of Tanit drawn over it
  { az: 0, el: -0.12, dist: 4.8, target: [0, 0.6, 0], focal: 1.75, weight: 3, tag: "title" },
  { az: 0.22, el: -0.22, dist: 5.2, target: [0, 0.55, 0], focal: 1.75, weight: 2, tag: "title" },
  { az: -0.25, el: -0.05, dist: 4.6, target: [0, 0.6, 0], focal: 1.75, weight: 2, tag: "title" },
  { az: 0.05, el: -0.35, dist: 7, target: [0, 0.3, 0], focal: 1.5, weight: 2, tag: "title" },
];
/** Over the title, the sign of Tanit: smaller, its foot just above the letters. */
const SIGN_TITLE_C = new THREE.Vector3(0, 1.31, -0.3);
const SIGN_TITLE_S = 0.4;

/** Where the grains lie on her surface: random points near it, drawn onto it along the gradient (computed once). */
const HOME_FRAG = /* glsl */ `
precision highp float;
uniform highp sampler3D uHeadTex;
uniform vec3 uHeadMin;
uniform vec3 uHeadSize;
uniform float uHeadOn;
uniform vec2 uHeadRelief;
uniform float uSeed;
vec3 hash33(vec3 p) {
  p = fract(p * vec3(.1031, .1030, .0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float sd(vec3 p) {
  if (uHeadOn > 1.5) {
    vec2 uv = (p.xy - uHeadMin.xy) / uHeadSize.xy;
    vec2 c = clamp(uv, 0., 1.);
    float d = textureLod(uHeadTex, vec3(c, .5), 0.).r + length((uv - c) * uHeadSize.xy);
    vec2 w = vec2(d + uHeadRelief.y, abs(p.z) - uHeadRelief.x + uHeadRelief.y);
    return min(max(w.x, w.y), 0.) + length(max(w, 0.)) - uHeadRelief.y;
  }
  vec3 uvw = (p - uHeadMin) / uHeadSize;
  vec3 c = clamp(uvw, 0., 1.);
  return textureLod(uHeadTex, c, 0.).r + length((uvw - c) * uHeadSize);
}
vec3 grad(vec3 p) {
  const vec2 e = vec2(.008, 0.);
  return vec3(sd(p + e.xyy) - sd(p - e.xyy), sd(p + e.yxy) - sd(p - e.yxy), sd(p + e.yyx) - sd(p - e.yyx));
}
void main() {
  vec2 id = floor(gl_FragCoord.xy);
  vec4 o = vec4(0.);
  // a point near the surface (uniform over its area), then onto it
  for (int k = 0; k < 28; k++) {
    vec3 r = hash33(vec3(id, float(k) * 7.31 + uSeed));
    vec3 p = uHeadMin + r * uHeadSize;
    if (uHeadOn > 1.5) p.z = (r.z * 2. - 1.) * (uHeadRelief.x + .06);
    if (abs(sd(p)) > .05) continue;
    for (int i = 0; i < 3; i++) p -= normalize(grad(p) + 1e-6) * sd(p);
    // not on the flat cut under the bust
    if (abs(sd(p)) < .008 && (uHeadOn > 1.5 || p.y > uHeadMin.y + .04)) {
      o = vec4(p, 1.);
      break;
    }
  }
  gl_FragColor = o;
}
`;

/** What the grains of the goddess and of the sign share: their gold, the storm that carries them off. */
const GRAIN_GLSL = /* glsl */ `
uniform float uTime;
uniform float uHat;
uniform float uScreen;
uniform float uResY;
uniform float uGain;
uniform float uStorm;
uniform float uStormT;
uniform float uTitle;
uniform vec3 uAccent;
uniform vec3 uInk;
uniform vec3 uPal1;
float hashU(uint x) {
  x ^= x >> 16; x *= 0x7feb352dU; x ^= x >> 15; x *= 0x846ca68bU; x ^= x >> 16;
  return float(x) / 4294967295.;
}
/**
 * The storm: the grain torn from its place into a whirlwind of gold, a dust devil rising from the playa through where
 * she was, narrow at its foot, flaring at its top, faster near its axis; then it spirals back home (amount s).
 */
vec3 stormed(vec3 home, float s, float h1, float h2, float h3) {
  if (uTitle > .5) {
    // the letters ignite, grain after grain: each rises as an ember, faster and wider as it climbs (a plume), then
    // settles back home when the fire is over
    float t = max(min(uStormT, 5.) - h1 * 2.6, 0.);
    float up = (.25 + 1.6 * h3) * t * (1. + .3 * t);
    vec3 drift = vec3(sin(t * 1.7 + h1 * 9.) * (.12 + .3 * up), up, cos(t * 1.3 + h2 * 7.) * (.08 + .2 * up));
    return home + s * drift;
  }
  float y = mix(${(-GROUND + 0.2).toFixed(2)}, 2.2, pow(h3, .8));
  float up = (y + ${GROUND.toFixed(2)}) / ${(GROUND + 2.2).toFixed(2)};
  float r = (.25 + 1.1 * up * up) * (.6 + .8 * h1);
  float a = atan(home.z, home.x) + uStormT * (1.6 + h2) / (r + .35) + y * .9;
  vec3 v = vec3(cos(a) * r, y + .15 * sin(uStormT * 2. + h1 * 9.), sin(a) * r);
  return mix(home, v, s);
}
/**
 * A grain's size on screen and how much of its light it keeps: grains SPACING apart on her surface never leave gaps
 * (close up they grow), and the light per pixel stays the same however near or far (far off they overlap, dimmer).
 */
vec2 grainSize(vec3 p, float spacing, float minPx) {
  float z = -(viewMatrix * vec4(p, 1.)).z;
  float px = spacing * projectionMatrix[1][1] * .5 * uResY / max(z, .05);
  // (never under a pixel and a half: a point smaller than a pixel still lights a whole one)
  float size = max(minPx, 1.35 * px);
  float k = 1.35 * px / size;
  return vec2(size, min(k * k, 1.) * 1.5);
}
`;

const GRAIN_VERT = /* glsl */ `
uniform sampler2D uHome;
uniform highp sampler3D uHeadTex;
uniform vec3 uHeadMin;
uniform vec3 uHeadSize;
uniform float uHeadOn;
uniform vec2 uHeadRelief;
uniform highp sampler3D uCloudTex;
uniform float uKickT;
uniform vec3 uGustDir;
uniform float uGustT;
uniform float uGustStr;
uniform float uGustSeed;
uniform float uForm;
uniform vec3 uLight;
uniform vec3 uWindDir;
${GRAIN_GLSL}
out vec3 vCol;
float sd(vec3 p) {
  if (uHeadOn > 1.5) {
    vec2 uv = (p.xy - uHeadMin.xy) / uHeadSize.xy;
    vec2 c = clamp(uv, 0., 1.);
    float d = textureLod(uHeadTex, vec3(c, .5), 0.).r + length((uv - c) * uHeadSize.xy);
    vec2 w = vec2(d + uHeadRelief.y, abs(p.z) - uHeadRelief.x + uHeadRelief.y);
    return min(max(w.x, w.y), 0.) + length(max(w, 0.)) - uHeadRelief.y;
  }
  vec3 uvw = (p - uHeadMin) / uHeadSize;
  vec3 c = clamp(uvw, 0., 1.);
  return textureLod(uHeadTex, c, 0.).r + length((uvw - c) * uHeadSize);
}
void main() {
  vec4 hm = texelFetch(uHome, ivec2(gl_VertexID % ${SIDE}, gl_VertexID / ${SIDE}), 0);
  if (hm.w < .5) {
    gl_Position = vec4(2., 2., 2., 1.);
    gl_PointSize = 0.;
    return;
  }
  uint u = uint(gl_VertexID);
  float h1 = hashU(u), h2 = hashU(u + 0x9e3779b9U), h3 = hashU(u + 0x3c6ef372U), h4 = hashU(u + 0xdaa66d2bU);
  vec3 home = hm.xyz;
  const vec2 e = vec2(.015, 0.);
  vec3 n = normalize(vec3(sd(home + e.xyy) - sd(home - e.xyy), sd(home + e.yxy) - sd(home - e.yxy), sd(home + e.yyx) - sd(home - e.yyx)) + 1e-6);
  vec3 p = home + (vec3(h1, h2, h3) - .5) * .006 * sin(uTime * (.7 + h4) + h1 * 20.);

  // a few grains always leaking off her downwind, fading as they go
  float leak = step(.955, h4);
  float ph = fract(uTime * (.06 + .05 * h2) + h1);
  p += leak * (uWindDir * ph * (1.5 + 2. * h3) + vec3(0., .4 * h2, 0.) * ph + (vec3(h3, h1, h2) - .5) * ph * .6);
  float fade = mix(1., (1. - ph) * (1. - ph), leak);

  // the gust: its front sweeps across her along its way; where it passes, patches of dust are torn off, carried
  // downwind in a veil, and drawn back to their place
  float tf = uGustT - (dot(home, uGustDir) + 1.3) / 2.4;
  float patch_ = textureLod(uCloudTex, home * .45 + vec3(.3, .1, .7) + uGustSeed, 0.).r;
  float torn = smoothstep(.7, .9, patch_ + .1 * uGustStr) * min(uGustStr, 1.2);
  float g = torn * smoothstep(0., .35, tf) * (1. - smoothstep(1., 3.4, tf));
  vec3 swirl = vec3(sin(tf * 2. + h1 * 6.), cos(tf * 1.7 + h2 * 6.), sin(tf * 2.3 + h3 * 6.));
  p += g * (uGustDir * (.4 + 1.5 * h1) * (.6 + .4 * tf) + vec3(0., .3 * h2, 0.) + swirl * .25 * h3);

  // the storm of the drop, and her forming out of the dust when she appears
  float s = clamp(max(uStorm, 1. - uForm) * 1.35 - h4 * .35, 0., 1.);
  s = s * s * (3. - 2. * s);
  p = stormed(p, s, h1, h2, h3);

  // her gold: lit by the moon from the side, the grains facing us brighter (the back ones show through, fainter)
  vec3 V = normalize(cameraPosition - p);
  float facing = dot(n, V);
  float lam = .35 + .65 * max(dot(n, uLight), 0.);
  float b = (.05 + .95 * smoothstep(-.2, .6, facing)) * lam * mix(1., .6, max(g, s));
  // the bust dissolves into dust toward its base
  if (uHeadOn < 1.5) b *= mix(smoothstep(uHeadMin.y + .04, uHeadMin.y + .5, home.y), 1., s);
  float tw = .65 + .35 * sin(uTime * (1.5 + 4. * h3) + h1 * 60.);
  float glit = step(.972, fract(h4 * 7. + floor(uTime * 9.) * .1377)) * uHat * 3.;
  // the kick: a band of light rising through her
  float wave = exp(-pow((home.y + 1. - uKickT * 3.2) * 4., 2.)) * exp(-uKickT * 1.2) * 1.8;
  float big = step(.985, h1);
  // a deep gold, paler on its glints
  vec3 gold = mix(uAccent * vec3(1., .82, .55), uInk, .2 * h2 + .3 * glit);
  vec2 sz = grainSize(p, .0046, 1.5 + 1.4 * big);
  // (the title's letters burn: their grains turn to embers, cooling and going out as they rise)
  vec3 ember = mix(vec3(1., .22, .03), vec3(1., .55, .12), h2) * 1.5;
  gold = mix(gold, ember, smoothstep(0., .3, s) * uTitle);
  if (uTitle > .5) b *= mix(1., exp(-length(p - home) * .45), s);
  vCol = gold * b * (tw + glit + wave) * fade * uGain * mix(1., 1.8, big) * (1. + mix(.6, .1, uTitle) * s) * sz.y;
  gl_PointSize = sz.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}
`;

const GRAIN_FRAG = /* glsl */ `
in vec3 vCol;
void main() {
  vec2 c = gl_PointCoord - .5;
  gl_FragColor = vec4(vCol * exp(-dot(c, c) * 10.), 1.);
}
`;

/** The sign of Tanit, in grains of gold: drawn stroke by stroke through the build, scattered by the storm. */
const SIGN_VERT = /* glsl */ `
attribute float aS;
uniform float uReveal;
uniform float uSignOn;
uniform vec3 uSignC;
uniform float uSignS;
${GRAIN_GLSL}
out vec3 vCol;
void main() {
  uint u = uint(gl_VertexID) + 7777U;
  float h1 = hashU(u), h2 = hashU(u + 0x9e3779b9U), h3 = hashU(u + 0x3c6ef372U), h4 = hashU(u + 0xdaa66d2bU);
  if (uSignOn <= 0. || aS > uReveal) {
    gl_Position = vec4(2., 2., 2., 1.);
    gl_PointSize = 0.;
    return;
  }
  vec3 home = uSignC + position * uSignS;
  float s = clamp(uStorm * 1.35 - h4 * .35, 0., 1.);
  s = s * s * (3. - 2. * s);
  vec3 p = stormed(home, s, h1, h2, h3);
  // the tip of the stroke being drawn burns brightest
  float tip = exp(-(uReveal - aS) * 60.) * 4. * step(uReveal, .999);
  float tw = .7 + .3 * sin(uTime * (2. + 4. * h3) + h1 * 50.);
  vCol = mix(uAccent * vec3(1., .85, .6), uInk, .2 * h2) * (tw + tip) * uSignOn * uGain * .55;
  gl_PointSize = (1.5 + 1.4 * step(.98, h1) + 2. * min(tip, 1.)) * uScreen;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}
`;

/** The playa under her, the night sky round her, her gold light falling on the crust below. */
const SKY_FRAG = /* glsl */ `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uBeat;
${PALETTE_GLSL}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
uniform vec3 uCamM;
uniform vec3 uCamR;
uniform vec3 uCamU;
uniform vec3 uCamF;
uniform float uFocal;
uniform float uNight;
uniform float uDust;
uniform float uGlow;
${ART_LIB}
${PLAYA_GLSL}
void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  gMoon = normalize(vec3(-.55, .32, -1.));
  gDusk = normalize(vec3(-.5, 0., -.87));
  gCity = normalize(vec3(.7, 0., -.7));
  gNight = uNight;
  gStorm = uDust;
  gSnake = 0.;
  gLaser = .3 * uNight;
  gBeat = uBeat;
  gPix = 1. / (uRes.y * uFocal);
  vec3 rd = normalize(uv.x * uCamR + uv.y * uCamU + uFocal * uCamF);
  vec3 ro = uCamM;
  float tG = rd.y < -1e-5 ? -ro.y / rd.y : 1e5;
  vec3 col;
  if (tG < 3000.) {
    vec3 p = ro + rd * tG;
    vec3 alb = playaAlbedo(p, rd, tG);
    vec3 n = gGroundN;
    vec3 lit = skyLight() * (.55 + .45 * n.y);
    lit += vec3(.62, .7, .95) * 1.1 * gNight * max(dot(n, gMoon), 0.) * (1. - .8 * gStorm);
    lit += uPal1 * 1.3 * (1. - gNight) * max(dot(n, normalize(gDusk + vec3(0., .12, 0.))), 0.);
    // her gold light on the crust below her
    vec3 g = vec3(0., ${(GROUND * M).toFixed(1)}, 0.) - p;
    float d2 = dot(g, g);
    lit += uAccent * uGlow * max(dot(n, g), 0.) * inversesqrt(d2) * 2200. / (d2 + 900.);
    col = alb * lit;
    col = mix(col, playaHaze(rd), 1. - exp(-tG * .0025));
  } else {
    col = playaSky(rd);
  }
  gl_FragColor = vec4(hdrOut(col), 1.);
}
`;

/** The path of the sign of Tanit (its body, its arms with their tips turned up, its head), for its grains. */
function signGeometry() {
  const segs: [number, number, number, number][] = [
    [-0.75, -1.65, 0, 0],
    [0, 0, 0.75, -1.65],
    [0.75, -1.65, -0.75, -1.65],
    [-1, 0.3, -1, 0],
    [-1, 0, 1, 0],
    [1, 0, 1, 0.3],
  ];
  const R = 0.36, CY = 0.55;
  const lens = segs.map(([a, b, c, d]) => Math.hypot(c - a, d - b));
  const total = lens.reduce((s, l) => s + l, 0) + 2 * Math.PI * R;
  const pos = new Float32Array(SIGN_N * 3);
  const s = new Float32Array(SIGN_N);
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
  for (let i = 0; i < SIGN_N; i++) {
    let d = (i / SIGN_N) * total;
    let x = 0, y = 0, nx = 0, ny = 0;
    let k = 0;
    for (; k < segs.length && d > lens[k]; k++) d -= lens[k];
    if (k < segs.length) {
      const [a, b, c, e] = segs[k];
      const t = d / lens[k];
      x = a + (c - a) * t;
      y = b + (e - b) * t;
      nx = -(e - b) / lens[k];
      ny = (c - a) / lens[k];
    } else {
      // the circle, from its foot round
      const a = -Math.PI / 2 + d / R;
      x = Math.cos(a) * R;
      y = CY + Math.sin(a) * R;
      nx = Math.cos(a);
      ny = Math.sin(a);
    }
    const w = 0.022 * gauss();
    pos.set([x + nx * w, y + ny * w, 0.03 * gauss()], i * 3);
    s[i] = i / SIGN_N;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aS", new THREE.BufferAttribute(s, 1));
  return g;
}

/**
 * La Déesse de poussière: Tanit, colossal in the night sky over the playa, made of grains of gold dust (her head
 * sculpted in code: the disc in the crescent above her, the veil, disc earrings, collars of beads). The wind's gusts
 * tear veils of dust off her and she draws them back; a few grains always leak off downwind; the kick sends a band of
 * light up through her, the hats make grains glitter. Through a build the sign of Tanit draws itself behind her in
 * gold, its circle her halo, its arms at her shoulders; on the drop she bursts into a storm of dust whirling round
 * her, the sign with her, and gathers herself again.
 */
export const goddess: SceneGLDef = {
  id: "tanit-goddess",
  name: "La Déesse de poussière",
  tag: "Shader",
  kind: "webgl",
  energy: "calm",
  hdr: true,
  heads: (p) => (typeof p.head === "string" && p.head !== TITLE_HEAD ? [p.head] : ["tanit"]),
  description:
    "Tanit, colossale dans le ciel de nuit au-dessus de la playa, faite de grains de poussière d'or. Les rafales arrachent des voiles de poussière qu'elle reprend ; le kick fait monter une onde de lumière en elle. À la montée, le signe de Tanit se trace en or derrière elle ; au drop, elle éclate en tempête de poussière et se recompose.",
  params: [
    paletteParam("tanitNuit"),
    headParam("tanit"),
    { type: "range", key: "night", label: "Nuit", min: 0, max: 1, step: 0.05, default: 0.65 },
    { type: "range", key: "wind", label: "Rafales", min: 0, max: 1.5, step: 0.05, default: 1 },
    { type: "range", key: "gain", label: "Éclat de l'or", min: 0.2, max: 3, step: 0.05, default: 1 },
  ],
  create({ renderer, viewport, target }) {
    const pal = paletteUniforms();
    const head = headUniforms();
    const cloud = wantCloudNoise();
    const shared = {
      uTime: { value: 0 },
      uHat: { value: 0 },
      uScreen: { value: 1 },
      uResY: { value: 1080 },
      uGain: { value: 1 },
      uStorm: { value: 0 },
      uStormT: { value: 0 },
      uTitle: { value: 0 },
      uAccent: pal.uAccent,
      uInk: pal.uInk,
      uPal1: pal.uPal1,
    };

    // ---- where the grains lie: computed once a head is there
    const homeRT = new THREE.WebGLRenderTarget(SIDE, SIDE, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
    const homeMat = new THREE.ShaderMaterial({
      uniforms: { ...head, uSeed: { value: Math.random() * 100 } },
      vertexShader: "void main() { gl_Position = vec4(position.xy, 0., 1.); }",
      fragmentShader: HOME_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const homeScene = new THREE.Scene();
    const quad = new THREE.PlaneGeometry(2, 2);
    const homeMesh = new THREE.Mesh(quad, homeMat);
    homeMesh.frustumCulled = false;
    homeScene.add(homeMesh);
    const flat = new THREE.Camera();
    let homeOf: THREE.Texture | null = null;
    let wasTitle = false;

    // ---- the scene: the sky and the playa, then the grains on top
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, viewport.width / viewport.height, 0.05, 400);
    const skyU = {
      uRes: { value: new THREE.Vector2(1, 1) },
      uTime: shared.uTime,
      uBeat: { value: 0 },
      ...pal,
      ...cloud,
      uCamM: { value: new THREE.Vector3() },
      uCamR: { value: new THREE.Vector3() },
      uCamU: { value: new THREE.Vector3() },
      uCamF: { value: new THREE.Vector3() },
      uFocal: { value: 1.5 },
      uNight: { value: 0.65 },
      uDust: { value: 0 },
      uGlow: { value: 1 },
    };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: skyU,
      vertexShader: "void main() { gl_Position = vec4(position.xy, 0., 1.); }",
      fragmentShader: SKY_FRAG,
      depthTest: false,
      depthWrite: false,
      ...(target.texture.type === THREE.UnsignedByteType ? { defines: { LDR_OUT: "" } } : {}),
    });
    const sky = new THREE.Mesh(quad, skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = 0;
    scene.add(sky);

    const additive = { transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending };
    const grainU = {
      ...shared,
      ...head,
      ...cloud,
      uHome: { value: homeRT.texture },
      uKickT: { value: 9 },
      uGustDir: { value: new THREE.Vector3(1, 0, 0) },
      uGustT: { value: 99 },
      uGustStr: { value: 0 },
      uGustSeed: { value: 0 },
      uForm: { value: 0 },
      uLight: { value: new THREE.Vector3(-0.55, 0.45, 0.7).normalize() },
      uWindDir: { value: new THREE.Vector3(1, 0, 0) },
    };
    const grainMat = new THREE.ShaderMaterial({ uniforms: grainU, vertexShader: GRAIN_VERT, fragmentShader: GRAIN_FRAG, ...additive });
    const grainGeo = new THREE.BufferGeometry();
    grainGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const grains = new THREE.Points(grainGeo, grainMat);
    grains.frustumCulled = false;
    grains.renderOrder = 2;
    scene.add(grains);

    const signU = {
      ...shared,
      uReveal: { value: 0 },
      uSignOn: { value: 0 },
      uSignC: { value: SIGN_C.clone() },
      uSignS: { value: SIGN_S },
    };
    const signMat = new THREE.ShaderMaterial({ uniforms: signU, vertexShader: SIGN_VERT, fragmentShader: GRAIN_FRAG, ...additive });
    const signGeo = signGeometry();
    const sign = new THREE.Points(signGeo, signMat);
    sign.frustumCulled = false;
    sign.renderOrder = 1;
    scene.add(sign);

    const cadrage = new Cadrage(FRAMINGS, 3);
    let lastSeen = -1e9;
    let dropT = 99;
    let gustNext = 2;
    let reveal = 0;
    let signOn = 0;
    const windDir = new THREE.Vector3();
    const fwd = new THREE.Vector3();

    return {
      resize(v) {
        camera.aspect = v.width / v.height;
        camera.updateProjectionMatrix();
      },
      render(f, p, dt) {
        applyPalette(pal, p.palette);
        const bar = f.bpm > 0 ? 240 / f.bpm : 2;
        const build = f.section === "build" ? f.buildProgress : 0;
        // back on screen: a new framing, she forms again out of the dust
        if (f.time - lastSeen > 1.5) {
          cadrage.reset(Math.random() * 100);
          grainU.uForm.value = 0;
          const a = Math.random() * Math.PI * 2;
          windDir.set(Math.cos(a), 0, Math.sin(a) * 0.5).normalize();
          dropT = 99;
          reveal = 0;
          signOn = 0;
        }
        lastSeen = f.time;
        shared.uTime.value += dt;
        shared.uHat.value = f.onsetPulse;
        shared.uGain.value = num(p.gain, 1) * (0.9 + 0.25 * f.bass);
        skyU.uBeat.value = f.beatPulse;
        skyU.uNight.value = num(p.night, 0.65);

        // ---- her head: once its grid is there, her grains are laid on it (and she forms)
        const title = p.head === TITLE_HEAD;
        if (title !== wasTitle) {
          wasTitle = title;
          cadrage.reset(Math.random() * 100);
          homeOf = null;
        }
        shared.uTitle.value = title ? 1 : 0;
        setHead(head, typeof p.head === "string" ? p.head : "tanit", "", p);
        const tex = head.uHeadTex.value as THREE.Texture;
        const on = head.uHeadOn.value as number;
        if ((on === 1 || on === 2) && tex !== homeOf) {
          homeOf = tex;
          const prev = renderer.getRenderTarget();
          renderer.setRenderTarget(homeRT);
          renderer.render(homeScene, flat);
          renderer.setRenderTarget(prev);
          grainU.uForm.value = 0;
        }
        if (homeOf) grainU.uForm.value = Math.min(1, (grainU.uForm.value as number) + dt / (bar * 2));

        // ---- the gusts: now and then; none through a build (her sign is drawing itself round her) nor in the storm
        const wind = num(p.wind, 1);
        grainU.uGustT.value = (grainU.uGustT.value as number) + dt;
        gustNext -= dt;
        if (gustNext <= 0 && f.section !== "drop" && f.section !== "build") {
          gustNext = 5 + Math.random() * 6;
          const a = Math.atan2(windDir.z, windDir.x) + (Math.random() - 0.5) * 0.9;
          (grainU.uGustDir.value as THREE.Vector3).set(Math.cos(a), 0.15 * (Math.random() - 0.3), Math.sin(a)).normalize();
          grainU.uGustT.value = 0;
          grainU.uGustStr.value = wind * (0.55 + 0.35 * Math.random() + 0.2 * build) * (title ? 0.5 : 1);
          grainU.uGustSeed.value = Math.random() * 10;
        }
        (grainU.uWindDir.value as THREE.Vector3).copy(windDir);

        // ---- the kick
        grainU.uKickT.value = f.beat ? 0 : (grainU.uKickT.value as number) + dt;

        // ---- the drop: she bursts into a storm of dust, whirls round for two bars, and gathers herself over three
        if (f.drop) {
          dropT = 0;
          cadrage.request("drop");
        }
        dropT += dt;
        const rise = f.safeFlash ? 0.8 : 0.3;
        const hold = bar * 2;
        const storm = dropT < rise ? dropT / rise : dropT < hold ? 1 : Math.max(0, 1 - (dropT - hold) / (bar * 3));
        shared.uStorm.value = storm;
        shared.uStormT.value = Math.min(dropT, hold + bar * 3);
        skyU.uDust.value = 0.45 * storm;

        // ---- the sign of Tanit: drawn through the build, whole on the drop, gone with the storm; over the title, drawn
        // as it appears and drawn again after each drop
        (signU.uSignC.value as THREE.Vector3).copy(title ? SIGN_TITLE_C : SIGN_C);
        signU.uSignS.value = title ? SIGN_TITLE_S : SIGN_S;
        if (title) {
          if (dropT < hold) reveal = 1;
          else if (dropT < hold + bar * 3) reveal = 0;
          else reveal = Math.min(1, reveal + dt / (bar * 4));
          signOn = dropT < hold + bar * 3 ? Math.max(0, 1 - Math.max(0, dropT - hold) / (bar * 2)) : 1;
        } else if (f.section === "build") {
          reveal = Math.max(reveal, Math.min(1, f.buildProgress * 1.1));
          signOn = Math.min(1, signOn + dt);
        } else if (f.section === "drop" || dropT < hold) {
          reveal = 1;
          signOn = Math.max(0, signOn - dt / (bar * 4));
        } else {
          signOn = Math.max(0, signOn - dt / (bar * 2));
          if (signOn === 0) reveal = 0;
        }
        signU.uReveal.value = reveal;
        signU.uSignOn.value = signOn * (1 + 1.5 * Math.max(0, 1 - dropT / bar));
        // her glow on the playa
        skyU.uGlow.value = (0.8 + 0.5 * f.beatPulse) * (grainU.uForm.value as number) * (1 - 0.5 * storm) + 0.6 * signOn;

        // ---- the camera: in front through the build (the sign), wide on the drop (the whirlwind)
        if (!title && f.section === "build" && signOn < 0.05) cadrage.request("sign");
        cadrage.allow = (fr) =>
          title
            ? fr.tag === "title"
            : fr.tag === "title"
              ? false
              : fr.tag === "drop"
                ? dropT < bar * 4
                : fr.tag === "sign"
                  ? f.section === "build" || f.section === "drop"
                  : f.section !== "build";
        cadrage.update(f, dt);
        camera.position.copy(cadrage.pos);
        camera.lookAt(cadrage.target);
        const fov = 2 * Math.atan(0.5 / cadrage.focal);
        if (Math.abs(camera.fov - THREE.MathUtils.radToDeg(fov)) > 0.01) {
          camera.fov = THREE.MathUtils.radToDeg(fov);
          camera.updateProjectionMatrix();
        }
        camera.updateMatrixWorld();
        const e = camera.matrixWorld.elements;
        (skyU.uCamR.value as THREE.Vector3).set(e[0], e[1], e[2]);
        (skyU.uCamU.value as THREE.Vector3).set(e[4], e[5], e[6]);
        (skyU.uCamF.value as THREE.Vector3).copy(fwd.set(-e[8], -e[9], -e[10]));
        // the camera over the playa, in metres
        (skyU.uCamM.value as THREE.Vector3).set(camera.position.x * M, (camera.position.y + GROUND) * M, camera.position.z * M);
        skyU.uFocal.value = cadrage.focal;
        (skyU.uRes.value as THREE.Vector2).set(target.width, target.height);
        shared.uScreen.value = target.height / 1080;
        shared.uResY.value = target.height;

        const auto = renderer.autoClear;
        renderer.autoClear = false;
        renderer.render(scene, camera);
        renderer.autoClear = auto;
      },
      dispose() {
        homeRT.dispose();
        homeMat.dispose();
        quad.dispose();
        skyMat.dispose();
        grainMat.dispose();
        grainGeo.dispose();
        signMat.dispose();
        signGeo.dispose();
      },
    };
  },
};

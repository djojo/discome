import * as THREE from "three";

/**
 * Dust: what the grains of the Tanit world's figures share (taken from the goddess, art/goddess.ts, which keeps her
 * own): a grain's size on screen, its twinkle and its glints on the hats, and the light falling on it from the
 * scene's lights (flames, LEDs, torches), the moon outlining it from behind.
 * For a THREE.Points ShaderMaterial (its projectionMatrix, viewMatrix, cameraPosition) sharing the scene's uniforms
 * (uTime, uHat, uRes, the palette); each object brings its own lights.
 */
export const DUST_NL = 32;

export const DUST_GLSL = /* glsl */ `
uniform float uTime;
uniform float uHat;
uniform vec2 uRes;
uniform vec3 uAccent;
uniform vec3 uInk;
uniform vec3 uPal1;
uniform vec3 uBase;
/** The scene's lights: position and reach (m; 0: off), and colour × intensity. */
uniform vec4 uLight[${DUST_NL}];
uniform vec3 uLightC[${DUST_NL}];
/** The moon: toward it, and its light (outlining the figures from behind). */
uniform vec3 uMoonD;
uniform vec3 uMoonC;
/** The wind (m/s): where the grains leaking off a figure drift. */
uniform vec3 uWindV;
/** Overall brightness, and the spacing of the grains on a surface (m). */
uniform float uGain;
uniform float uSpacing;
/** 0: the dust's own gold; 1: pale, taking the colour of the light on it (LEDs). */
uniform float uPale;
/** Grains nearer the eye than x fade out by y (m): a body close up does not become a wall of glitter. */
uniform vec2 uNear;

float hashU(uint x) {
  x ^= x >> 16; x *= 0x7feb352dU; x ^= x >> 15; x *= 0x846ca68bU; x ^= x >> 16;
  return float(x) / 4294967295.;
}

/**
 * A grain's size on screen and how much of its light it keeps: grains uSpacing apart never leave gaps close up, and the
 * light per pixel stays the same however near or far (far off they overlap, dimmer).
 */
vec2 grainSize(vec3 p, float minPx) {
  float z = -(viewMatrix * vec4(p, 1.)).z;
  float px = uSpacing * projectionMatrix[1][1] * .5 * uRes.y / max(z, .05);
  float size = max(minPx, 1.35 * px);
  float k = 1.35 * px / size;
  return vec2(size, min(k * k, 1.) * 1.5);
}

/** How much of a grain at p is left, near the eye (uNear). */
float nearFade(vec3 p) { return smoothstep(uNear.x, uNear.y, -(viewMatrix * vec4(p, 1.)).z); }

/** A light's reach: falling as 1 / (1 + d²/r²), and gone by 3 r. */
float dustReach(float d2, float r) { float w = max(1. - d2 / (9. * r * r), 0.); return w * w / (1. + d2 / (r * r)); }

/** The light of the scene's lights on a grain at p, its surface facing n. */
vec3 dustLight(vec3 p, vec3 n) {
  vec3 c = vec3(0.);
  for (int i = 0; i < ${DUST_NL}; i++) {
    vec4 L = uLight[i];
    if (L.w <= 0.) continue;
    vec3 v = L.xyz - p;
    float d2 = dot(v, v);
    float w = dustReach(d2, L.w);
    if (w <= 0.) continue;
    c += uLightC[i] * w * (.2 + .8 * max(dot(n, v) * inversesqrt(d2 + 1e-4), 0.));
  }
  return c;
}

/** The dust's own colour: a pale gold, some grains paler, some deeper (paler still with uPale). */
vec3 dustTint(float h) { return mix(mix(uInk, uAccent * vec3(1., .85, .6), .35 + .45 * h), vec3(.8 + .2 * h), uPale); }
`;

export const DUST_FRAG = /* glsl */ `
in vec3 vCol;
void main() {
  vec2 c = gl_PointCoord - .5;
  gl_FragColor = vec4(vCol * exp(-dot(c, c) * 10.), 1.);
}
`;

/**
 * How grains are drawn over the scene: their light added to its, its alpha (a depth of field's depth, a mask) kept;
 * behind what the scene drew when it writes its depth (defineShaderScene's depth).
 */
export function dustBlend(depth = false): THREE.ShaderMaterialParameters {
  return {
    transparent: true,
    depthWrite: false,
    depthTest: depth,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  };
}

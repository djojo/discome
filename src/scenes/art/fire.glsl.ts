import { N_EMBERS } from "./tanit";

/**
 * Fire for the Tanit world: its colour by heat, the jets of the flame cannons (art cars, the octopus), the embers
 * carried up by the wind (computed once a frame on the CPU: tanit.ts, Embers) and the light a fire throws round it.
 * Needs ART_LIB and PLAYA_GLSL (gPix, the clouds' noise for the turbulence).
 */
export const FIRE_GLSL = /* glsl */ `
/** Fire's colour by heat (0..1): a dull red, orange, yellow, a white heart. Linear light, up to ~6. */
vec3 fireRamp(float k) {
  k = clamp(k, 0., 1.);
  vec3 c = vec3(1., .2, .03) * smoothstep(0., .3, k) + vec3(.9, .45, .05) * smoothstep(.25, .65, k) + vec3(.7, .75, .6) * smoothstep(.6, 1., k);
  return c * (.35 + 5. * k * k * k);
}

/**
 * A jet of flame shot straight up from b: age = seconds since the valve opened, on = how long it stays open, h = how
 * high it reaches (m), seed = its own turbulence. The column shoots up in a quarter of a second; once the valve closes
 * it lifts off, swells into a ball and burns out. rgb: its light, a: how much of what lies behind still shows.
 */
vec4 flameJet(vec3 ro, vec3 rd, vec3 b, float age, float on, float h, float seed, float tmax) {
  float after = max(age - on, 0.);
  if (age < 0. || after > 1.2) return vec4(0., 0., 0., 1.);
  float v = h / .22;
  // once the valve closes the column lifts off from the nozzle and its top rolls up into a ball
  float y1 = min(h, age * v) + after * 5.;
  float y0 = after * 7.;
  if (y0 >= y1) return vec4(0., 0., 0., 1.);
  float swell = 1. + 1.6 * smoothstep(0., .6, after);
  float R = (.3 + .16 * y1) * swell;
  // the ray against the column's cylinder and its height
  vec2 oc = ro.xz - b.xz;
  float A = dot(rd.xz, rd.xz), B = dot(oc, rd.xz), C = dot(oc, oc) - R * R;
  float disc = B * B - A * C;
  if (disc < 0. || A < 1e-6) return vec4(0., 0., 0., 1.);
  disc = sqrt(disc);
  float t0 = (-B - disc) / A, t1 = (-B + disc) / A;
  float ya = b.y + y0 - .5, yb = b.y + y1 + R * .6;
  if (abs(rd.y) > 1e-4) {
    float s0 = (ya - ro.y) / rd.y, s1 = (yb - ro.y) / rd.y;
    t0 = max(t0, min(s0, s1));
    t1 = min(t1, max(s0, s1));
  }
  t0 = max(t0, .05);
  t1 = min(t1, tmax);
  if (t0 >= t1) return vec4(0., 0., 0., 1.);
  float heat = exp(-after * 3.2);
  const int STEPS = 12;
  float ds = (t1 - t0) / float(STEPS);
  float t = t0 + ds * hash12(gl_FragCoord.xy + seed);
  vec3 L = vec3(0.);
  float T = 1.;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * t - b;
    float yy = p.y;
    float k = clamp((yy - y0) / max(y1 - y0, .01), 0., 1.);
    float r = (.14 + .15 * max(yy, 0.)) * swell * (1. + .7 * smoothstep(.55, 1., k));
    // licks of flame: two octaves of turbulence rushing up, ragging the column's edge
    vec3 q = p - vec3(0., age * 6., 0.);
    float n1 = textureLod(uCloudTex, q * vec3(.45, .18, .45) + seed * .17, 0.).r;
    float n2 = textureLod(uCloudTex, q * vec3(1.3, .5, 1.3) + seed * .31, 0.).b;
    float n = n1 * .6 + n2 * .5;
    float d = length(p.xz) / r * (1.15 - .5 * n2);
    float prof = exp(-d * d * 1.8) * smoothstep(y0 - .5, y0 + 1., yy) * (1. - smoothstep(y1 - .3, y1 + R * .6, yy));
    if (prof > .01) {
      // (propane burns clean: as it cools the ball thins out rather than turning to smoke)
      float dens = prof * smoothstep(.2, .7, n) * 2.2 * (.25 + .75 * heat);
      float hk = clamp(prof * (1.2 - .7 * k) * heat * (.35 + .9 * n), 0., 1.);
      L += T * fireRamp(hk) * dens * ds * 1.6;
      T *= exp(-dens * ds * .04);
    }
    t += ds;
  }
  return vec4(L, T);
}

#define N_EMB ${N_EMBERS}
uniform vec4 uEmb[N_EMB];
uniform vec4 uEmbBound;
/** The embers flying up from the fires: each a glowing point, a pixel wide at least, its glow kept as it shrinks. */
vec3 embersO(vec3 ro, vec3 rd, float tmax) {
  if (uEmbBound.w <= 0.) return vec3(0.);
  vec3 oc = ro - uEmbBound.xyz;
  float bb = dot(oc, rd), cc = dot(oc, oc) - uEmbBound.w * uEmbBound.w;
  if (cc > 0. && (bb > 0. || bb * bb < cc)) return vec3(0.);
  vec3 col = vec3(0.);
  for (int i = 0; i < N_EMB; i++) {
    vec4 e = uEmb[i];
    if (e.w <= 0.) continue;
    vec3 v = e.xyz - ro;
    float tc = dot(v, rd);
    if (tc < .2 || tc > tmax) continue;
    float d2 = max(dot(v, v) - tc * tc, 0.);
    const float S = .02;
    float s = max(S, tc * gPix * .9);
    float k = S / s;
    col += fireRamp(.3 + .55 * e.w) * e.w * exp(-d2 / (s * s)) * k * k * 2.5;
  }
  return col;
}
`;

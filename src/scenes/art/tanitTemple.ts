import { defineShaderScene } from "../shader/defineShaderScene";
import { paletteParam } from "../palettes";
import { num } from "../utils";
import { ART_LIB } from "./lib.glsl";
import { CAMERA_GLSL, type Framing } from "./camera";
import { wantCloudNoise } from "./cloudnoise";
import { PLAYA_GLSL } from "./playa.glsl";
import { FIRE_GLSL } from "./fire.glsl";
import { Embers, emberUniforms } from "./tanit";

/**
 * Framings round the temple (metres; the sign faces +z: its body an A-frame 18 m wide and 16 m high, its arms a beam at
 * 16 m, its head a ring up to 28 m).
 */
const FRAMINGS: Framing[] = [
  // in front: the sign
  { az: 0, el: -0.1, dist: 58, target: [0, 13, 0], focal: 1.5, weight: 3 },
  { az: 0.08, el: -0.03, dist: 95, target: [0, 12, 0], focal: 1.75, weight: 2 },
  { az: 0.7, el: -0.15, dist: 45, target: [0, 11, 0], focal: 1.5, weight: 2 },
  // low by its wall, its cut-outs glowing
  { az: -0.35, el: -0.3, dist: 24, target: [0, 9, 0], focal: 1.3, weight: 2 },
  // inside, among the candles, looking up at the lattice and the ring
  { az: 0.2, el: -1.33, dist: 10.5, target: [0, 12, 0], focal: 1.1, weight: 2, tag: "inside" },
];

type State = { seed: number; burnT: number; embers: Embers };
const states = new WeakMap<object, State>();
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/**
 * Le Temple de Tanit: the camp's temple has the shape of the sign of Tanit, a pavilion standing on the playa: its body
 * an A-frame of pale wood whose walls are cut into crescents and palmettes, its arms a long beam whose ends turn up, its
 * head a great ring with a crescent moon hanging in it. Candles burn on the floor inside, their light pouring out
 * through the cut-outs. In the breakdown it burns, slowly, without a sound: the fire creeps up its walls, the cut-outs
 * widen as the wood chars, and its embers rise to the stars.
 */
export const tanitTemple = defineShaderScene({
  id: "tanit-temple",
  name: "Le Temple de Tanit",
  energy: "calm",
  hdr: true,
  renderScale: 0.7,
  camera: { framings: FRAMINGS, glideBars: 4 },
  description:
    "Le temple du camp, en forme de signe de Tanit : un pavillon de bois clair découpé de croissants et de palmettes, une poutre aux bras relevés, un grand anneau où pend un croissant de lune, des bougies à l'intérieur. Au break, il brûle lentement, en silence, ses braises montent vers les étoiles.",
  params: [
    paletteParam("tanitNuit"),
    { type: "range", key: "night", label: "Nuit", min: 0, max: 1, step: 0.05, default: 0.95 },
    {
      type: "select",
      key: "burn",
      label: "Feu",
      options: [
        { value: "breakdown", label: "Au break" },
        { value: "now", label: "Dès le début" },
        { value: "never", label: "Jamais" },
      ],
      default: "breakdown",
    },
  ],
  uniforms: () => ({
    ...wantCloudNoise(),
    ...emberUniforms(),
    uNight: { value: 0.95 },
    uBurnY: { value: -5 },
    uFire: { value: 0 },
    uCandle: { value: 1 },
  }),
  update(u, f, p, dt, ctx) {
    const bar = f.bpm > 0 ? 240 / f.bpm : 2;
    let s = states.get(u);
    if (!s || s.seed !== u.uSeed.value) {
      states.set(u, (s = { seed: u.uSeed.value as number, burnT: -1, embers: new Embers() }));
      if (p.burn === "now") s.burnT = bar * 2;
    }
    u.uNight.value = num(p.night, 0.95);
    // the burn: lit in a breakdown (or from the start), it climbs the temple over twenty bars and burns on
    if (s.burnT < 0 && p.burn === "breakdown" && f.section === "breakdown") s.burnT = 0;
    if (s.burnT >= 0) {
      s.burnT += dt;
      const t = s.burnT;
      u.uBurnY.value = 30 * Math.min(1, t / (bar * 20)) - 1.5;
      u.uFire.value = Math.min(1, t / (bar * 2)) * (t < bar * 32 ? 1 : Math.max(0.35, 1 - (t - bar * 32) / (bar * 16)));
      // its embers rising to the stars
      if (Math.random() < dt * 14) s.embers.spawn(rnd(-8, 8), rnd(1, Math.max(2, (u.uBurnY.value as number) + 2)), rnd(-4, 4), 1, 1.5, 4);
    } else {
      u.uBurnY.value = -5;
      u.uFire.value = 0;
    }
    s.embers.step(u, dt, 1.2, -0.4);
    // not inside once it burns
    const burning = s.burnT >= 0;
    if (ctx.camera) ctx.camera.allow = (fr) => fr.tag !== "inside" || !burning;
    // the candles: still, a slow breath, a flicker on the hats
    u.uCandle.value = (0.9 + 0.1 * Math.sin(ctx.time * 0.5)) * (1 + 0.15 * f.onsetPulse) * (1 - 0.7 * (u.uFire.value as number));
  },
  fragment: /* glsl */ `
uniform float uNight;
uniform float uBurnY;
uniform float uFire;
uniform float uCandle;
${ART_LIB}
${CAMERA_GLSL}
${PLAYA_GLSL}
${FIRE_GLSL}

// the temple, in metres, the sign facing +z
const float BW = 9.;    // half its base
const float AH = 16.;   // its apex
const float HD = 5.;    // half its depth
const float RY = 22.5;  // the ring's centre
const float RR = 4.8;   // the ring's radius
const vec3 CANDLE = vec3(1., .62, .28);

/** The body: an A-frame, a triangle (base 2 BW, apex AH) drawn through the depth. */
float bodyProxy(vec3 p) {
  vec2 n = normalize(vec2(AH, BW));
  float d2 = max(-p.y, dot(vec2(abs(p.x), p.y), n) - AH * BW / length(vec2(AH, BW)));
  return max(d2, abs(p.z) - HD);
}

/** The arms (the beam, its ends turned up) and the head (the ring, on a post, a crescent moon hanging in it). */
float crownD(vec3 p) {
  float d = sdBox(p - vec3(0., AH + .25, 0.), vec3(13., .55, .8));
  d = min(d, sdBox(vec3(abs(p.x), p.y, p.z) - vec3(12.55, AH + 1.8, 0.), vec3(.55, 1.6, .8)));
  d = min(d, sdBox(p - vec3(0., AH + 1.1, 0.), vec3(.45, .6, .6)));
  vec2 rq = vec2(length(p.xy - vec2(0., RY)) - RR, p.z);
  d = min(d, sdBox(vec3(rq, 0.), vec3(.6, .7, 1.)));
  // the crescent in the ring, horns up
  vec2 c = p.xy - vec2(0., RY - .6);
  float cr = max(length(c) - 2.6, 2.35 - length(c - vec2(0., 1.15)));
  d = min(d, max(cr, abs(p.z) - .3));
  return d;
}

/** The cut-outs of a panel (panel coordinates in metres): crescents and palmettes in turn, a holes' distance. */
float cutouts(vec2 uv) {
  const float S = 1.9;
  vec2 id = floor(uv / S);
  vec2 c = (fract(uv / S) - .5) * S;
  if (mod(id.x + id.y, 2.) < .5) {
    // a crescent, horns up
    return max(length(c + vec2(0., .1)) - .58, .52 - length(c - vec2(0., .14)));
  }
  // a palmette: five lobes fanned out over a little stem
  float d = sdBox(vec3(c - vec2(0., -.45), 0.), vec3(.05, .25, 1.));
  for (int i = -2; i <= 2; i++) {
    vec2 q = rot(float(i) * .42) * (c - vec2(0., -.25));
    d = min(d, length((q - vec2(0., .38)) / vec2(.12, .34)) * .12 - .12);
  }
  return d;
}

float gChar;
float gBP;
float templeD(vec3 p) {
  gBP = bodyProxy(p);
  float d;
  if (gBP > .6) d = gBP - .3;
  else {
    // the walls: a skin of plywood, the floor left open; the doors through the gables
    float wall = max(abs(gBP + .12) - .12, .15 - p.y);
    bool gable = abs(p.z) > HD - .4;
    vec2 uv = gable ? p.xy : vec2(p.z, p.y);
    float holes = cutouts(uv + vec2(.95, .4)) - .35 * gChar;
    float door = sdBox(vec3(p.x, p.y - 2.5, 0.), vec3(1.6, 2.5, 1.));
    door = min(door, length(p.xy - vec2(0., 5.)) - 1.6);
    holes = gable ? min(holes, door) : holes;
    d = max(wall, -holes);
  }
  return min(d, crownD(p));
}

float charAt(float y) { return clamp((uBurnY - y) / 7., 0., 1.); }

/** Four warm floodlights on the playa round it, aimed up at its walls (they dim as the fire takes over). */
vec3 floods(vec3 p, vec3 n) {
  vec3 c = vec3(0.);
  for (int i = 0; i < 4; i++) {
    float a = float(i) * 1.5708;
    vec3 lp = vec3(sin(a) * 14., .4, cos(a) * 11.);
    vec3 l = lp - p;
    float d2 = dot(l, l);
    c += max(dot(n, l * inversesqrt(d2)), 0.) * 110. / (d2 + 60.);
  }
  return vec3(1., .74, .48) * c * (1. - .8 * uFire);
}

/** The light inside: the candles on the floor (fire, once it burns). */
vec3 innerLight(vec3 p) {
  vec3 c = CANDLE * uCandle * (1.4 * exp(-p.y * .16) + .25);
  return mix(c, vec3(1., .45, .12) * 2.2 * uFire, charAt(p.y) > 0. ? 1. : 0.);
}

/** The candles on the floor inside, rows of them: each a small flame, seen where the ray crosses their height. */
vec3 candles(vec3 ro, vec3 rd, float tmax) {
  const float CY = .45;
  if (abs(rd.y) < 1e-4) return vec3(0.);
  float t = (CY - ro.y) / rd.y;
  if (t < .3 || t > tmax) return vec3(0.);
  vec3 p = ro + rd * t;
  if (bodyProxy(vec3(p.x, 1., p.z)) > -.8) return vec3(0.);
  const float G = 1.1;
  // the four cells round the nearest corner
  vec2 cell = floor(p.xz / G - .5);
  vec3 col = vec3(0.);
  for (int j = 0; j <= 1; j++)
    for (int i = 0; i <= 1; i++) {
      vec2 cc = cell + vec2(float(i), float(j));
      vec2 o = (cc + .25 + .5 * vec2(hash12(cc), hash12(cc + 3.1))) * G;
      vec3 cp = vec3(o.x, CY + .05 * sin(uTime * (3. + 2. * hash12(cc + 7.)) + hash12(cc) * 9.), o.y);
      vec3 v = cp - ro;
      float tc = dot(v, rd);
      if (tc < .2 || tc > tmax) continue;
      float d2 = max(dot(v, v) - tc * tc, 0.);
      float w = max(.03, tc * gPix);
      col += CANDLE * uCandle * exp(-d2 / (w * w)) * (.03 / w) * (.03 / w) * 6.;
    }
  return col;
}

/** The slow fire: flames creeping up the walls, torn by the turbulence; a thin smoke above. */
vec4 fireO(vec3 ro, vec3 rd, float tmax) {
  if (uFire <= .01) return vec4(0., 0., 0., 1.);
  vec3 bmin = vec3(-16., 0., -9.), bmax = vec3(16., 40., 9.);
  vec3 m = 1. / rd;
  vec3 ta = (bmin - ro) * m, tb = (bmax - ro) * m;
  vec3 tmn = min(ta, tb), tmx = max(ta, tb);
  float t0 = max(max(tmn.x, tmn.y), max(tmn.z, .2)), t1 = min(min(min(tmx.x, tmx.y), tmx.z), tmax);
  if (t0 >= t1) return vec4(0., 0., 0., 1.);
  const int S = 26;
  float ds = (t1 - t0) / float(S);
  float t = t0 + ds * hash12(gl_FragCoord.xy + 3.1);
  vec3 L = vec3(0.);
  float T = 1.;
  for (int i = 0; i < S; i++) {
    vec3 p = ro + rd * t;
    float n = textureLod(uCloudTex, p * vec3(.06, .03, .06) - vec3(0., uTime * .22, 0.), 0.).r;
    float n2 = textureLod(uCloudTex, p * vec3(.17, .07, .17) - vec3(0., uTime * .6, 0.), 0.).b;
    vec3 lo = p - vec3(0., 2.5, 0.);
    float near = min(abs(bodyProxy(p)), crownD(p));
    float below = min(abs(bodyProxy(lo)), crownD(lo));
    float burning = 1. - smoothstep(uBurnY - 1., uBurnY + 3., p.y - 1.5);
    float lick = (exp(-near * 1.2) + .5 * exp(-below * .8)) * burning;
    float turb = smoothstep(.45, .8, n * .55 + n2 * .55);
    float dens = lick * turb * turb * uFire;
    if (dens > .01) {
      float heat = clamp(dens * (1.1 - p.y / 40.) * (.4 + .8 * n2), 0., 1.);
      L += T * fireRamp(heat) * dens * ds * .12;
      T *= exp(-dens * ds * .03);
    }
    t += ds;
  }
  return vec4(L, T);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - .5 * uRes) / uRes.y;
  gMoon = normalize(vec3(.5, .35, -1.));
  gDusk = normalize(vec3(-.7, 0., -.7));
  gCity = normalize(vec3(-.6, 0., -1.));
  gNight = uNight;
  gStorm = 0.;
  gSnake = 0.;
  gLaser = 0.;
  gBeat = 0.;
  gPix = 1. / (uRes.y * uFocal);
  vec3 ro = uCamPos;
  ro.y = max(ro.y, 1.2);
  vec3 rd = lookAt(ro, uCamTarget) * normalize(vec3(uv, uFocal));
  gChar = 0.;

  float tG = rd.y < -1e-5 ? -ro.y / rd.y : 1e5;
  float tHit = tG < 3000. ? tG : 1e4;

  // ---- the temple, marched in its box; the candlelight inside it gathered on the way
  vec3 glow = vec3(0.);
  bool hit = false;
  vec3 bmin = vec3(-14., 0., -HD - 1.), bmax = vec3(14., RY + RR + 1., HD + 1.);
  vec3 m = 1. / rd;
  vec3 ta = (bmin - ro) * m, tb = (bmax - ro) * m;
  vec3 tmn = min(ta, tb), tmx = max(ta, tb);
  float te = max(max(tmn.x, tmn.y), max(tmn.z, 0.)), tx = min(min(tmx.x, tmx.y), tmx.z);
  float t = te;
  if (te < tx && te < tHit) {
    tx = min(tx, tHit);
    for (int i = 0; i < 150; i++) {
      vec3 p = ro + rd * t;
      gChar = charAt(p.y);
      float d = templeD(p);
      if (d < .0015 * t) { hit = true; break; }
      float st = clamp(d, .03, 1.);
      if (gBP < 0.) glow += innerLight(p) * st * .045;
      t += st;
      if (t > tx) break;
    }
  }
  vec3 col;
  if (hit) {
    tHit = t;
    vec3 p = ro + rd * t;
    const vec2 e = vec2(1., -1.) * .004;
    vec3 n = normalize(e.xyy * templeD(p + e.xyy) + e.yyx * templeD(p + e.yyx) + e.yxy * templeD(p + e.yxy) + e.xxx * templeD(p + e.xxx));
    templeD(p);
    // the walls' inner faces catch the candles' light
    vec2 nb = normalize(vec2(AH, BW));
    vec3 outN = abs(p.z) > HD - .4 ? vec3(0., 0., sign(p.z)) : vec3(sign(p.x) * nb.x, nb.y, 0.);
    float into = -dot(n, outN);
    vec3 wood = vec3(.66, .52, .36);
    vec3 lit = innerLight(p) * 1.3 * smoothstep(-.1, .6, into) * step(gBP, .5);
    lit += vec3(.62, .7, .95) * .55 * gNight * max(dot(n, gMoon), 0.) + skyLight() * .5;
    lit += floods(p, n);
    lit += vec3(1., .5, .15) * 1.2 * uFire * (.5 + .5 * max(dot(n, normalize(vec3(0., 8., 0.) - p)), 0.));
    col = wood * lit;
    float ch = charAt(p.y);
    if (ch > 0.) {
      float n1 = textureLod(uCloudTex, p * .23 + vec3(0., -uTime * .15, 0.), 0.).g;
      float heat = ch * (.35 + .8 * n1) * (1. - .55 * smoothstep(.5, 1., ch)) * uFire;
      col = mix(col, vec3(.02, .015, .01), smoothstep(0., .45, ch));
      col += fireRamp(clamp(heat, 0., 1.)) * .8;
    }
  } else if (tG < 3000.) {
    vec3 p = ro + rd * tG;
    vec3 alb = playaAlbedo(p, rd, tG);
    vec3 n = gGroundN;
    vec3 lit = skyLight() * (.55 + .45 * n.y);
    lit += vec3(.62, .7, .95) * 1.1 * gNight * max(dot(n, gMoon), 0.);
    // the candlelight inside, the fire round it
    float inside = bodyProxy(vec3(p.x, 1., p.z));
    lit += CANDLE * uCandle * (inside < 0. ? 1.6 : 35. / (dot(p.xz, p.xz) + 40.));
    lit += floods(p, n) * .5;
    vec3 g = vec3(0., 8., 0.) - p;
    lit += vec3(1., .45, .14) * uFire * 1500. / (dot(g, g) + 300.);
    col = alb * lit;
    col = mix(col, playaHaze(rd), 1. - exp(-tG * .0025));
  } else {
    col = playaSky(rd);
  }
  col += glow;
  col += candles(ro, rd, tHit);
  vec4 fi = fireO(ro, rd, tHit);
  col = col * fi.a + fi.rgb;
  col += embersO(ro, rd, tHit);
  gl_FragColor = vec4(hdrOut(col), 1.);
}
`,
});

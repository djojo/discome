/**
 * The playa of the Tanit world, shared by its scenes: the dry lake bed and its crust of cracked plates, the sky over
 * it (the dusk's rose low toward the sunset, then the night: the Milky Way, the stars, a crescent moon, Tanit's), the
 * ranges ringing it, the city's lights on the horizon and its lasers, the dust (snakes along the ground, dust devils,
 * the whiteout of a storm) and the lights that live in it.
 * Needs ART_LIB and the palette; the dust samples the clouds' 3D noise (cloudnoise.ts: the scene calls
 * wantCloudNoise() and spreads its uniforms).
 * The scene sets the g* globals below before calling anything.
 */
export const PLAYA_GLSL = /* glsl */ `
uniform highp sampler3D uCloudTex;
uniform float uCloudReady;

// ---- the state of the playa (the scene sets it in main)
vec3 gMoon = vec3(0., .2, -1.);   // the moon's direction (normalised by the scene)
vec3 gDusk = vec3(0., 0., -1.);   // toward the sunset (horizontal)
vec3 gCity = vec3(1., 0., 0.);    // toward the city (horizontal)
float gNight = 1.;                // 0 dusk .. 1 deep night
float gStorm = 0.;                // 0 clear .. 1 whiteout
float gSnake = .5;                // the dust drifting along the ground
vec2 gWindDir = vec2(1., 0.);     // where the wind blows (xz)
float gWindOff = 0.;              // how far it has carried the dust (m)
float gPix = .001;                // the angle of one pixel (rad): finer detail fades out
float gBeat = 0.;                 // the kick (lights only)
float gLaser = 0.;                // the city's lasers: 0 off .. 1

float depthOut(float t) { return t / (t + 10.); }

float vn2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}

// ---------------------------------------------------------------------------------------------------------------- sky
/** The Milky Way: a band of milky light with its dark lanes. */
float milkyWay(vec3 rd) {
  vec3 pole = normalize(vec3(.07, -.93, -.37));
  float b = dot(rd, pole);
  float band = exp(-b * b * 14.);
  if (band < .02) return 0.;
  float n = textureLod(uCloudTex, rd * .55 + vec3(.2, .4, .1), 0.).g;
  float lane = textureLod(uCloudTex, rd * 1.3 + vec3(.6, .1, .3), 0.).r;
  float core = exp(-b * b * 70.);
  return band * (.35 + .9 * n * n) * (1. - .8 * smoothstep(.45, .75, lane) * core) + core * .35 * n;
}

/** The stars: one in a few cells of a grid on the sphere, each a pixel wide, twinkling; denser in the Milky Way. */
vec3 stars(vec3 rd, float mw) {
  const float N = 240.;
  vec3 g = rd * N;
  vec3 id = floor(g);
  float h = hash13(id);
  float thr = .9 - .07 * clamp(mw, 0., 1.);
  if (h < thr) return vec3(0.);
  vec3 sp = normalize(id + .3 + .4 * vec3(hash13(id + 3.1), hash13(id + 7.7), hash13(id + 9.4))) * N;
  float d = length(g - sp) / N;
  float r = gPix * .85;
  float k = (h - thr) / (1. - thr);
  float b = .03 + 2.6 * pow(k, 7.);
  float tw = .75 + .25 * sin(uTime * (1.5 + 4. * h) + h * 70.);
  vec3 sc = mix(vec3(.72, .8, 1.), vec3(1., .86, .66), hash13(id + 1.7));
  return sc * b * tw * exp(-d * d / (r * r));
}

/** A frame round the moon: right, up (for its crescent). */
vec2 moonUV(vec3 rd) {
  vec3 rt = normalize(cross(gMoon, vec3(0., 1., 0.)));
  vec3 up = cross(rt, gMoon);
  return vec2(dot(rd, rt), dot(rd, up));
}
/** Tanit's crescent: lit on the side of the sun gone down, the rest of the disc in earthshine; a halo. */
vec3 moonDisc(vec3 rd) {
  float c = dot(rd, gMoon);
  if (c < .9) return vec3(0.);
  const float R = .0125;
  vec2 q = moonUV(rd) / R;
  // the sun is below the horizon toward the dusk: the dark disc sits away from it
  vec2 sun = normalize(vec2(dot(gDusk, normalize(cross(gMoon, vec3(0., 1., 0.)))), -.7));
  float aa = gPix / R * 1.5;
  float disc = 1. - smoothstep(1. - aa, 1. + aa, length(q));
  float shade = smoothstep(1. - aa, 1. + aa, length(q + sun * .62));
  float dm = acos(clamp(c, -1., 1.));
  vec3 col = vec3(1., .95, .84) * 3.2 * disc * shade + vec3(.5, .55, .7) * .05 * disc * (1. - shade);
  col += vec3(.62, .7, .95) * (exp(-dm * 40.) * .25 + exp(-dm * 7.) * .05);
  return col;
}

/** The ranges ringing the playa: the height of their crest above the horizon (rad), seen in direction rd. */
float rangeH(vec3 rd) {
  float a = atan(rd.x, -rd.z);
  return .005 + .02 * vn2(vec2(a * 2.2, 3.)) + .009 * vn2(vec2(a * 7.3, 5.)) + .0035 * vn2(vec2(a * 23., 9.));
}

/** The city on the horizon: thousands of camp lights in a band toward gCity, and the glow of its dust. */
vec3 cityLights(vec3 rd, float el) {
  float a = atan(rd.x, -rd.z) - atan(gCity.x, -gCity.z);
  a = mod(a + PI, 2. * PI) - PI;
  float spread = 1. - smoothstep(.45, .75, abs(a));
  if (spread <= 0. || el > .02) return vec3(0.);
  vec3 c = vec3(0.);
  // two rows of lights: the near camps a little higher
  for (int r = 0; r < 2; r++) {
    float K = r == 0 ? 1. / (3.4 * gPix) : 1. / (5.3 * gPix);
    float cell = floor(a * K);
    float h = hash12(vec2(cell, float(r) * 13.1));
    if (h < .35) continue;
    float ca = (cell + .2 + .6 * hash12(vec2(cell, 3.3 + float(r)))) / K;
    float ce = (r == 0 ? .0012 : .0004) + .0022 * hash12(vec2(cell, 5.9 + float(r))) * (1. - .7 * float(r));
    float d = length(vec2(a - ca, el - ce));
    float s = gPix * 1.1;
    float hue = hash12(vec2(cell, 8.2 + float(r)));
    vec3 lc = hue < .55 ? vec3(1., .72, .42) : hue < .7 ? vec3(1., .35, .75) : hue < .85 ? vec3(.35, .9, 1.) : uAccent * 1.2;
    float blink = hash12(vec2(cell, 9.7)) < .25 ? .4 + 1.6 * gBeat : .8 + .2 * sin(uTime * (1. + 3. * h) + h * 40.);
    c += lc * (.5 + 2.5 * pow(h, 6.)) * blink * exp(-d * d / (s * s)) * spread;
  }
  // the city's own glow in the dust above it
  c += vec3(1., .62, .38) * .09 * exp(-max(el, 0.) * 45.) * spread * (1. + .3 * gBeat);
  return c;
}

/** The city's lasers: a few beams from the horizon sweeping the sky, made visible by the dust. */
vec3 lasers(vec3 rd, float el) {
  if (gLaser <= 0. || el < 0.) return vec3(0.);
  float a0 = atan(gCity.x, -gCity.z);
  float a = atan(rd.x, -rd.z);
  vec3 c = vec3(0.);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float base = a0 + (fi - 1.) * .28;
    float tilt = sin(uTime * (.13 + .05 * fi) + fi * 2.1) * .7;
    vec2 dir = vec2(sin(tilt), cos(tilt));
    vec2 v = vec2(mod(a - base + PI, 2. * PI) - PI, el);
    float d = abs(v.x * dir.y - v.y * dir.x);
    float along = dot(v, dir);
    if (along < 0.) continue;
    float w = gPix * 1.2 + along * .004;
    vec3 lc = i == 1 ? vec3(.3, 1., .45) : vec3(.35, .75, 1.);
    c += lc * exp(-d * d / (w * w)) * exp(-along * 2.5) * (.5 + .9 * gBeat);
  }
  return c * gLaser * (1. - gStorm);
}

/** The sky over the playa, the ranges and the city at its foot. */
vec3 playaSky(vec3 rd) {
  float y = max(rd.y, 0.);
  float dusk = 1. - gNight;
  float az = dot(normalize(rd.xz + 1e-5), gDusk.xz) * .5 + .5;
  vec3 zen = mix(uBase * .55, uBase * 1.3 + vec3(0., .01, .06), dusk * .7);
  vec3 hor = uBase * 1.6 + uPal1 * .07;
  vec3 c = mix(hor, zen, smoothstep(0., .6, pow(y, .7)));
  // dusk: a band of dusty rose along the horizon, strongest toward the sunset, a gold glow where the sun went down
  float ca = dot(normalize(rd.xz + 1e-5), gDusk.xz);
  c = mix(c, uPal1 * .95, dusk * exp(-y * (11. - 5. * az)) * (.25 + .75 * az * az));
  c += uAccent * .9 * dusk * exp(-y * 30.) * exp(-(1. - ca) * 14.);
  c += uAccent * .35 * dusk * exp(-y * 9.) * exp(-(1. - ca) * 4.);
  // the night: the Milky Way and the stars come out as the dusk fades
  float vis = smoothstep(.15, .85, gNight) * (1. - gStorm) * smoothstep(-.005, .1, y);
  if (vis > 0.) {
    float mw = milkyWay(rd);
    c += vec3(.72, .76, .92) * mw * .45 * vis + stars(rd, mw) * vis;
  }
  c += moonDisc(rd) * (1. - .9 * gStorm);
  c += lasers(rd, rd.y);
  // the ranges: dark against the glow, a blush of the dusk on the ones facing it
  float el = rd.y;
  float rh = rangeH(rd);
  float m = 1. - smoothstep(rh - gPix, rh + gPix, el);
  vec3 mc = mix(uBase * .75, uBase * .7 + uPal1 * .22, dusk * (1. - az));
  mc = mix(mc, hor, .12 + .3 * (1. - smoothstep(0., .015, rh - el)));
  c = mix(c, mc, m * (1. - gStorm));
  c += cityLights(rd, el) * (1. - .8 * gStorm);
  return c;
}

/** The colour the far distance melts into: the horizon's haze, warmer toward the dusk and the city. */
vec3 playaHaze(vec3 rd) {
  float dusk = 1. - gNight;
  float az = dot(normalize(rd.xz + 1e-5), gDusk.xz) * .5 + .5;
  vec3 c = uBase * 1.6 + uPal1 * .07;
  float cd = dot(normalize(rd.xz + 1e-5), gDusk.xz);
  c = mix(c, uPal1 * .95, dusk * (.25 + .75 * az * az));
  c += uAccent * 1.25 * dusk * exp(-(1. - cd) * 14.) * .7;
  float ca = dot(normalize(rd.xz + 1e-5), gCity.xz);
  c += vec3(1., .6, .35) * .05 * smoothstep(.6, 1., ca);
  return c;
}

// ------------------------------------------------------------------------------------------------------------- ground
vec2 hash22(vec2 p) { return vec2(hash12(p), hash12(p + 17.31)); }

/**
 * Cracked mud: x = the distance to the nearest crack (in cells), y = the plate's own hash, zw = the way from the crack
 * into the plate (the plates curl up at their edges: their lips lean that way). Voronoi with its exact edge distance.
 */
vec4 voroCrack(vec2 x) {
  vec2 n = floor(x), f = fract(x);
  vec2 mg = vec2(0.), mr = vec2(0.);
  float md = 8.;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 r = g + .1 + .8 * hash22(n + g) - f;
      float d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; }
    }
  md = 8.;
  vec2 into = vec2(0., 1.);
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 g = mg + vec2(float(i), float(j));
      vec2 r = g + .1 + .8 * hash22(n + g) - f;
      vec2 dr = r - mr;
      if (dot(dr, dr) > 1e-5) {
        vec2 nd = normalize(dr);
        float e = dot(.5 * (mr + r), nd);
        if (e < md) { md = e; into = -nd; }
      }
    }
  return vec4(md, hash12(n + mg), into);
}

/** The crust at xz: as voroCrack, the distance in metres; the big plates and the finer cracks within them. */
const float CRUST = .55;
vec4 crust(vec2 xz, float fineOn) {
  vec2 w = xz / CRUST;
  w += .25 * (vec2(vn2(w * .5), vn2(w * .5 + 17.)) - .5);
  vec4 c = voroCrack(w);
  c.x *= CRUST;
  if (fineOn > 0.) {
    // the finer network, shallower: only where it is closer than the plate's edge
    vec2 h = xz / (CRUST * .38) + 31.7;
    vec4 hx = voroCrack(h);
    float e2 = hx.x * CRUST * .38 * 1.6;
    if (e2 < c.x) c = vec4(e2, c.y, hx.zw * .5);
  }
  return c;
}

/** The playa's albedo and the normal of its crust at p, seen from distance t (the cracks fade into their average). */
vec3 gGroundN;
vec3 playaAlbedo(vec3 p, vec3 rd, float t) {
  float fp = t * gPix / max(-rd.y, .02) * .5 + t * gPix * .5;
  float fine = 1. - smoothstep(.03, .18, fp);
  vec4 cr = crust(p.xz, 1. - smoothstep(.01, .05, fp));
  float w = .006 + fp * .6;
  float crack = (1. - smoothstep(.0, w, cr.x)) * (.006 + .004) / (w + .004);
  float lip = (1. - smoothstep(0., .05, cr.x)) * fine;
  gGroundN = normalize(vec3(cr.z * .22 * lip, 1., cr.w * .22 * lip));
  // patches of finer, paler dust and darker hardpan
  float patch_ = vn2(p.xz * .07) * .6 + vn2(p.xz * .23) * .4;
  vec3 alb = mix(uInk * .5, uInk * .62 + uPal1 * .04, smoothstep(.3, .7, patch_));
  alb *= .95 + .08 * mix(cr.y, .5, 1. - fine);
  alb *= 1. - mix(.6 * crack, .05, 1. - fine);
  return alb;
}

// ---------------------------------------------------------------------------------------------------------- the dust
/** p in the wind's frame: along it (carried by it), up, across it. */
vec3 windFrame(vec3 p) { return vec3(dot(p.xz, gWindDir) - gWindOff, p.y, dot(p.xz, vec2(-gWindDir.y, gWindDir.x))); }

/** The snakes of dust drifting along the ground: how thick they are over the playa at p (the layer's own falloff aside). */
float snakeAt(vec3 p) {
  vec3 w = windFrame(p);
  float big = textureLod(uCloudTex, w * vec3(.02, .05, .05), 0.).r;
  float fine = textureLod(uCloudTex, w * vec3(.06, .12, .2) + vec3(0., uTime * .02, 0.), 0.).b;
  return smoothstep(.55, .8, big * .7 + fine * .5) * gSnake * .5;
}
const float SNAKE_K = 3.;

/** The storm's dust at p (none when it does not blow). */
float dustDensity(vec3 p) {
  vec3 w = windFrame(p);
  float y = max(p.y, 0.);
  float storm = 0.;
  if (gStorm > 0.) {
    float big = textureLod(uCloudTex, w * vec3(.02, .05, .05), 0.).r;
    // billows a few metres across rushing past with the wind, gusts finer still
    float bil = textureLod(uCloudTex, w * vec3(.1, .08, .12) + vec3(0., -uTime * .05, 0.), 0.).r;
    float gust = textureLod(uCloudTex, w * vec3(.25, .2, .3) + vec3(0., -uTime * .1, 0.), 0.).g;
    storm = gStorm * (.06 + 1.4 * smoothstep(.3, .75, bil) * (.5 + .7 * big) + .7 * smoothstep(.55, .9, gust)) * exp(-y * .04) * .07;
  }
  return storm;
}

/** The light falling on the dust and the ground from the sky: the night's navy, the dusk's rose, the moon. */
vec3 skyLight() {
  float dusk = 1. - gNight;
  vec3 c = uBase * 1.4 + uPal1 * .55 * dusk + vec3(.55, .62, .85) * .14 * gNight + vec3(1., .65, .4) * .03;
  // in the storm the dust glows with the city's lights it carries
  return mix(c, uBase * .3 + vec3(.32, .27, .23), gStorm * .8);
}
`;

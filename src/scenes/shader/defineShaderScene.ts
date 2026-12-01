import * as THREE from "three";
import type { AudioFrame } from "@/lib/audio/AudioEngine";
import type { Energy, ParamDef, ParamValues, SceneGLDef, SceneMeta } from "../types";
import { applyPalette, PALETTE_GLSL, paletteUniforms } from "../palettes";
import { Flight, flightUniforms } from "../art/flight";
import { Cadrage, cameraUniforms, type Framing } from "../art/camera";
import { num } from "../utils";

/** Uniforms every fullscreen shader gets for free. */
const HEADER = /* glsl */ `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uEnergy;
uniform float uBass;
uniform float uMid;
uniform float uTreble;
uniform float uVol;
uniform float uBeat;
uniform float uHat;
uniform float uDrop;
uniform float uBuild;
/** 8 frequency bands, bass (0) to treble (7), 0..1. */
uniform float uBands[8];
/** Random, redrawn each time the scene comes back on screen: vary patterns so it never repeats exactly. */
uniform float uSeed;
/** 0..1: how far the night has drifted (the worlds degrade slowly over the set; see Settings.drift). */
uniform float uDrift;
${PALETTE_GLSL}
/** The world's leading colour (Look.tints), gliding over the set; the palette's accent when the world has none. */
uniform vec3 uTint;
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
`;

type Uniforms = Record<string, THREE.IUniform>;

/** The overlay camera's near and far planes (metres): a scene's depth (fragDepth) is written for them. */
const NEAR = 0.05;
const FAR = 6000;

/** For a scene that writes its depth: the depth buffer's value for a hit z metres ahead (along the view's axis). */
const DEPTH_GLSL = /* glsl */ `
float fragDepth(float z) {
  const float n = ${NEAR.toFixed(2)}, f = ${FAR.toFixed(1)};
  return .5 + .5 * ((f + n) / (f - n) - 2. * f * n / ((f - n) * max(z, n)));
}
`;

interface ShaderSceneOptions {
  id: string;
  name: string;
  description: string;
  energy: Energy;
  tag?: "Shader" | "Visage";
  /** Render at a fraction of the screen resolution (heavy ray-marched scenes). */
  renderScale?: number;
  /** The shader writes its subject's silhouette in alpha (keeps the background behind it). */
  mask?: boolean;
  /** Photographic scene: ends with `hdrOut(col)` (ART_LIB), the compositor grades it (see SceneMeta.hdr). */
  hdr?: boolean;
  /** The library heads the scene shows by itself (see SceneMeta.heads). */
  heads?: SceneMeta["heads"];
  params: ParamDef[];
  /** Fragment shader body. Has access to the header uniforms above and `pal(t)`. */
  fragment: string;
  uniforms?: () => Uniforms;
  /**
   * Travelling scene: a Flight (speed following the track's structure) drives uTravel, uSpeed, uAccel,
   * uBank, uSway and uDive. `cruise` is the distance per second at cruise speed; the scene's
   * `speed` and `dynamics` params scale it (see flightParams); `roll: false` forbids the barrel roll.
   */
  flight?: { cruise: number; pump?: number; roll?: boolean };
  /**
   * Scene built around a subject: a Cadrage draws a new framing on every phrase and writes
   * uCamPos, uCamTarget and uFocal (include CAMERA_GLSL in the fragment).
   */
  camera?: { framings: Framing[]; glideBars?: number };
  /** A scene moving on its own (not a Flight): how much radial speed blur the compositor applies, 0..1. */
  motion?: (u: Uniforms) => number;
  /**
   * Depth of field (see SceneInstance.dof): the fragment writes its depth in the alpha (t / (t + 10)); this says
   * where the focus is and how much the far distance blurs (a fraction of the height).
   */
  dof?: (u: Uniforms, ctx: SceneCtx) => { focus: number; amount: number };
  /**
   * A time of its own (a world's slow motion, see art/olympe.ts): uTime, the flight and the camera follow it; update
   * still gets the frame's real dt (the lights of the kick keep the tempo), and the warped time and step in ctx.
   */
  timeWarp?: (f: AudioFrame, dt: number) => { time: number; dt: number };
  update?: (u: Uniforms, frame: AudioFrame, params: ParamValues, dt: number, ctx: SceneCtx) => void;
  /**
   * Things drawn over the shader (dust figures, LED points: art/dust/), with a perspective camera matched to the
   * shader's own: the Cadrage's, or the one the scene's update puts in ctx.view (rd = lookAt(pos, target) ·
   * normalize(vec3(uv, focal)), uv in heights). Built once per instance, from the scene's uniforms (shared).
   */
  overlay?: (u: Uniforms) => { object: THREE.Object3D; dispose: () => void };
  /**
   * The shader writes its depth: gl_FragDepth = fragDepth(z), z the hit's distance along the view's axis (1. for the
   * sky). The overlay then hides behind what the shader drew (see SceneMeta.depth).
   */
  depth?: boolean;
}

/** Per-instance helpers handed to a scene's update. */
export interface SceneCtx {
  flight: Flight | null;
  camera: Cadrage | null;
  /** The scene's own time and step (its timeWarp; the frame's otherwise). */
  time: number;
  dt: number;
  /**
   * The camera of a scene with its own (not a Cadrage), for its overlay: set by its update. roll: the image turned
   * by it (the shader's uv *= rot(roll)).
   */
  view: { pos: THREE.Vector3; target: THREE.Vector3; focal: number; roll?: number } | null;
}

/** Fullscreen-quad scene: write a fragment shader, get audio uniforms + palette wired up. */
export function defineShaderScene(opts: ShaderSceneOptions): SceneGLDef {
  return {
    id: opts.id,
    name: opts.name,
    description: opts.description,
    tag: opts.tag ?? "Shader",
    kind: "webgl",
    energy: opts.energy,
    renderScale: opts.renderScale,
    mask: opts.mask,
    depth: opts.depth,
    hdr: opts.hdr,
    heads: opts.heads,
    params: opts.params,
    create({ renderer, target }) {
      const scene = new THREE.Scene();
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const pal = paletteUniforms();
      const uniforms: Uniforms = {
        uRes: { value: new THREE.Vector2(1, 1) },
        uTime: { value: 0 },
        uEnergy: { value: 0 },
        uBass: { value: 0 },
        uMid: { value: 0 },
        uTreble: { value: 0 },
        uVol: { value: 0 },
        uBeat: { value: 0 },
        uHat: { value: 0 },
        uDrop: { value: 0 },
        uBuild: { value: 0 },
        uDrift: { value: 0 },
        uTint: { value: new THREE.Vector3(1, 1, 1) },
        uBands: { value: new Array<number>(8).fill(0) },
        ...pal,
        uSeed: { value: Math.random() * 100 },
        ...(opts.flight ? flightUniforms() : {}),
        ...(opts.camera ? cameraUniforms() : {}),
        ...(opts.uniforms?.() ?? {}),
      };
      const flight = opts.flight ? new Flight() : null;
      if (flight && opts.flight?.roll === false) flight.rolls = false;
      const cadrage = opts.camera ? new Cadrage(opts.camera.framings, opts.camera.glideBars) : null;
      const ctx: SceneCtx = { flight, camera: cadrage, time: 0, dt: 0, view: null };
      let lastSeen = -1e9;
      const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
        fragmentShader: HEADER + (opts.depth ? DEPTH_GLSL : "") + opts.fragment,
        // no float target to hand the light over in: the scene tone-maps itself
        ...(opts.hdr && target.texture.type === THREE.UnsignedByteType ? { defines: { LDR_OUT: "" } } : {}),
        // a scene writing its depth writes it whatever was there (the test must be on for the write)
        depthTest: opts.depth === true,
        depthWrite: opts.depth === true,
        depthFunc: THREE.AlwaysDepth,
      });
      const geometry = new THREE.PlaneGeometry(2, 2);
      scene.add(new THREE.Mesh(geometry, material));
      // the overlay: its own scene, drawn over the shader's image with a camera matched to it
      const overlay = opts.overlay?.(uniforms) ?? null;
      const overScene = overlay ? new THREE.Scene() : null;
      if (overlay) overScene!.add(overlay.object);
      const overCam = new THREE.PerspectiveCamera(40, 1, NEAR, FAR);

      return {
        render(f, params, dt) {
          (uniforms.uRes.value as THREE.Vector2).set(target.width, target.height);
          const warp = opts.timeWarp ? opts.timeWarp(f, dt) : { time: f.time, dt };
          ctx.time = warp.time;
          ctx.dt = warp.dt;
          uniforms.uTime.value = warp.time;
          uniforms.uEnergy.value = f.energy;
          uniforms.uBass.value = f.bass;
          uniforms.uMid.value = f.mid;
          uniforms.uTreble.value = f.treble;
          uniforms.uVol.value = f.volume;
          uniforms.uBeat.value = f.beatPulse;
          uniforms.uHat.value = f.onsetPulse;
          uniforms.uDrop.value = f.dropPulse;
          uniforms.uBuild.value = f.buildProgress;
          uniforms.uDrift.value = f.drift;
          // 64 log bands averaged into 8 (each a bit more than an octave)
          const bands = uniforms.uBands.value as number[];
          const per = f.bands.length / 8;
          for (let i = 0; i < 8; i++) {
            let sum = 0;
            for (let j = 0; j < per; j++) sum += f.bands[i * per + j];
            bands[i] = sum / per;
          }
          applyPalette(pal, params.palette);
          const tint = uniforms.uTint.value as THREE.Vector3;
          if (f.tint) tint.set(f.tint[0], f.tint[1], f.tint[2]);
          else tint.copy(pal.uAccent.value as THREE.Vector3);
          if (flight) {
            flight.update(f, warp.dt, opts.flight!.cruise * num(params.speed, 1), num(params.dynamics, 1), opts.flight!.pump);
            uniforms.uTravel.value = flight.travel;
            uniforms.uSpeed.value = flight.speedNorm;
            uniforms.uAccel.value = flight.accel;
            uniforms.uBank.value = flight.bank;
            uniforms.uSway.value = flight.sway;
            uniforms.uDive.value = flight.dive;
          }
          // Back on screen after a while: new seed, new starting framing
          if (f.time - lastSeen > 1.5) {
            uniforms.uSeed.value = Math.random() * 100;
            cadrage?.reset(uniforms.uSeed.value as number);
          }
          lastSeen = f.time;
          opts.update?.(uniforms, f, params, dt, ctx);
          if (cadrage) {
            cadrage.update(f, warp.dt);
            (uniforms.uCamPos.value as THREE.Vector3).copy(cadrage.pos);
            (uniforms.uCamTarget.value as THREE.Vector3).copy(cadrage.target);
            uniforms.uFocal.value = cadrage.focal;
          }
          renderer.setRenderTarget(target);
          renderer.render(scene, camera);
          // (the camera the shader was drawn with: its uniforms, as they were at the draw)
          const view: SceneCtx["view"] =
            ctx.view ??
            (cadrage
              ? { pos: uniforms.uCamPos.value as THREE.Vector3, target: uniforms.uCamTarget.value as THREE.Vector3, focal: uniforms.uFocal.value as number }
              : null);
          if (overScene && view) {
            overCam.aspect = target.width / Math.max(1, target.height);
            overCam.fov = (2 * Math.atan(0.5 / view.focal) * 180) / Math.PI;
            overCam.position.copy(view.pos);
            overCam.up.set(0, 1, 0);
            overCam.lookAt(view.target);
            if (view.roll) overCam.rotateZ(view.roll);
            overCam.updateProjectionMatrix();
            const clear = renderer.autoClear;
            renderer.autoClear = false;
            renderer.render(overScene, overCam);
            renderer.autoClear = clear;
          }
        },
        motion: opts.motion ? () => opts.motion!(uniforms) : flight ? () => flight.motion : undefined,
        dof: opts.dof ? () => opts.dof!(uniforms, ctx) : undefined,
        describe: flight ? () => flight.describe() : undefined,
        dispose() {
          geometry.dispose();
          material.dispose();
          overlay?.dispose();
        },
      };
    },
  };
}

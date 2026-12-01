import { bend, type Pose, type V3 } from "./figures";

/**
 * A rider of dust on the bikes of light (art/wheels.ts, art/playa.ts), drawn on the frame the shaders draw: in the
 * bike's own plane (q.x forward, q.y up, metres from the ground under the bottom bracket), rear wheel at (-.52, .34),
 * bottom bracket (0, .3), saddle (-.14, .82), bars (.4, .9), front wheel (.52, .34).
 */

/** The cranks' length (m), and how many times the wheel turns for one turn of the pedals. */
const CRANK = 0.17;
export const GEAR = 2.6;

/**
 * The rider on a bike at o heading fw (unit, horizontal), the pedals at angle crank (radians, turning forward), leaning
 * over the bars; a ponytail (hair) streaming behind.
 */
export function riderPose(o: V3, fw: V3, crank: number, hair: boolean, time: number): Pose {
  const side: V3 = [-fw[2], 0, fw[0]];
  // the hips rock a little with the pedals
  const rock = 0.012 * Math.sin(crank);
  const P = (x: number, y: number, l = 0): V3 => [o[0] + fw[0] * x + side[0] * (l + rock), o[1] + y, o[2] + fw[2] * x + side[2] * (l + rock)];
  const hipL = P(-0.15, 0.95, -0.1), hipR = P(-0.15, 0.95, 0.1);
  const shoulderL = P(0.12, 1.33, -0.19), shoulderR = P(0.12, 1.33, 0.19);
  const handL = P(0.4, 0.93, -0.22), handR = P(0.4, 0.93, 0.22);
  // the pedals: turning forward (over the top toward the front), one opposite the other; the foot just above
  const c = -crank;
  const footL = P(CRANK * Math.cos(c) - 0.03, 0.3 + CRANK * Math.sin(c) + 0.05, -0.12);
  const footR = P(-CRANK * Math.cos(c) - 0.03, 0.3 - CRANK * Math.sin(c) + 0.05, 0.12);
  const fwd: V3 = fw;
  const elbowOut = (s: number): V3 => [side[0] * s * 0.6 - fw[0] * 0.2, -0.75, side[2] * s * 0.6 - fw[2] * 0.2];
  const head = P(0.25, 1.53 + 0.008 * Math.sin(crank * 2));
  return {
    head,
    neck: P(0.17, 1.41),
    chest: P(0.08, 1.28),
    pelvis: P(-0.15, 0.97),
    shoulderL,
    shoulderR,
    elbowL: bend(shoulderL, handL, 0.29, elbowOut(-1)),
    elbowR: bend(shoulderR, handR, 0.29, elbowOut(1)),
    handL,
    handR,
    hipL,
    hipR,
    kneeL: bend(hipL, footL, 0.46, fwd),
    kneeR: bend(hipR, footR, 0.46, fwd),
    footL,
    footR,
    facing: fw,
    skirt: 0,
    hair: hair ? P(-0.08, 1.4 + 0.03 * Math.sin(time * 5.3), 0.04 * Math.sin(time * 3.1)) : null,
  };
}

/** The centres of the bike's wheels (rear, front), where their LEDs' light comes from. */
export function wheelCentres(o: V3, fw: V3): [V3, V3] {
  return [
    [o[0] - fw[0] * 0.52, o[1] + 0.34, o[2] - fw[2] * 0.52],
    [o[0] + fw[0] * 0.52, o[1] + 0.34, o[2] + fw[2] * 0.52],
  ];
}

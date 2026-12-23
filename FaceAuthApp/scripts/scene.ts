/** A simulated camera: draws a face picture as a flat photo, or wrapped on a rough 3D head. */

import type { Point, RgbImage } from '../src/core/image';

const WIDTH = 480;
const HEIGHT = 640;
const FOCAL = 600;
const DEG = Math.PI / 180;

export interface Pose {
  yaw: number;
  pitch: number;
  roll: number;
  /** Distance to the camera in eye distances. */
  distance: number;
  x: number;
  y: number;
}

/** Depth towards the camera at a point of the face, in eye distances. */
export type Shape = (x: number, y: number) => number;
export const FLAT: Shape = () => 0;
/** Paper folded back by 40 degrees on both sides of the nose. */
export const FOLDED: Shape = x => -Math.abs(x) * Math.tan(40 * DEG);
/** A curved head with a nose tip about half an eye distance in front of the eyes. */
export const HEAD: Shape = (x, y) =>
  0.9 * Math.sqrt(Math.max(0, 1 - (x / 1.3) ** 2 - ((y - 0.1) / 1.8) ** 2)) +
  0.42 * Math.exp(-((x / 0.2) ** 2) - ((y - 0.05) / 0.3) ** 2);

export const FRONTAL: Pose = { yaw: 0, pitch: 0, roll: 0, distance: 5, x: 0, y: 0 };

/** Draw the picture, bent into `shape` and posed, as the camera would see it. */
export function render(photo: RgbImage, nose: Point, eyes: number, shape: Shape, pose: Pose): RgbImage {
  const out = new Uint8Array(WIDTH * HEIGHT * 3).fill(110);
  const [cy, sy, cp, sp, cr, sr] = [pose.yaw, pose.pitch, pose.roll].flatMap(a => [
    Math.cos(a * DEG),
    Math.sin(a * DEG),
  ]);
  // Turn by yaw, then pitch, then roll.
  const m = [
    [cr * cy - sr * sp * sy, -sr * cp, cr * sy + sr * sp * cy],
    [sr * cy + cr * sp * sy, cr * cp, sr * sy - cr * sp * cy],
    [-cp * sy, sp, cp * cy],
  ];
  for (let v = 0; v < HEIGHT; v++) {
    let z = 0;
    for (let u = 0; u < WIDTH; u++) {
      const rx = (u - WIDTH / 2) / FOCAL;
      const ry = (v - HEIGHT / 2) / FOCAL;
      // Find the point (x, y, z) of the face on this ray, by repeated
      // correction of z, starting from the pixel before.
      let x = 0;
      let y = 0;
      const onRay = (col: number, i: number) => m[i][col] - (i === 0 ? rx : ry) * m[2][col];
      const [a, b, c, d] = [onRay(0, 0), onRay(1, 0), onRay(0, 1), onRay(1, 1)];
      for (let k = 0; k < (shape === FLAT ? 1 : 5); k++) {
        const e = z * onRay(2, 0) - (pose.x - rx * pose.distance);
        const f = z * onRay(2, 1) - (pose.y - ry * pose.distance);
        const det = a * d - b * c;
        x = (e * d - b * f) / det;
        y = (a * f - c * e) / det;
        z = z + 0.5 * (shape(x, y) - z);
      }
      const px = Math.round(nose[0] + x * eyes);
      const py = Math.round(nose[1] + y * eyes);
      if (px < 0 || py < 0 || px >= photo.width || py >= photo.height) continue;
      const i = (py * photo.width + px) * 3;
      out.set(photo.data.subarray(i, i + 3), (v * WIDTH + u) * 3);
    }
  }
  return { data: out, width: WIDTH, height: HEIGHT };
}


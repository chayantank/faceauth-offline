/** Five face points as a camera sees them, for tests that need no picture. */

import type { Point } from '../src/core/image';

/** Eyes, nose tip and mouth corners in eye distances. z points to the camera. */
export const HEAD = [[-0.5, -0.57, 0], [0.5, -0.57, 0], [0, 0, 0.5], [-0.4, 0.58, 0], [0.4, 0.58, 0]];
const rad = Math.PI / 180;

/** What a camera sees of the points after turning, rolling, zooming and moving them. */
export function see(points: number[][], yaw = 0, pitch = 0, roll = 0, distance = 5, dx = 0, dy = 0): Point[] {
  return points.map(([x, y, z]) => {
    const x1 = x * Math.cos(yaw * rad) - z * Math.sin(yaw * rad);
    const z1 = x * Math.sin(yaw * rad) + z * Math.cos(yaw * rad);
    const y1 = y * Math.cos(pitch * rad) + z1 * Math.sin(pitch * rad);
    const z2 = -y * Math.sin(pitch * rad) + z1 * Math.cos(pitch * rad);
    const x2 = x1 * Math.cos(roll * rad) - y1 * Math.sin(roll * rad);
    const y2 = x1 * Math.sin(roll * rad) + y1 * Math.cos(roll * rad);
    const depth = distance - z2;
    return [240 + (600 * (x2 + dx)) / depth, 320 + (600 * (y2 + dy)) / depth];
  });
}

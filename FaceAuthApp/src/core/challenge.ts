/**
 * Head-turn measurement that a flat picture can't pass by being moved.
 *
 * The eyes and mouth corners lie roughly on a plane; the nose tip stands out
 * from it. When a head turns, the nose slides over that plane. When a photo is
 * moved, tilted or zoomed, all five points follow one projective transform, so
 * the nose stays exactly where the other four say it should be.
 */

import type { Point } from './image';

/**
 * Not up and down: measured with a simulated head, YuNet's points hardly show a
 * nod (README, "Head turns").
 */
export type Direction = 'left' | 'right';
export type Landmarks = readonly Point[];

/** Nose shift, as a share of the distance between the eyes, that counts as a turn. See README, "Head turns". */
export const TURN_THRESHOLD = 0.2;
/** Below this the head counts as facing the camera again. */
export const CENTRE_THRESHOLD = 0.1;

const STEPS = 4;

/** Solve a linear system by elimination with row swaps. */
function solve(rows: number[][]): number[] {
  const n = rows.length;
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) {
      if (Math.abs(rows[r][c]) > Math.abs(rows[best][c])) best = r;
    }
    [rows[c], rows[best]] = [rows[best], rows[c]];
    if (Math.abs(rows[c][c]) < 1e-9) throw new Error('Landmarks are on one line');
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = rows[r][c] / rows[c][c];
      for (let k = c; k <= n; k++) rows[r][k] -= f * rows[c][k];
    }
  }
  return rows.map((row, i) => row[n] / row[i]);
}

/** Shift and scale points so the solver works with numbers near 1. */
function normaliser(points: Landmarks) {
  const x = points[0][0];
  const y = points[0][1];
  const size = Math.hypot(points[1][0] - x, points[1][1] - y);
  if (!(size > 0)) throw new Error('Both eyes are in one place');
  return (p: Point): Point => [(p[0] - x) / size, (p[1] - y) / size];
}

/**
 * How far the nose has moved over the face since `start`, in eye distances.
 * x is positive towards the right of the picture and y is positive downwards,
 * both measured along the face, so tilting the head sideways doesn't matter.
 */
export function noseShift(start: Landmarks, now: Landmarks): Point {
  const s = start.map(normaliser(start));
  const n = now.map(normaliser(now));
  // The projective transform that takes the four outer points of `now` to `start`.
  const rows: number[][] = [];
  for (const i of [0, 1, 3, 4]) {
    const [x, y] = n[i];
    const [u, v] = s[i];
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  const h = solve(rows);
  const [x, y] = n[2];
  const w = h[6] * x + h[7] * y + 1;
  const dx = (h[0] * x + h[1] * y + h[2]) / w - s[2][0];
  const dy = (h[3] * x + h[4] * y + h[5]) / w - s[2][1];
  // Turn into the face's own axes. In `s` the eyes are exactly 1 apart.
  const [ex, ey] = s[1];
  return [dx * ex + dy * ey, dy * ex - dx * ey];
}

/** Is the nose roughly between the eyes and between eyes and mouth? */
export function facesCamera(l: Landmarks): boolean {
  const [ex, ey] = [l[1][0] - l[0][0], l[1][1] - l[0][1]];
  const along = ((l[2][0] - l[0][0]) * ex + (l[2][1] - l[0][1]) * ey) / (ex * ex + ey * ey);
  const upright = Math.abs(ey) < 0.4 * ex;
  return upright && along > 0.35 && along < 0.65;
}

/** Distance between the eyes compared with the height from eyes to mouth. */
function shape(l: Landmarks): number {
  const eyes = Math.hypot(l[1][0] - l[0][0], l[1][1] - l[0][1]);
  const down = Math.hypot(
    (l[3][0] + l[4][0] - l[0][0] - l[1][0]) / 2,
    (l[3][1] + l[4][1] - l[0][1] - l[1][1]) / 2,
  );
  return eyes / down;
}

/** The direction of a clear turn, or null. The camera's picture must not be mirrored. */
export function headTurn(start: Landmarks, now: Landmarks): Direction | null {
  const [x] = noseShift(start, now);
  if (Math.abs(x) < TURN_THRESHOLD) return null;
  // The detector misplaces points on a steeply tilted photo, enough to look like
  // a turn. A head shows a clear nose shift before its face gets that narrow.
  const narrower = shape(now) / shape(start);
  if (narrower < 0.7 || narrower > 1.15) return null;
  // Facing the camera, a person's left is on the right of the picture.
  return x > 0 ? 'left' : 'right';
}

/** Left or right, picked anew for every step by the system's secure random source. */
export function randomChallenge(): Direction[] {
  const bytes = crypto.getRandomValues(new Uint8Array(STEPS));
  return Array.from(bytes, b => (b % 2 === 0 ? 'left' : 'right'));
}

import { facesCamera, headTurn, noseShift, randomChallenge } from '../src/core/challenge';
import type { Point } from '../src/core/image';
import { HEAD, see } from './headPoints';

/** The same face, printed on flat paper. */
const PHOTO = HEAD.map(([x, y]) => [x, y, 0]);

test('each head turn is seen as its own direction, also with a tilted head', () => {
  for (const roll of [-20, 0, 20]) {
    const start = see(HEAD, 0, 0, roll);
    const turn = (yaw: number, pitch: number) =>
      headTurn(start, see(HEAD, yaw, pitch, roll));
    // The nose goes to the left of the picture when a person turns to their right.
    expect(turn(30, 0)).toBe('right');
    expect(turn(-30, 0)).toBe('left');
    expect(turn(0, 30)).toBeNull();
    expect(turn(5, 5)).toBeNull();
  }
});

test('a flat photo shows no nose shift, however it is moved, tilted or zoomed', () => {
  const start = see(PHOTO);
  for (const yaw of [-50, 0, 50]) {
    for (const pitch of [-50, 0, 50]) {
      for (const [roll, distance, dx, dy] of [[0, 5, 1, 0], [30, 3, -0.5, 0.5], [-30, 9, 0, 1]]) {
        const shift = noseShift(start, see(PHOTO, yaw, pitch, roll, distance, dx, dy));
        expect(Math.hypot(...shift)).toBeLessThan(1e-6);
      }
    }
  }
});

test('a face squeezed far narrower than a turned head is not a turn', () => {
  const start = see(HEAD);
  const squeezed = see(HEAD, 30).map(([x, y]): Point => [x * 0.7, y]);
  expect(headTurn(start, squeezed)).toBeNull();
});

test('moving a still head sideways is not a turn (the old check fell for this)', () => {
  const start = see(HEAD);
  expect(headTurn(start, see(HEAD, 0, 0, 0, 5, 0.8))).toBeNull();
});

test('facesCamera', () => {
  expect(facesCamera(see(HEAD))).toBe(true);
  expect(facesCamera(see(HEAD, 35))).toBe(false);
  expect(facesCamera(see(HEAD, 0, 0, 60))).toBe(false);
});

test('randomChallenge gives all 16 orders about equally often', () => {
  const seen = new Map<string, number>();
  for (let i = 0; i < 4800; i++) {
    const order = randomChallenge().join();
    seen.set(order, (seen.get(order) ?? 0) + 1);
  }
  // 300 expected each. Seven standard deviations of room.
  expect(seen.size).toBe(16);
  for (const n of seen.values()) expect(Math.abs(n - 300)).toBeLessThan(120);
});

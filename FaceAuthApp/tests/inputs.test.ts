/** What reaches the models: colours, places and sizes as in MODELS.md, "What each model takes". */

import type { RgbImage } from '../src/core/image';
import { detectFaces, embedFace, liveScore } from '../src/core/models';
import type { Face } from '../src/core/models';

/** A model that only remembers its input. */
function recorder(outputs: Record<string, number[]>) {
  const seen: { dims: readonly number[]; plane: (c: number) => Float32Array } = { dims: [], plane: () => new Float32Array() };
  const run = async (feeds: any) => {
    const { data, dims } = Object.values(feeds)[0] as any;
    const size = dims[2] * dims[3];
    seen.dims = dims;
    seen.plane = c => data.subarray(c * size, (c + 1) * size);
    return Object.fromEntries(Object.entries(outputs).map(([k, v]) => [k, { data: Float32Array.from(v) }]));
  };
  return { session: { run } as any, seen };
}

/** 200 x 200. Red is the column, green the row, blue is always 250. */
const map: RgbImage = { width: 200, height: 200, data: new Uint8Array(200 * 200 * 3) };
for (let i = 0; i < 200 * 200; i++) map.data.set([i % 200, Math.floor(i / 200), 250], i * 3);

const face = (x: number, y: number, width: number): Face => ({
  box: [x - width / 2, y - width / 2, x + width / 2, y + width / 2],
  landmarks: [[70, 80], [110, 80], [90, 105], [75, 125], [105, 125]],
  score: 1,
});

test('SFace: red green blue, 0 to 255, with every point in its fixed place', async () => {
  const { session, seen } = recorder({ fc1: [3, 4] });
  expect(Array.from(await embedFace(session, map, face(90, 100, 80)))).toEqual([Math.fround(0.6), Math.fround(0.8)]);
  expect(seen.dims).toEqual([1, 3, 112, 112]);
  const at = (c: number, x: number, y: number) => seen.plane(c)[y * 112 + x];
  // The face's own points come out near SFace's, so each shows where in the picture it was.
  for (const [x, y, column, row] of [[38, 52, 70, 80], [74, 52, 110, 80], [42, 92, 75, 125], [71, 92, 105, 125]]) {
    expect(Math.abs(at(0, x, y) - column)).toBeLessThan(4);
    expect(Math.abs(at(1, x, y) - row)).toBeLessThan(4);
  }
  expect(at(2, 56, 72)).toBeCloseTo(250);
});

test('MiniFASNet: blue green red, 0 to 255, 2.7 times the face, and never outside the picture', async () => {
  const { session, seen } = recorder({ output: [0.1, 0.7, 0.2] });
  expect(await liveScore(session, map, face(100, 90, 40))).toBeCloseTo(0.7);
  expect(seen.dims).toEqual([1, 3, 80, 80]);
  expect(seen.plane(0)[0]).toBe(250);
  const edges = (c: number) => [seen.plane(c)[0], seen.plane(c)[80 * 80 - 1]];
  // 108 wide around column 100, and as high around row 90.
  expect(Math.abs(edges(2)[0] - 46)).toBeLessThan(1.5);
  expect(Math.abs(edges(2)[1] - 154)).toBeLessThan(1.5);
  expect(Math.abs(edges(1)[0] - 36)).toBeLessThan(1.5);
  // At the edge the same size slides back in.
  await liveScore(session, map, face(30, 90, 40));
  expect(edges(2)[0]).toBeLessThan(1);
  expect(Math.abs(edges(2)[1] - 108)).toBeLessThan(1.5);
});

test('YuNet: blue green red, 0 to 255, the longer side becomes 320', async () => {
  const none = Object.fromEntries([8, 16, 32].flatMap(s => ['cls', 'obj', 'bbox', 'kps'].map(k => [`${k}_${s}`, []])));
  const { session, seen } = recorder(none);
  expect(await detectFaces(session, { ...map, height: 150, data: map.data.subarray(0, 200 * 150 * 3) })).toEqual([]);
  expect(seen.dims).toEqual([1, 3, 256, 320]);
  expect(seen.plane(0)[100 * 320 + 160]).toBeCloseTo(250);
  expect(Math.abs(seen.plane(2)[100 * 320 + 160] - 100)).toBeLessThan(1);
  // Below the picture it is black.
  expect(seen.plane(0)[255 * 320]).toBe(0);
});

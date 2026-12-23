import { decodeFrame, fitSimilarity, sampleToTensor } from '../src/core/image';
import type { CameraFrame, FrameOrientation, Point } from '../src/core/image';

const W = 5;
const H = 3;
/** Every pixel of the upright test picture has its own colour. */
const colour = (x: number, y: number) => [10 + x * 20, 100 + y * 30, 200 - x - y * 10];

/** What a sensor delivers when the upright picture is stored rotated, padded and in `format`. */
function sensorFrame(
  orientation: FrameOrientation,
  pixelFormat: string,
  order: number[],
  bpp: number,
  isMirrored = false,
): CameraFrame {
  const sideways = orientation === 'left' || orientation === 'right';
  const [width, height] = sideways ? [H, W] : [W, H];
  const bytesPerRow = width * bpp + 7;
  // Padding and alpha are 255, so reading them by mistake shows up.
  const data = new Uint8Array(bytesPerRow * height).fill(255);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const shown = isMirrored ? W - 1 - x : x;
      const [col, row] = {
        up: [shown, y],
        down: [W - 1 - shown, H - 1 - y],
        // 'left' needs a clockwise quarter turn, so the first row is the left column.
        left: [y, W - 1 - shown],
        right: [H - 1 - y, shown],
      }[orientation];
      colour(x, y).forEach((v, c) => {
        data[row * bytesPerRow + col * bpp + order[c]] = v;
      });
    }
  }
  return { data, width, height, bytesPerRow, pixelFormat, orientation, isMirrored };
}

const upright = Array.from({ length: H * W }, (_, i) => colour(i % W, Math.floor(i / W))).flat();

describe('decodeFrame', () => {
  const formats: [string, number[], number][] = [
    ['rgb-bgra-8-bit', [2, 1, 0], 4],
    ['rgb-rgba-8-bit', [0, 1, 2], 4],
    ['rgb-rgb-8-bit', [0, 1, 2], 3],
  ];
  const orientations: FrameOrientation[] = ['up', 'right', 'down', 'left'];
  for (const [format, order, bpp] of formats) {
    for (const orientation of orientations) {
      for (const mirrored of [false, true]) {
        test(`${format}, ${orientation}, mirrored ${mirrored}`, () => {
          const image = decodeFrame(sensorFrame(orientation, format, order, bpp, mirrored));
          expect([image.width, image.height]).toEqual([W, H]);
          expect(Array.from(image.data)).toEqual(upright);
        });
      }
    }
  }

  test('refuses formats and sizes it does not know', () => {
    const frame = sensorFrame('up', 'rgb-bgra-8-bit', [2, 1, 0], 4);
    expect(() => decodeFrame({ ...frame, pixelFormat: 'yuv-420-8-bit-full' })).toThrow('Unsupported');
    expect(() => decodeFrame({ ...frame, bytesPerRow: 8 })).toThrow('does not fit');
    expect(() => decodeFrame({ ...frame, data: frame.data.slice(0, 30) })).toThrow('does not fit');
  });

  test('thins out large frames', () => {
    const frame = { ...sensorFrame('up', 'rgb-rgb-8-bit', [0, 1, 2], 3), width: 1280, height: 720, bytesPerRow: 3840 };
    const image = decodeFrame({ ...frame, data: new Uint8Array(3840 * 720) });
    expect([image.width, image.height]).toEqual([640, 360]);
  });
});

test('fitSimilarity finds rotation, scale and shift again', () => {
  const from: Point[] = [[0, 0], [10, 0], [5, 8], [2, 14]];
  const [a, b, tx, ty] = [1.2, -0.5, 30, -7];
  const to = from.map(([x, y]): Point => [a * x - b * y + tx, b * x + a * y + ty]);
  fitSimilarity(from, to).forEach((v, i) => expect(v).toBeCloseTo([a, b, tx, ty][i], 6));
});

test('sampleToTensor separates colours, in the order asked for', () => {
  const image = { data: new Uint8Array([1, 2, 3, 4, 5, 6]), width: 2, height: 1 };
  expect(Array.from(sampleToTensor(image, 2, 1, [1, 0, 0, 0], 'rgb'))).toEqual([1, 4, 2, 5, 3, 6]);
  expect(Array.from(sampleToTensor(image, 2, 1, [1, 0, 0, 0], 'bgr'))).toEqual([3, 6, 2, 5, 1, 4]);
  // Half a pixel to the right is the average; outside is black.
  expect(sampleToTensor(image, 1, 1, [1, 0, 0.5, 0], 'rgb')[0]).toBeCloseTo(2.5);
  expect(sampleToTensor(image, 1, 1, [1, 0, 5, 0], 'rgb')[0]).toBe(0);
});

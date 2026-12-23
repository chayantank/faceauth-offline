/** Times each step on this phone, on a generated camera picture without a face. */

import { decodeFrame } from '../core/image';
import { detectFaces, embedFace, liveScore } from '../core/models';
import type { Face, Sessions } from '../core/models';

/** Milliseconds, the middle of the runs. */
export interface Speed {
  decode: number;
  detect: number;
  embed: number;
  live: number;
}

const RUNS = 10;
const WIDTH = 480;
const HEIGHT = 640;

export async function measureSpeed(models: Sessions): Promise<Speed> {
  const frame = {
    data: new Uint8Array(WIDTH * HEIGHT * 4).map((_, i) => i % 251),
    width: WIDTH,
    height: HEIGHT,
    bytesPerRow: WIDTH * 4,
    pixelFormat: 'rgb-rgba-8-bit',
    orientation: 'up' as const,
    isMirrored: false,
  };
  const image = decodeFrame(frame);
  const face: Face = {
    box: [140, 180, 340, 440],
    landmarks: [[195, 280], [285, 280], [240, 330], [205, 385], [275, 385]],
    score: 1,
  };
  const time = async (step: () => unknown) => {
    // The first run also sets things up, so it doesn't count.
    await step();
    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const start = performance.now();
      await step();
      times.push(performance.now() - start);
    }
    return times.sort((a, b) => a - b)[RUNS / 2];
  };
  return {
    decode: await time(() => decodeFrame(frame)),
    detect: await time(() => detectFaces(models.detector, image)),
    embed: await time(() => embedFace(models.recognizer, image, face)),
    live: await time(() => liveScore(models.antispoof, image, face)),
  };
}

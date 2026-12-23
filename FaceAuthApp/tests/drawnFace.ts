/** A drawn face, so that no test needs a photo of a real person. */

import type { Point, RgbImage } from '../src/core/image';

export interface Look {
  skin: [number, number, number];
  hair: [number, number, number];
  /** Sizes, in eye distances. */
  faceWidth: number;
  eyeSize: number;
  browHeight: number;
  noseWidth: number;
  mouthWidth: number;
  lips: [number, number, number];
}

export const ANNA: Look = {
  skin: [224, 178, 150], hair: [60, 38, 25], faceWidth: 1.12, eyeSize: 0.17,
  browHeight: 0.3, noseWidth: 0.2, mouthWidth: 0.42, lips: [178, 82, 82],
};
export const BEN: Look = {
  skin: [150, 104, 78], hair: [18, 16, 18], faceWidth: 1.3, eyeSize: 0.13,
  browHeight: 0.22, noseWidth: 0.3, mouthWidth: 0.52, lips: [120, 66, 62],
};

/** Distance between the eyes in the drawing, and where the tip of the nose is. */
export const EYES = 100;
export const NOSE: Point = [200, 240];

const smooth = (edge: number, width: number, v: number) => {
  const t = Math.max(0, Math.min(1, (edge - v) / width + 0.5));
  return t * t * (3 - 2 * t);
};

export function drawFace(look: Look): RgbImage {
  const width = 400;
  const height = 480;
  const data = new Uint8Array(width * height * 3);
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const x = (px - NOSE[0]) / EYES;
      const y = (py - NOSE[1]) / EYES;
      let c: number[] = [110, 110, 110];
      const paint = (colour: number[], amount: number) => {
        c = c.map((v, i) => v + (colour[i] - v) * amount);
      };
      const w = look.faceWidth;
      const side = Math.abs(x);
      // Hair, neck, then the face with softer light towards its edges.
      paint(look.hair, smooth(1, 0.05, Math.hypot(x / (w * 1.12), (y + 0.35) / 1.55)));
      paint(look.skin.map(v => v * 0.75), smooth(0.55, 0.05, side) * smooth(0, 0.05, 0.9 - y));
      const oval = Math.hypot(x / w, (y - (y > 0 ? 0.02 : -0.05)) / (y > 0 ? 1.28 : 1.45));
      paint(look.skin.map(v => v * (1.08 - 0.35 * oval ** 3 - 0.06 * x)), smooth(1, 0.04, oval));
      paint(look.hair, smooth(1, 0.05, oval) * smooth(0, 0.1, y + 1.12));
      // Eye sockets, brows, eyes.
      const ex = side - 0.5;
      const ey = y + 0.57;
      paint(look.skin.map(v => v * 0.72), 0.55 * smooth(1, 0.7, Math.hypot(ex / 0.32, ey / 0.2)));
      const brow = ey + look.browHeight - 0.12 * ex * ex - 0.02;
      paint(look.hair, 0.85 * smooth(0.05, 0.04, Math.abs(brow)) * smooth(0.27, 0.06, Math.abs(ex)));
      const lid = Math.hypot(ex / look.eyeSize, ey / (look.eyeSize * 0.52));
      paint([45, 30, 25], smooth(1.22, 0.15, lid));
      paint([238, 234, 230], smooth(1, 0.12, lid));
      const iris = Math.hypot(ex, ey) / look.eyeSize;
      paint([70, 48, 35], smooth(1, 0.12, lid) * smooth(0.5, 0.08, iris));
      paint([10, 8, 8], smooth(1, 0.12, lid) * smooth(0.24, 0.08, iris));
      paint([255, 255, 255], smooth(0.05, 0.03, Math.hypot(side - 0.47, ey + 0.03)));
      // Nose: shaded sides, bright ridge and tip, nostrils.
      const along = smooth(0.12, 0.1, y) * smooth(0, 0.3, -0.45 - y);
      paint(look.skin.map(v => v * 0.74), 0.5 * along * smooth(0.07, 0.08, Math.abs(side - 0.15)));
      paint(look.skin.map(v => Math.min(255, v * 1.15)), 0.6 * along * smooth(0.06, 0.08, side));
      paint(look.skin.map(v => Math.min(255, v * 1.15)), 0.6 * smooth(0.12, 0.12, Math.hypot(x, y)));
      paint(look.skin.map(v => v * 0.66), 0.7 * smooth(0.05, 0.06, Math.abs(y - 0.15)) * smooth(look.noseWidth, 0.08, side));
      paint([50, 25, 22], 0.85 * smooth(1, 0.5, Math.hypot((side - look.noseWidth * 0.5) / 0.065, (y - 0.13) / 0.035)));
      // Mouth and chin.
      const my = y - 0.58;
      const lip = Math.hypot(x / look.mouthWidth, my / 0.13);
      paint(look.lips, 0.9 * smooth(1, 0.12, lip));
      paint([70, 25, 28], 0.9 * smooth(0.014, 0.02, Math.abs(my)) * smooth(look.mouthWidth, 0.05, side));
      paint(look.skin.map(v => v * 0.7), 0.45 * smooth(1, 0.8, Math.hypot(x / 0.35, (y - 0.82) / 0.07)));
      const i = (py * width + px) * 3;
      for (let k = 0; k < 3; k++) data[i + k] = Math.max(0, Math.min(255, Math.round(c[k])));
    }
  }
  return { data, width, height };
}

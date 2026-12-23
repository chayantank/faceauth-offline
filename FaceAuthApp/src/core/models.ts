/** The three models: what goes in, what comes out. Sources and licences: MODELS.md. */

import { Tensor } from 'onnxruntime-common';
import type { InferenceSession } from 'onnxruntime-common';

import { fitSimilarity, sampleToTensor } from './image';
import type { Point, RgbImage } from './image';

export type Session = Pick<InferenceSession, 'run'>;

export interface Sessions {
  detector: Session;
  recognizer: Session;
  antispoof: Session;
}

export const MODEL_FILES = {
  detector: { file: 'face_detection_yunet_2026may.onnx', bytes: 229738 },
  recognizer: { file: 'face_recognition_sface_2021dec_int8.onnx', bytes: 9896933 },
  antispoof: { file: 'minifasnet_v2.onnx', bytes: 1812485 },
} as const;

/** Stored with every enrolment. Numbers from different models can't be compared. */
export const EMBEDDING_MODEL = 'sface_2021dec_int8';

export interface Face {
  /** Left, top, right, bottom, in pixels of the image given to `detectFaces`. */
  box: [number, number, number, number];
  /** Eye, eye, nose, mouth corner, mouth corner. In each pair, the one on the left of the picture is first. */
  landmarks: [Point, Point, Point, Point, Point];
  score: number;
}

const DETECTOR_SIDE = 320;
const DETECTOR_STRIDES = [8, 16, 32];
const MIN_FACE_SCORE = 0.7;
const MAX_OVERLAP = 0.3;

function overlap(a: Face['box'], b: Face['box']): number {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  const area = (r: Face['box']) => (r[2] - r[0]) * (r[3] - r[1]);
  return (w * h) / (area(a) + area(b) - w * h);
}

/** Find faces with YuNet, best score first. */
export async function detectFaces(detector: Session, image: RgbImage): Promise<Face[]> {
  const scale = Math.max(image.width, image.height) / DETECTOR_SIDE;
  // The network halves the picture five times, so both sides must be multiples of 32.
  const width = Math.ceil(image.width / scale / 32) * 32;
  const height = Math.ceil(image.height / scale / 32) * 32;
  // Pixel centres line up: output 0 is the middle of the first `scale` source pixels.
  const shift = (scale - 1) / 2;
  const input = sampleToTensor(image, width, height, [scale, 0, shift, shift], 'bgr');
  const output = await detector.run({
    input: new Tensor('float32', input, [1, 3, height, width]),
  });
  const values = (name: string) => output[name].data as Float32Array;

  const found: Face[] = [];
  for (const stride of DETECTOR_STRIDES) {
    const cls = values(`cls_${stride}`);
    const obj = values(`obj_${stride}`);
    const bbox = values(`bbox_${stride}`);
    const kps = values(`kps_${stride}`);
    const cols = width / stride;
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(cls[i] * obj[i]);
      if (!(score >= MIN_FACE_SCORE)) continue;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const toImage = (v: number) => v * stride * scale + shift;
      const cx = toImage(col + bbox[i * 4]);
      const cy = toImage(row + bbox[i * 4 + 1]);
      const w = Math.exp(bbox[i * 4 + 2]) * stride * scale;
      const h = Math.exp(bbox[i * 4 + 3]) * stride * scale;
      const point = (k: number): Point => [
        toImage(col + kps[i * 10 + k * 2]),
        toImage(row + kps[i * 10 + k * 2 + 1]),
      ];
      found.push({
        box: [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2],
        landmarks: [point(0), point(1), point(2), point(3), point(4)],
        score,
      });
    }
  }

  found.sort((a, b) => b.score - a.score);
  const kept: Face[] = [];
  for (const face of found) {
    if (kept.every(k => overlap(k.box, face.box) <= MAX_OVERLAP)) kept.push(face);
  }
  return kept;
}

const ALIGNED_SIDE = 112;

/** Where SFace expects eyes, nose and mouth corners in its 112 x 112 input. */
const ALIGNED_LANDMARKS: readonly Point[] = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];

/** Turn a face into 128 numbers with SFace. The result has length 1. */
export async function embedFace(
  recognizer: Session,
  image: RgbImage,
  face: Face,
): Promise<Float32Array> {
  const toImage = fitSimilarity(ALIGNED_LANDMARKS, face.landmarks);
  const input = sampleToTensor(image, ALIGNED_SIDE, ALIGNED_SIDE, toImage, 'rgb');
  const output = await recognizer.run({
    data: new Tensor('float32', input, [1, 3, ALIGNED_SIDE, ALIGNED_SIDE]),
  });
  return normalize(output.fc1.data as Float32Array);
}

export function normalize(v: Float32Array): Float32Array {
  let sum = 0;
  for (const x of v) sum += x * x;
  if (!(sum > 0 && sum < Infinity)) throw new Error('Embedding is not usable');
  const length = Math.sqrt(sum);
  return v.map(x => x / length);
}

const SPOOF_SIDE = 80;
const SPOOF_CROP = 2.7;
const LIVE_CLASS = 1;

/**
 * MiniFASNetV2's opinion, 0 to 1, on whether this is a face in front of the
 * camera and not a print or a screen. It looks at the face and what is around it.
 */
export async function liveScore(
  antispoof: Session,
  image: RgbImage,
  face: Face,
): Promise<number> {
  const [x1, y1, x2, y2] = face.box;
  const zoom = Math.min(
    SPOOF_CROP,
    (image.width - 1) / (x2 - x1),
    (image.height - 1) / (y2 - y1),
  );
  const w = (x2 - x1) * zoom;
  const h = (y2 - y1) * zoom;
  // Keep the crop's size and slide it back inside the picture, as the original code does.
  const left = Math.max(0, Math.min((x1 + x2 - w) / 2, image.width - 1 - w));
  const top = Math.max(0, Math.min((y1 + y2 - h) / 2, image.height - 1 - h));
  const input = stretchToTensor(image, left, top, w + 1, h + 1, SPOOF_SIDE);
  const output = await antispoof.run({
    input: new Tensor('float32', input, [1, 3, SPOOF_SIDE, SPOOF_SIDE]),
  });
  return (output.output.data as Float32Array)[LIVE_CLASS];
}

/** Resize a rectangle to a square, width and height separately, as BGR. */
function stretchToTensor(
  image: RgbImage,
  left: number,
  top: number,
  width: number,
  height: number,
  side: number,
): Float32Array {
  const out = new Float32Array(side * side * 3);
  const { data } = image;
  const clampX = (v: number) => Math.max(0, Math.min(image.width - 1, v));
  const clampY = (v: number) => Math.max(0, Math.min(image.height - 1, v));
  for (let y = 0; y < side; y++) {
    const sy = clampY(top + ((y + 0.5) * height) / side - 0.5);
    const y0 = Math.floor(sy);
    const y1 = clampY(y0 + 1);
    for (let x = 0; x < side; x++) {
      const sx = clampX(left + ((x + 0.5) * width) / side - 0.5);
      const x0 = Math.floor(sx);
      const x1 = clampX(x0 + 1);
      for (let c = 0; c < 3; c++) {
        const at = (yy: number, xx: number) => data[(yy * image.width + xx) * 3 + c];
        const upper = at(y0, x0) + (at(y0, x1) - at(y0, x0)) * (sx - x0);
        const lower = at(y1, x0) + (at(y1, x1) - at(y1, x0)) * (sx - x0);
        out[(2 - c) * side * side + y * side + x] = upper + (lower - upper) * (sy - y0);
      }
    }
  }
  return out;
}

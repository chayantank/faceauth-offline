/** Loads the app's own model files, and JPEG pictures, in Node. For tests and measurements. */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { decode } from 'jpeg-js';
import { InferenceSession } from 'onnxruntime-node';

import type { RgbImage } from '../src/core/image';
import { MODEL_FILES } from '../src/core/models';
import type { Sessions } from '../src/core/models';

const MODEL_DIR = join(__dirname, '../assets/models');

export async function loadModels(recognizerPath?: string): Promise<Sessions> {
  const open = (path: string) => InferenceSession.create(path, { intraOpNumThreads: 2, logSeverityLevel: 3 });
  const inApp = (name: keyof typeof MODEL_FILES) => join(MODEL_DIR, MODEL_FILES[name].file);
  return {
    detector: await open(inApp('detector')),
    recognizer: await open(recognizerPath ?? inApp('recognizer')),
    antispoof: await open(inApp('antispoof')),
  };
}

export function readJpeg(path: string): RgbImage {
  const { data, width, height } = decode(readFileSync(path), { useTArray: true, formatAsRGBA: false });
  return { data, width, height };
}

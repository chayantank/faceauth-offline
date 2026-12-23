/**
 * Accuracy on LFW, with the same code and model files as the app.
 *
 *   npm run measure:lfw -- <folder> [other SFace .onnx file]
 *
 * <folder> needs pairs.txt and the unpacked lfw/ folder. See README, Accuracy.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { MATCH_THRESHOLD } from '../src/core/matching';
import { detectFaces, embedFace, liveScore } from '../src/core/models';
import type { Face } from '../src/core/models';
import { loadModels, readJpeg } from './node-models';

interface Pair {
  a: string;
  b: string;
  same: boolean;
  fold: number;
}

interface Reading {
  embedding: number[] | null;
  live: number;
}

const [folder, otherModel] = process.argv.slice(2);
if (!folder) throw new Error('Usage: npm run measure:lfw -- <folder with pairs.txt and lfw/>');

function readPairs(): Pair[] {
  const lines = readFileSync(join(folder, 'pairs.txt'), 'utf8').trim().split('\n');
  const [folds, perKind] = lines[0].split('\t').map(Number);
  const file = (name: string, n: string) => `${name}/${name}_${n.padStart(4, '0')}.jpg`;
  const pairs = lines.slice(1).map((line, i): Pair => {
    const f = line.trim().split('\t');
    const fold = Math.floor(i / (2 * perKind));
    return f.length === 3
      ? { a: file(f[0], f[1]), b: file(f[0], f[2]), same: true, fold }
      : { a: file(f[0], f[1]), b: file(f[2], f[3]), same: false, fold };
  });
  if (pairs.length !== folds * perKind * 2) throw new Error('pairs.txt is not complete');
  return pairs;
}

/** LFW's subject is in the middle of the picture; other people can be in it too. */
function centralFace(faces: Face[], width: number, height: number): Face | undefined {
  const away = ({ box }: Face) =>
    Math.hypot((box[0] + box[2] - width) / 2, (box[1] + box[3] - height) / 2);
  return [...faces].sort((p, q) => away(p) - away(q))[0];
}

async function readAll(files: string[]): Promise<Map<string, Reading>> {
  const cache = join(folder, `readings-${basename(otherModel ?? 'app')}.json`);
  const done = new Map<string, Reading>(
    existsSync(cache) ? JSON.parse(readFileSync(cache, 'utf8')) : [],
  );
  const save = () => writeFileSync(cache, JSON.stringify([...done]));
  const models = await loadModels(otherModel);
  for (const file of files) {
    if (done.has(file)) continue;
    const image = readJpeg(join(folder, 'lfw', file));
    const face = centralFace(await detectFaces(models.detector, image), image.width, image.height);
    done.set(file, {
      embedding: face ? Array.from(await embedFace(models.recognizer, image, face)) : null,
      live: face ? await liveScore(models.antispoof, image, face) : NaN,
    });
    if (done.size % 1000 === 0) {
      save();
      console.log(`${done.size} of ${files.length} pictures`);
    }
  }
  save();
  return done;
}

/** 95% Wilson interval for a share. */
function interval(hits: number, total: number): string {
  const z = 1.96;
  const p = hits / total;
  const middle = (p + (z * z) / (2 * total)) / (1 + (z * z) / total);
  const half =
    (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / (1 + (z * z) / total);
  return `${percent(p)} (95% interval ${percent(middle - half)} to ${percent(middle + half)}; ${hits} of ${total})`;
}
const percent = (p: number) => `${(100 * p).toFixed(p < 0.001 ? 4 : 2)}%`;

async function main() {
  const pairs = readPairs();
  const files = [...new Set(pairs.flatMap(p => [p.a, p.b]))].sort();
  const readings = await readAll(files);
  const missed = files.filter(f => !readings.get(f)!.embedding);
  const compare = (a: string, b: string) => {
    const x = readings.get(a)!.embedding;
    const y = readings.get(b)!.embedding;
    // No face found means no match, as in the app.
    return x && y ? x.reduce((sum, v, i) => sum + v * y[i], 0) : -1;
  };
  const scored = pairs.map(p => ({ ...p, score: compare(p.a, p.b) }));
  const correct = (list: typeof scored, t: number) =>
    list.filter(p => p.score >= t === p.same).length;

  // Standard protocol: for each fold, the threshold comes from the other nine.
  const grid = Array.from({ length: 1001 }, (_, i) => i / 1000);
  const folds = [...new Set(scored.map(p => p.fold))].map(fold => {
    const rest = scored.filter(p => p.fold !== fold);
    const test = scored.filter(p => p.fold === fold);
    let best = 0;
    let bestCorrect = -1;
    for (const t of grid) {
      const c = correct(rest, t);
      if (c > bestCorrect) [best, bestCorrect] = [t, c];
    }
    return { threshold: best, hits: correct(test, best), total: test.length };
  });
  const rates = folds.map(f => f.hits / f.total);
  const mean = rates.reduce((a, b) => a + b, 0) / rates.length;
  const error = Math.sqrt(
    rates.reduce((s, r) => s + (r - mean) ** 2, 0) / (rates.length - 1) / rates.length,
  );
  console.log(`\nPictures: ${files.length}. No face found: ${missed.length}`);
  console.log(`10-fold accuracy: ${percent(mean)} +/- ${percent(error)} (standard error over folds)`);
  console.log(`  pooled: ${interval(folds.reduce((s, f) => s + f.hits, 0), scored.length)}`);
  console.log(`  thresholds: ${folds.map(f => f.threshold.toFixed(3)).join(' ')}`);

  const same = scored.filter(p => p.same);
  const different = scored.filter(p => !p.same);
  console.log(`\nAt the app's threshold, ${MATCH_THRESHOLD}, on the 6,000 pairs:`);
  console.log(`  same person rejected: ${interval(same.filter(p => p.score < MATCH_THRESHOLD).length, same.length)}`);
  console.log(`  different people accepted: ${interval(different.filter(p => p.score >= MATCH_THRESHOLD).length, different.length)}`);

  // Many more comparisons of different people. LFW's folds share no people, so
  // folds 1-5 can set the threshold and folds 6-10 can test it.
  const half = (from: number) => {
    const names = [...new Set(
      scored.filter(p => Math.floor(p.fold / 5) === from).flatMap(p => [p.a, p.b]),
    )].filter(f => readings.get(f)!.embedding);
    const vectors = names.map(f => Float32Array.from(readings.get(f)!.embedding!));
    const who = names.map(f => f.split('/')[0]);
    const counts = new Array<number>(1001).fill(0);
    let total = 0;
    for (let i = 0; i < vectors.length; i++) {
      for (let j = 0; j < i; j++) {
        if (who[i] === who[j]) continue;
        let dot = 0;
        for (let k = 0; k < 128; k++) dot += vectors[i][k] * vectors[j][k];
        counts[Math.max(0, Math.floor(dot * 1000 + 1e-6))]++;
        total++;
      }
    }
    const acceptedAt = (t: number) =>
      counts.slice(Math.round(t * 1000)).reduce((a, b) => a + b, 0);
    return { total, acceptedAt };
  };
  const choose = half(0);
  const test = half(1);
  const target = grid.find(t => choose.acceptedAt(t) / choose.total <= 1e-4);
  console.log(`\nAll comparisons of different people:`);
  console.log(`  folds 1-5: 1 in 10,000 accepted needs a threshold of ${target}`);
  console.log(`  folds 6-10 at ${MATCH_THRESHOLD}: ${percent(test.acceptedAt(MATCH_THRESHOLD) / test.total)} accepted (${test.acceptedAt(MATCH_THRESHOLD)} of ${test.total})`);
  const testSame = same.filter(p => p.fold >= 5);
  console.log(`  same person rejected, folds 6-10 at ${MATCH_THRESHOLD}: ${interval(testSame.filter(p => p.score < MATCH_THRESHOLD).length, testSame.length)}`);

  const live = files.map(f => readings.get(f)!.live).filter(v => !Number.isNaN(v));
  console.log(`\nMiniFASNet calls ${interval(live.filter(v => v >= 0.5).length, live.length)} of these pictures live`);
}

main();

/**
 * The app's core with its real models, on drawn faces in a simulated camera.
 * @jest-environment ./tests/ortEnvironment.js
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Direction } from '../src/core/challenge';
import type { RgbImage } from '../src/core/image';
import { MATCH_THRESHOLD, makeEnrolment } from '../src/core/matching';
import type { Enrolment } from '../src/core/matching';
import { detectFaces, liveScore, MODEL_FILES, normalize } from '../src/core/models';
import type { Sessions } from '../src/core/models';
import { AuthSession, EnrolSession } from '../src/core/session';
import type { AuthStatus } from '../src/core/session';
import { loadModels } from '../scripts/node-models';
import { FLAT, FRONTAL, HEAD, render } from '../scripts/scene';
import type { Pose, Shape } from '../scripts/scene';
import { ANNA, BEN, drawFace, EYES, NOSE } from './drawnFace';

jest.setTimeout(60_000);

const drawings = new Map([ANNA, BEN].map(look => [look, drawFace(look)]));
const show = (look: typeof ANNA, shape: Shape, pose: Partial<Pose> = {}) =>
  render(drawings.get(look)!, NOSE, EYES, shape, { ...FRONTAL, ...pose });

let models: Sessions;
let front: RgbImage;
let left: RgbImage;
let right: RgbImage;
let anna: Enrolment;

async function enrol(image: RgbImage, name: string): Promise<Enrolment> {
  const session = new EnrolSession(models, MATCH_THRESHOLD);
  for (let i = 0; i < 10; i++) {
    const status = await session.next(image);
    if (status.state === 'done') return makeEnrolment(name, status.embeddings, 0);
  }
  throw new Error('Enrolment did not finish');
}

/** Show the pictures one after the other, 200 ms apart, until the sign-in ends. */
async function signIn(
  pictures: RgbImage[],
  { people = [anna], threshold = MATCH_THRESHOLD, directions = ['right', 'left'] as Direction[], gap = 200 } = {},
): Promise<AuthStatus> {
  const session = new AuthSession(models, people, threshold, directions);
  let status: AuthStatus = { state: 'searching', hint: 'no_face' };
  for (let i = 0; i < pictures.length && status.state !== 'done'; i++) {
    status = await session.next(pictures[i], i * gap);
  }
  return status;
}

beforeAll(async () => {
  models = await loadModels();
  front = show(ANNA, HEAD);
  right = show(ANNA, HEAD, { yaw: 28 });
  left = show(ANNA, HEAD, { yaw: -28 });
  anna = await enrol(front, 'Anna');
});

test('MODELS.md and the app name the model files that are here', () => {
  const doc = readFileSync(join(__dirname, '../../MODELS.md'), 'utf8');
  for (const { file, bytes } of Object.values(MODEL_FILES)) {
    const data = readFileSync(join(__dirname, '../assets/models', file));
    expect(data.length).toBe(bytes);
    expect(doc).toContain(file);
    expect(doc).toContain(createHash('sha256').update(data).digest('hex'));
  }
});

test('the README gives its accuracy for the threshold that the app uses', () => {
  const readme = readFileSync(join(__dirname, '../../README.md'), 'utf8');
  expect(readme).toContain(`at the app's threshold of ${MATCH_THRESHOLD}`);
});

test('finds a face where it was drawn, and none in noise', async () => {
  const drawn = drawFace(ANNA);
  const [face, ...others] = await detectFaces(models.detector, drawn);
  expect(others).toEqual([]);
  const expected = [[-0.5, -0.57], [0.5, -0.57], [0, 0], [-0.42, 0.58], [0.42, 0.58]];
  face.landmarks.forEach(([x, y], i) => {
    const away = Math.hypot(x - NOSE[0] - expected[i][0] * EYES, y - NOSE[1] - expected[i][1] * EYES);
    expect(away).toBeLessThan(0.2 * EYES);
  });
  const noise = { width: 320, height: 320, data: new Uint8Array(320 * 320 * 3).map((_, i) => (i * 7919) % 256) };
  expect(await detectFaces(models.detector, noise)).toEqual([]);
});

test('the liveness model answers with a share', async () => {
  const [face] = await detectFaces(models.detector, front);
  const score = await liveScore(models.antispoof, front, face);
  expect(score).toBeGreaterThanOrEqual(0);
  expect(score).toBeLessThanOrEqual(1);
});

test('lets the enrolled person in after the right turns', async () => {
  const status = await signIn([front, front, front, right, front, left, front]);
  expect(status).toMatchObject({ state: 'done', outcome: { result: 'match', person: { name: 'Anna' } } });
});

test('turns away someone else', async () => {
  // Two drawings look far more alike than two people, so this test is stricter than the app.
  const ben = show(BEN, HEAD);
  const status = await signIn([ben, ben, ben], { threshold: 0.95 });
  expect(status).toMatchObject({ state: 'done', outcome: { result: 'no_match', person: null } });
  const own = await signIn([front, front, front], { threshold: 0.95 });
  expect(own).toMatchObject({ state: 'turn' });
  // At the app's threshold: a stored vector that has nothing to do with this face.
  const stranger = makeEnrolment('X', [normalize(new Float32Array(128).map((_, i) => Math.sin(i * i)))], 0);
  expect(await signIn([front, front, front], { people: [stranger] })).toMatchObject({
    outcome: { result: 'no_match' },
  });
});

test('a flat picture that is moved, tilted and zoomed never passes', async () => {
  const flat = show(ANNA, FLAT);
  const moves = [{ yaw: 30 }, { yaw: -30 }, { x: 0.3 }, { distance: 4 }, { pitch: 30, roll: 10 }];
  const pictures = moves.map(pose => show(ANNA, FLAT, pose));
  // Around and around, until the time is up.
  const show30s = Array.from({ length: 150 }, (_, i) => pictures[Math.floor(i / 2) % pictures.length]);
  const status = await signIn([flat, flat, flat, ...show30s]);
  expect(status).toMatchObject({ state: 'done', outcome: { person: null } });
  expect(status).not.toMatchObject({ outcome: { result: 'match' } });
});

test('ends on a wrong turn, a lost face and a timeout', async () => {
  const start = [front, front, front];
  const empty = { ...front, data: new Uint8Array(front.data.length) };
  const reason = async (...args: Parameters<typeof signIn>) => {
    const status = await signIn(...args);
    return status.state === 'done' ? status.outcome.reason : status.state;
  };
  expect(await reason([...start, left])).toBe('wrong_direction');
  expect(await reason([...start, ...Array(10).fill(empty)])).toBe('face_lost');
  expect(await reason([...start, ...Array(40).fill(front)], { gap: 900 })).toBe('timeout');
});

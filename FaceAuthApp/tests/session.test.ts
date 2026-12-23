/** The rules of a sign-in and an enrolment. The models are replaced, so each picture says what they see. */

import type { Direction } from '../src/core/challenge';
import type { RgbImage } from '../src/core/image';
import { makeEnrolment } from '../src/core/matching';
import type { Sessions } from '../src/core/models';
import { AuthSession, EnrolSession } from '../src/core/session';
import type { AuthStatus } from '../src/core/session';
import { HEAD, see } from './headPoints';

jest.mock('../src/core/models', () => ({
  ...jest.requireActual('../src/core/models'),
  detectFaces: async (_: unknown, shot: Shot) => shot.faces,
  embedFace: async (_: unknown, shot: Shot) => shot.who,
  liveScore: async (_: unknown, shot: Shot) => shot.live,
}));

interface Shot {
  faces: { landmarks: ReturnType<typeof see>; box: number[]; score: number }[];
  who: Float32Array;
  live: number;
}

const ANNA = new Float32Array([1, 0, 0]);
const BEN = new Float32Array([0, 1, 0]);
/** Like Anna, but only 0.6 similar. */
const ANNA_BADLY_LIT = new Float32Array([0.6, 0, 0.8]);

function picture(yaw = 0, change: Partial<Shot> & { x?: number; width?: number } = {}): Shot {
  const { x = 240, width = 200, ...rest } = change;
  const box = [x - width / 2, 200, x + width / 2, 200 + width * 1.3];
  return { faces: [{ landmarks: see(HEAD, yaw), box, score: 0.9 }], who: ANNA, live: 0.9, ...rest };
}
const front = picture();
const right = picture(30);
const left = picture(-30);
const nobody = { ...front, faces: [] };
const crowd = { ...front, faces: [...front.faces, ...picture(0, { x: 60 }).faces] };

const people = [makeEnrolment('Anna', [ANNA], 0), makeEnrolment('Ben', [BEN], 0)];
const models = {} as Sessions;

/** Shows the pictures 200 ms apart and returns the last answer. */
async function signIn(shots: Shot[], gap = 200, directions: Direction[] = ['right', 'left']): Promise<AuthStatus> {
  const session = new AuthSession(models, people, 0.43, directions);
  let status: AuthStatus = { state: 'searching', hint: 'no_face' };
  for (const [i, s] of shots.entries()) {
    status = await session.next(s as unknown as RgbImage, i * gap);
  }
  return status;
}
const start = [front, front, front];
const done = (result: string, more = {}) => ({ state: 'done', outcome: { result, person: null, ...more } });

describe('sign-in', () => {
  test('names the person after all turns, with the lowest similarity', async () => {
    const shots = [...start, right, picture(0, { who: ANNA_BADLY_LIT }), left];
    expect(await signIn(shots)).toEqual({ state: 'centre', step: 2, steps: 2 });
    const status = await signIn([...shots, front]);
    expect(status).toMatchObject(done('match', { person: { name: 'Anna' } }));
    expect((status as any).outcome.similarity).toBeCloseTo(0.6);
    expect(await signIn([...shots, front, crowd])).toEqual(status);
  });

  test("another person's turn, or return to the middle, does not count", async () => {
    // Also not when that person is enrolled.
    expect(await signIn([...start, picture(30, { who: BEN })])).toMatchObject({ state: 'turn', step: 1 });
    expect(await signIn([...start, right, picture(0, { who: BEN })])).toMatchObject({ state: 'centre', step: 1 });
    const others = Array.from({ length: 130 }, (_, i) => picture([30, 0, -30, 0][i % 4], { who: BEN }));
    expect(await signIn([...start, right, front, ...others.slice(2)])).toMatchObject({ state: 'done', outcome: { person: null } });
  });

  test('every one of the first pictures must show the same enrolled person', async () => {
    const stranger = new Float32Array([0, 0, 1]);
    expect(await signIn([front, front, picture(0, { who: stranger })])).toMatchObject(done('no_match'));
    expect(await signIn([front, picture(0, { who: BEN }), front])).toMatchObject(done('no_match'));
  });

  test('a turn counts only after the head was back in the middle', async () => {
    expect(await signIn([...start, right, left])).toMatchObject({ state: 'centre', step: 1 });
    expect(await signIn([...start, right, picture(12)])).toMatchObject({ state: 'centre', step: 1 });
    expect(await signIn([...start, right, front])).toMatchObject({ state: 'turn', direction: 'left', step: 2 });
  });

  test('stopping halfway ends without a name', async () => {
    const half = [...start, right, front];
    expect(await signIn([...half, ...Array(130).fill(front)])).toMatchObject(done('challenge_failed', { reason: 'timeout' }));
    expect(await signIn([...half, nobody])).toMatchObject({ state: 'turn', step: 2 });
    expect(await signIn([...half, ...Array(6).fill(nobody)])).toMatchObject(done('challenge_failed', { reason: 'face_lost' }));
  });

  test('looks like a photo: at the start, or on average over the sign-in', async () => {
    const dull = picture(0, { live: 0.4 });
    expect(await signIn([dull, dull, dull])).toMatchObject(done('spoof_suspected'));
    const fake = picture(0, { live: 0 });
    const barely = picture(0, { live: 0.6 });
    expect(await signIn([barely, barely, barely, right, fake, left, fake])).toMatchObject(done('spoof_suspected'));
  });

  test('two faces, a small face or a turned face do not start it', async () => {
    const hint = async (s: Shot) => signIn([front, front, s]);
    expect(await hint(crowd)).toEqual({ state: 'searching', hint: 'several_faces' });
    expect(await hint(nobody)).toEqual({ state: 'searching', hint: 'no_face' });
    expect(await hint(picture(0, { width: 79 }))).toEqual({ state: 'searching', hint: 'too_small' });
    expect(await hint(right)).toEqual({ state: 'searching', hint: 'face_camera' });
    expect(await signIn([front, front, crowd, front, front])).toEqual({ state: 'searching', hint: 'hold_still' });
  });

  test('a second face or a jump during the turns ends it', async () => {
    const failed = (reason: string) => done('challenge_failed', { reason });
    expect(await signIn([...start, crowd])).toMatchObject(failed('several_faces'));
    expect(await signIn([...start, picture(0, { x: 370 })])).toMatchObject(failed('face_changed'));
    expect(await signIn([...start, picture(0, { width: 330 })])).toMatchObject(failed('face_changed'));
    expect(await signIn([...start, picture(0, { width: 120 })])).toMatchObject(failed('face_changed'));
    expect(await signIn([...start, picture(0, { x: 300 })])).toMatchObject({ state: 'turn' });
  });
});

describe('enrolment', () => {
  const enrol = async (shots: Shot[]) => {
    const session = new EnrolSession(models, 0.43);
    let status;
    for (const s of shots) status = await session.next(s as unknown as RgbImage);
    return status;
  };

  test('takes five pictures of one person who faces the camera', async () => {
    expect(await enrol([front, right, crowd, nobody, front])).toEqual({ state: 'collecting', count: 2 });
    expect(await enrol(Array(5).fill(front))).toEqual({ state: 'done', embeddings: Array(5).fill(ANNA) });
  });

  test('starts again when somebody else steps in', async () => {
    const ben = picture(0, { who: BEN });
    expect(await enrol([front, front, front, front, ben])).toEqual({ state: 'collecting', count: 1 });
  });
});

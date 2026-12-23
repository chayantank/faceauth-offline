/** One sign-in attempt and one enrolment, fed with upright camera images. */

import { CENTRE_THRESHOLD, facesCamera, headTurn, noseShift } from './challenge';
import type { Direction, Landmarks } from './challenge';
import type { Point, RgbImage } from './image';
import { ENROLMENT_FRAMES, findMatch, similarity } from './matching';
import type { Enrolment } from './matching';
import { detectFaces, embedFace, liveScore } from './models';
import type { Face, Sessions } from './models';

/** Smallest face, in pixels across, that is worth reading. */
const MIN_FACE_WIDTH = 80;
/** MiniFASNet must give "live" at least this much on average. */
export const LIVE_THRESHOLD = 0.5;
/** Frames facing the camera that are read before the first instruction. */
const START_FRAMES = 3;
const TIME_LIMIT_MS = 25_000;
/** The face may be out of sight for this long during the challenge. */
const MAX_GAP_MS = 1_000;

type Look = { face: Face } | { problem: 'no_face' | 'several_faces' | 'too_small' };

async function look(models: Sessions, image: RgbImage): Promise<Look> {
  const faces = await detectFaces(models.detector, image);
  if (faces.length === 0) return { problem: 'no_face' };
  if (faces.length > 1) return { problem: 'several_faces' };
  const [x1, , x2] = faces[0].box;
  if (x2 - x1 < MIN_FACE_WIDTH) return { problem: 'too_small' };
  return { face: faces[0] };
}

export type AuthResult = 'match' | 'no_match' | 'spoof_suspected' | 'challenge_failed';

export interface AuthOutcome {
  result: AuthResult;
  /** Why the challenge failed. */
  reason?: 'timeout' | 'wrong_direction' | 'face_lost' | 'several_faces' | 'face_changed';
  person: Enrolment | null;
  similarity: number;
  liveScore: number;
}

export type AuthStatus =
  | { state: 'searching'; hint: 'no_face' | 'several_faces' | 'too_small' | 'face_camera' | 'hold_still' }
  | { state: 'turn'; direction: Direction; step: number; steps: number }
  | { state: 'centre'; step: number; steps: number }
  | { state: 'done'; outcome: AuthOutcome };

const middle = (points: Landmarks[]): Point[] =>
  points[0].map((_, i): Point => [
    points.reduce((sum, p) => sum + p[i][0], 0) / points.length,
    points.reduce((sum, p) => sum + p[i][1], 0) / points.length,
  ]);

/**
 * A sign-in: recognise the face, then ask for head turns, and check after every
 * turn, and every return to the middle, that it is still the same person.
 */
export class AuthSession {
  private startFrames: { landmarks: Landmarks; box: Face['box'] }[] = [];
  private embeddings: Float32Array[] = [];
  private liveScores: number[] = [];
  private start: Landmarks | null = null;
  private personId: string | null = null;
  private person: Enrolment | null = null;
  private lowestSimilarity = 1;
  private step = 0;
  private waitingForCentre = false;
  private startedAt: number | null = null;
  private lastSeen = 0;
  private lastBox: Face['box'] | null = null;
  private outcome: AuthOutcome | null = null;

  constructor(
    private readonly models: Sessions,
    private readonly people: readonly Enrolment[],
    private readonly threshold: number,
    private readonly directions: readonly Direction[],
  ) {}

  /** `now` is a clock in milliseconds. Don't call again before the promise is done. */
  async next(image: RgbImage, now: number): Promise<AuthStatus> {
    if (this.outcome) return { state: 'done', outcome: this.outcome };
    const seen = await look(this.models, image);
    return this.start ? this.challenge(image, seen, now) : this.recognise(image, seen, now);
  }

  private async recognise(image: RgbImage, seen: Look, now: number): Promise<AuthStatus> {
    const restart = (hint: Extract<AuthStatus, { state: 'searching' }>['hint']): AuthStatus => {
      this.startFrames = [];
      this.embeddings = [];
      this.liveScores = [];
      return { state: 'searching', hint };
    };
    if ('problem' in seen) return restart(seen.problem);
    const { face } = seen;
    if (!facesCamera(face.landmarks)) return restart('face_camera');
    const last = this.startFrames[this.startFrames.length - 1];
    if (last && jumped(last.box, face.box)) return restart('hold_still');

    this.startFrames.push(face);
    this.embeddings.push(await embedFace(this.models.recognizer, image, face));
    this.liveScores.push(await liveScore(this.models.antispoof, image, face));
    if (this.startFrames.length < START_FRAMES) return { state: 'searching', hint: 'hold_still' };

    for (const embedding of this.embeddings) {
      const match = findMatch(embedding, this.people, this.threshold);
      this.lowestSimilarity = Math.min(this.lowestSimilarity, match.similarity);
      if (!match.person || (this.personId !== null && match.person.id !== this.personId)) {
        return this.finish({ result: 'no_match' });
      }
      this.personId = match.person.id;
      this.person = match.person;
    }
    if (this.live() < LIVE_THRESHOLD) return this.finish({ result: 'spoof_suspected' });

    this.start = middle(this.startFrames.map(f => f.landmarks));
    this.startedAt = this.lastSeen = now;
    this.lastBox = face.box;
    return this.status();
  }

  private async challenge(image: RgbImage, seen: Look, now: number): Promise<AuthStatus> {
    const fail = (reason: AuthOutcome['reason']) => this.finish({ result: 'challenge_failed', reason });
    if (now - this.startedAt! > TIME_LIMIT_MS) return fail('timeout');
    if (now - this.lastSeen > MAX_GAP_MS) return fail('face_lost');
    if ('problem' in seen) {
      return seen.problem === 'several_faces' ? fail('several_faces') : this.status();
    }
    const { face } = seen;
    if (jumped(this.lastBox!, face.box)) return fail('face_changed');
    this.lastSeen = now;
    this.lastBox = face.box;

    if (this.waitingForCentre) {
      const [across] = noseShift(this.start!, face.landmarks);
      if (Math.abs(across) > CENTRE_THRESHOLD || !facesCamera(face.landmarks)) return this.status();
      this.liveScores.push(await liveScore(this.models.antispoof, image, face));
      if (!(await this.samePerson(image, face))) return this.status();
      this.waitingForCentre = false;
      this.step++;
      if (this.step < this.directions.length) return this.status();
      return this.finish({ result: this.live() < LIVE_THRESHOLD ? 'spoof_suspected' : 'match' });
    }
    const turned = headTurn(this.start!, face.landmarks);
    if (turned === null) return this.status();
    if (turned !== this.directions[this.step]) return fail('wrong_direction');
    // A frame that doesn't look like the same person doesn't count, so the time runs out.
    if (await this.samePerson(image, face)) this.waitingForCentre = true;
    return this.status();
  }

  private async samePerson(image: RgbImage, face: Face): Promise<boolean> {
    const embedding = await embedFace(this.models.recognizer, image, face);
    const match = findMatch(embedding, this.people, this.threshold);
    if (match.person?.id !== this.personId) return false;
    this.lowestSimilarity = Math.min(this.lowestSimilarity, match.similarity);
    return true;
  }

  private live(): number {
    return this.liveScores.reduce((a, b) => a + b, 0) / this.liveScores.length;
  }

  private status(): AuthStatus {
    const steps = this.directions.length;
    const step = this.step + 1;
    if (this.waitingForCentre) return { state: 'centre', step, steps };
    return { state: 'turn', direction: this.directions[this.step], step, steps };
  }

  private finish(end: Pick<AuthOutcome, 'result' | 'reason'>): AuthStatus {
    this.outcome = {
      ...end,
      person: end.result === 'match' ? this.person : null,
      similarity: this.lowestSimilarity,
      liveScore: this.live(),
    };
    return { state: 'done', outcome: this.outcome };
  }
}

/** A real face moves smoothly from frame to frame. A swapped one often doesn't. */
function jumped(a: Face['box'], b: Face['box']): boolean {
  const width = a[2] - a[0];
  const dx = (a[0] + a[2] - b[0] - b[2]) / 2;
  const dy = (a[1] + a[3] - b[1] - b[3]) / 2;
  const growth = (b[2] - b[0]) / width;
  return Math.hypot(dx, dy) > 0.6 * width || growth > 1.6 || growth < 1 / 1.6;
}

export type EnrolStatus =
  | { state: 'searching'; hint: 'no_face' | 'several_faces' | 'too_small' | 'face_camera'; count: number }
  | { state: 'collecting'; count: number }
  | { state: 'done'; embeddings: Float32Array[] };

/** Collects several views of one person who faces the camera. */
export class EnrolSession {
  private embeddings: Float32Array[] = [];

  constructor(private readonly models: Sessions, private readonly threshold: number) {}

  async next(image: RgbImage): Promise<EnrolStatus> {
    if (this.embeddings.length < ENROLMENT_FRAMES) {
      const seen = await look(this.models, image);
      const count = this.embeddings.length;
      if ('problem' in seen) return { state: 'searching', hint: seen.problem, count };
      if (!facesCamera(seen.face.landmarks)) return { state: 'searching', hint: 'face_camera', count };
      const embedding = await embedFace(this.models.recognizer, image, seen.face);
      // Somebody else stepped in: start again rather than mix two people.
      if (this.embeddings.some(e => similarity(e, embedding) < this.threshold)) this.embeddings = [];
      this.embeddings.push(embedding);
    }
    if (this.embeddings.length < ENROLMENT_FRAMES) {
      return { state: 'collecting', count: this.embeddings.length };
    }
    return { state: 'done', embeddings: this.embeddings };
  }
}

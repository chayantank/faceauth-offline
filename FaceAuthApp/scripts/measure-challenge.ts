/**
 * How the head-turn check behaves with LFW faces in a simulated camera:
 * as flat photos that are moved, tilted and zoomed, as photos folded along the
 * nose, and wrapped on a rough 3D head that turns. The real face detector finds
 * the landmarks. The live check is not part of this.
 *
 *   npm run measure:challenge -- <folder with pairs.txt and lfw/> [faces]
 */

import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { facesCamera, headTurn } from '../src/core/challenge';
import type { RgbImage } from '../src/core/image';
import { MATCH_THRESHOLD, similarity } from '../src/core/matching';
import { detectFaces, embedFace } from '../src/core/models';
import type { Face } from '../src/core/models';
import { loadModels, readJpeg } from './node-models';
import { FLAT, FOLDED, FRONTAL, HEAD, render } from './scene';
import type { Pose, Shape } from './scene';

/** Same numbers on every run. */
let seed = 1;
function random(from: number, to: number): number {
  seed = (seed * 48271) % 2147483647;
  return from + ((to - from) * seed) / 2147483647;
}

const share = (hits: number, total: number) =>
  `${hits} of ${total} (${((100 * hits) / total).toFixed(1)}%)`;

const TILTS: [number, number][] = [[0, 20], [20, 35], [35, 60]];
const ANGLES = [25, 30, 35, 40];

async function main() {
  const [folder, count = '60'] = process.argv.slice(2);
  const { detector, recognizer } = await loadModels();
  const look = async (image: RgbImage): Promise<Face | null> => {
    const faces = await detectFaces(detector, image);
    return faces.length === 1 ? faces[0] : null;
  };

  const flat = TILTS.map(() => ({ frames: 0, passed: 0 }));
  /** Turning things: how often each angle was seen, and how often at least one was. */
  const turning = [
    { name: 'Head', shape: HEAD, seen: ANGLES.map(() => 0), atSomeAngle: 0, bothWays: 0, wrongWay: 0 },
    { name: 'Folded photo', shape: FOLDED, seen: ANGLES.map(() => 0), atSomeAngle: 0, bothWays: 0, wrongWay: 0 },
  ];
  let flatBothWays = 0;
  let used = 0;
  const people = readdirSync(join(folder, 'lfw')).sort();
  // Spread over the alphabet, one picture per person.
  for (let p = 0; p < people.length && used < Number(count); p += 7) {
    const photo = readJpeg(join(folder, 'lfw', people[p], `${people[p]}_0001.jpg`));
    const own = await look(photo);
    if (!own || !facesCamera(own.landmarks)) continue;
    const [left, right, nose] = own.landmarks;
    const eyes = Math.hypot(right[0] - left[0], right[1] - left[1]);
    const draw = (shape: Shape, pose: Partial<Pose>) =>
      render(photo, nose, eyes, shape, { ...FRONTAL, ...pose });
    const flatStart = await look(draw(FLAT, {}));
    const starts = [await look(draw(HEAD, {})), await look(draw(FOLDED, {}))];
    if (!flatStart || !starts[0] || !starts[1]) continue;
    used++;
    const enrolled = await embedFace(recognizer, photo, own);

    /** What the app decides about one picture: the turn it sees, if it is still the same person. */
    const turnSeen = async (start: Face, image: RgbImage) => {
      const now = await look(image);
      const turn = now && headTurn(start.landmarks, now.landmarks);
      if (!turn) return null;
      const same = similarity(enrolled, await embedFace(recognizer, image, now)) >= MATCH_THRESHOLD;
      return same ? turn : null;
    };

    const flatTurns = new Set<string>();
    for (const [i, [from, to]] of TILTS.entries()) {
      for (let k = 0; k < 6; k++) {
        const angle = random(from, to) * (random(-1, 1) < 0 ? -1 : 1);
        const other = random(-from, from);
        const turn = await turnSeen(flatStart, draw(FLAT, {
          ...(k % 2 === 0 ? { yaw: angle, pitch: other } : { yaw: other, pitch: angle }),
          roll: random(-25, 25),
          distance: random(3.5, 7),
          x: random(-0.6, 0.6),
          y: random(-0.6, 0.6),
        }));
        flat[i].frames++;
        if (turn) {
          flat[i].passed++;
          flatTurns.add(turn);
        }
      }
    }
    if (flatTurns.size === 2) flatBothWays++;
    // Positive yaw takes the nose to the left of the picture: the person's right.
    for (const [t, thing] of turning.entries()) {
      let ways = 0;
      for (const [direction, sign] of [['right', 1], ['left', -1]] as const) {
        let seen = false;
        for (const [i, angle] of ANGLES.entries()) {
          const turn = await turnSeen(starts[t]!, draw(thing.shape, { yaw: sign * angle }));
          if (turn === direction) {
            thing.seen[i]++;
            seen = true;
          } else if (turn) thing.wrongWay++;
        }
        if (seen) ways++;
      }
      thing.atSomeAngle += ways;
      if (ways === 2) thing.bothWays++;
    }
  }

  console.log(`${used} faces, one LFW picture each. The camera and the head are simulated.\n`);
  console.log('Flat photo, moved and zoomed at random: single pictures that count as a turn');
  TILTS.forEach(([from, to], i) =>
    console.log(`  tilted ${from} to ${to} degrees: ${share(flat[i].passed, flat[i].frames)}`),
  );
  console.log(`  faces with a left and a right turn among their 18 pictures: ${share(flatBothWays, used)}`);
  for (const { name, seen, atSomeAngle, bothWays, wrongWay } of turning) {
    console.log(`\n${name}, turned: the right direction is seen`);
    ANGLES.forEach((angle, i) => console.log(`  at ${angle} degrees: ${share(seen[i], used * 2)}`));
    console.log(`  at one or more of these angles: ${share(atSomeAngle, used * 2)}`);
    console.log(`  both to the left and to the right: ${share(bothWays, used)} faces`);
    console.log(`  wrong direction: ${wrongWay}`);
  }
}

main();

/** Enrolment records, and finding the closest one. */

import { EMBEDDING_MODEL, normalize } from './models';

/**
 * Cosine similarity needed for a match. Chosen on half of LFW's people so that
 * about 1 in 10,000 comparisons of different people passes; see README, Accuracy.
 */
export const MATCH_THRESHOLD = 0.43;

export const ENROLMENT_FRAMES = 5;

export interface Enrolment {
  id: string;
  name: string;
  /** 32-bit floats, little-endian, as Base64. */
  embeddingBase64: string;
  /** Missing on records made before December 2026, which used another model. */
  model?: string;
  enrolledAt: number;
  frameCount: number;
}

/** Records from another model are kept, but the person has to enrol again. */
export function canMatch(e: Enrolment): boolean {
  return e.model === EMBEDDING_MODEL;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = bytes[i] * 65536 + (bytes[i + 1] ?? 0) * 256 + (bytes[i + 2] ?? 0);
    out += ALPHABET[Math.floor(n / 262144)] + ALPHABET[Math.floor(n / 4096) % 64];
    out += i + 1 < bytes.length ? ALPHABET[Math.floor(n / 64) % 64] : '=';
    out += i + 2 < bytes.length ? ALPHABET[n % 64] : '=';
  }
  return out;
}

export function embeddingToBase64(v: Float32Array): string {
  return bytesToBase64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
}

export function base64ToEmbedding(text: string): Float32Array {
  const clean = text.replace(/[=]+$/, '');
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let held = 0;
  let o = 0;
  for (const c of clean) {
    const value = ALPHABET.indexOf(c);
    if (value < 0) throw new Error('Stored embedding is damaged');
    bits = (bits % 256) * 64 + value;
    held += 6;
    if (held >= 8) {
      held -= 8;
      bytes[o++] = Math.floor(bits / 2 ** held) % 256;
    }
  }
  return new Float32Array(bytes.buffer);
}

/** Both vectors must have length 1. */
export function similarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) throw new Error(`Embedding sizes differ: ${a.length} and ${b.length}`);
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

export interface Match {
  person: Enrolment | null;
  similarity: number;
}

/** The closest person; `person` is null when nobody is close enough. */
export function findMatch(
  embedding: Float32Array,
  people: readonly Enrolment[],
  threshold: number,
): Match {
  let best: Match = { person: null, similarity: -1 };
  for (const person of people) {
    if (!canMatch(person)) continue;
    const s = similarity(embedding, base64ToEmbedding(person.embeddingBase64));
    if (s > best.similarity) best = { person, similarity: s };
  }
  return best.similarity >= threshold ? best : { ...best, person: null };
}

export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

/** Average several embeddings of one person into a record. */
export function makeEnrolment(name: string, embeddings: Float32Array[], now: number): Enrolment {
  if (!name.trim()) throw new Error('A name is needed');
  if (embeddings.length === 0) throw new Error('At least one embedding is needed');
  const sum = new Float32Array(embeddings[0].length);
  for (const e of embeddings) for (let i = 0; i < sum.length; i++) sum[i] += e[i];
  return {
    id: randomId(),
    name: name.trim(),
    embeddingBase64: embeddingToBase64(normalize(sum)),
    model: EMBEDDING_MODEL,
    enrolledAt: now,
    frameCount: embeddings.length,
  };
}

/** What the app keeps, over any key-value storage. The app uses encrypted MMKV. */

import { bytesToBase64, makeEnrolment, MATCH_THRESHOLD, randomId } from './matching';
import type { Enrolment } from './matching';
import type { AuthOutcome } from './session';
import { checkAddress } from './sync';
import type { AuthLog } from './sync';

export interface KeyValue {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): unknown;
  getAllKeys(): string[];
  clearAll(): void;
}

const ENROLMENTS = 'enrollments';
const SETTINGS = 'settings';
const LAST_UPLOAD = 'last_upload';
/** One key per log, so a new log never rewrites, or loses, the older ones. */
const LOG_PREFIX = 'log:';

interface Settings {
  threshold: number;
  syncAddress: string | null;
}

export class Store {
  constructor(private readonly kv: KeyValue) {}

  people(): Enrolment[] {
    return JSON.parse(this.kv.getString(ENROLMENTS) ?? '[]');
  }

  enrol(name: string, embeddings: Float32Array[]): Enrolment {
    const record = makeEnrolment(name, embeddings, Date.now());
    this.kv.set(ENROLMENTS, JSON.stringify([...this.people(), record]));
    return record;
  }

  deletePerson(id: string): void {
    this.kv.set(ENROLMENTS, JSON.stringify(this.people().filter(p => p.id !== id)));
  }

  /** Logs waiting to be uploaded, oldest first. Without an address they stay here. */
  logs(): AuthLog[] {
    return this.kv
      .getAllKeys()
      .filter(k => k.startsWith(LOG_PREFIX))
      .map(k => JSON.parse(this.kv.getString(k)!) as AuthLog)
      .sort((a, b) => a.time - b.time);
  }

  addLog(outcome: AuthOutcome): void {
    const log: AuthLog = {
      id: randomId(),
      personId: outcome.person?.id ?? null,
      time: Date.now(),
      result: outcome.result,
      similarity: outcome.similarity,
      liveScore: outcome.liveScore,
    };
    this.kv.set(LOG_PREFIX + log.id, JSON.stringify(log));
  }

  deleteLogs(ids: readonly string[]): void {
    for (const id of ids) this.kv.remove(LOG_PREFIX + id);
  }

  settings(): Settings {
    return {
      threshold: MATCH_THRESHOLD,
      syncAddress: null,
      ...JSON.parse(this.kv.getString(SETTINGS) ?? '{}'),
    };
  }

  setThreshold(threshold: number): void {
    if (!(threshold > 0 && threshold < 1)) throw new Error('The threshold must be between 0 and 1');
    this.kv.set(SETTINGS, JSON.stringify({ ...this.settings(), threshold }));
  }

  /** An empty address turns uploading off. */
  setSyncAddress(address: string): void {
    const syncAddress = address.trim() ? checkAddress(address) : null;
    this.kv.set(SETTINGS, JSON.stringify({ ...this.settings(), syncAddress }));
  }

  lastUpload(): number | null {
    const time = this.kv.getString(LAST_UPLOAD);
    return time ? Number(time) : null;
  }

  setLastUpload(time: number): void {
    this.kv.set(LAST_UPLOAD, String(time));
  }

  clearAll(): void {
    this.kv.clearAll();
  }
}

// ── Opening the storage ───────────────────────────────────────────────────

export interface Platform {
  /** Resolves to null only when no key is saved. Rejects when reading fails. */
  readKey(name: 'current' | 'old'): Promise<string | null>;
  saveKey(key: string): Promise<void>;
  exists(name: 'current' | 'old'): boolean;
  open(name: 'current' | 'old', key: string): KeyValue;
  deleteOld(): void;
}

/** 24 random bytes as 32 characters: 192 random bits in the 32 bytes that AES-256 takes. */
export function newKey(): string {
  return bytesToBase64(crypto.getRandomValues(new Uint8Array(24)));
}

/**
 * Open the encrypted storage, making the key on first use. If a key can't be
 * read, or is gone while data is there, this throws. It never starts afresh by
 * itself, because that would throw away the enrolments.
 */
export async function openStore(platform: Platform): Promise<Store> {
  let key = await platform.readKey('current');
  if (key === null) {
    if (platform.exists('current')) {
      throw new Error('The key for the saved data is missing, so the data cannot be read.');
    }
    key = newKey();
    await platform.saveKey(key);
    if ((await platform.readKey('current')) !== key) {
      throw new Error('The phone did not save the storage key.');
    }
  }
  const kv = platform.open('current', key);
  if (platform.exists('old')) {
    const oldKey = await platform.readKey('old');
    if (oldKey === null) {
      throw new Error('The key for data from an older version is missing, so the data cannot be read.');
    }
    // Empty can also mean unreadable, so an empty old storage is left alone.
    const old = platform.open('old', oldKey);
    if (old.getAllKeys().length > 0) {
      copyOldData(old, kv);
      platform.deleteOld();
    }
  }
  return new Store(kv);
}

/**
 * Bring data over from the version that made its key with Math.random. Throws
 * before the old copy is deleted if anything is missing from the new one.
 */
function copyOldData(old: KeyValue, kv: KeyValue): void {
  const store = new Store(kv);
  const people: Enrolment[] = JSON.parse(old.getString(ENROLMENTS) ?? '[]');
  const known = new Set(store.people().map(p => p.id));
  const added = people.filter(p => !known.has(p.id));
  kv.set(ENROLMENTS, JSON.stringify([...store.people(), ...added]));

  // Old uploads were simulated, so logs marked as sent were never sent either.
  const logs: Record<string, any>[] = JSON.parse(old.getString('auth_logs') ?? '[]');
  for (const l of logs) {
    const log: AuthLog = {
      id: l.id,
      personId: l.userId,
      time: l.timestamp,
      result: l.result === 'spoof_detected' ? 'spoof_suspected' : l.result,
      similarity: l.similarityScore,
      liveScore: null,
    };
    kv.set(LOG_PREFIX + log.id, JSON.stringify(log));
  }

  const saved = new Set(store.people().map(p => p.id));
  const savedLogs = new Set(store.logs().map(l => l.id));
  if (!people.every(p => saved.has(p.id)) || !logs.every(l => savedLogs.has(l.id))) {
    throw new Error('Data from an older version could not be copied completely.');
  }
}

import { canMatch } from '../src/core/matching';
import { newKey, openStore, Store } from '../src/core/store';
import type { KeyValue, Platform } from '../src/core/store';

class Memory implements KeyValue {
  data = new Map<string, string>();
  getString = (k: string) => this.data.get(k);
  set = (k: string, v: string) => {
    this.data.set(k, v);
  };
  remove = (k: string) => this.data.delete(k);
  getAllKeys = () => [...this.data.keys()];
  clearAll = () => this.data.clear();
}

/** A phone: opening with the wrong key shows an empty storage, as MMKV does. */
class FakePhone implements Platform {
  keys: Record<string, string | null> = { current: null, old: null };
  stores: Record<string, { key: string; kv: Memory } | undefined> = {};
  readFails = false;
  readKey = async (name: 'current' | 'old') => {
    if (this.readFails) throw new Error('Keychain is locked');
    return this.keys[name];
  };
  saveKey = async (key: string) => {
    this.keys.current = key;
  };
  exists = (name: 'current' | 'old') => this.stores[name] !== undefined;
  open = (name: 'current' | 'old', key: string) => {
    this.stores[name] ??= { key, kv: new Memory() };
    return this.stores[name]!.key === key ? this.stores[name]!.kv : new Memory();
  };
  deleteOld = () => {
    delete this.stores.old;
  };
}

const outcome = { result: 'match' as const, person: null, similarity: 0.7, liveScore: 0.9 };
const vector = () => new Float32Array(128).fill(0.1);

test('keys are 32 characters, all different', () => {
  const keys = Array.from({ length: 200 }, newKey);
  expect(new Set(keys).size).toBe(200);
  for (const key of keys) expect(key).toMatch(/^[A-Za-z0-9+/]{32}$/);
});

test('data is there again after a restart', async () => {
  const phone = new FakePhone();
  const first = await openStore(phone);
  const { id } = first.enrol(' Asha ', [vector()]);
  first.addLog(outcome);
  first.setThreshold(0.5);
  const again = await openStore(phone);
  expect(again.people()).toMatchObject([{ id, name: 'Asha', frameCount: 1 }]);
  expect(again.logs()).toHaveLength(1);
  expect(again.settings().threshold).toBe(0.5);
  again.deletePerson(id);
  expect(again.people()).toEqual([]);
});

test('a key that is missing or cannot be read never replaces the data', async () => {
  const phone = new FakePhone();
  (await openStore(phone)).enrol('Asha', [vector()]);
  const key = phone.keys.current;

  phone.readFails = true;
  await expect(openStore(phone)).rejects.toThrow('locked');
  phone.readFails = false;
  phone.keys.current = null;
  await expect(openStore(phone)).rejects.toThrow('missing');
  expect(phone.keys.current).toBeNull();

  phone.keys.current = key;
  expect((await openStore(phone)).people()).toHaveLength(1);
});

test('without a saved key no storage is made', async () => {
  const phone = new FakePhone();
  phone.saveKey = async () => undefined;
  await expect(openStore(phone)).rejects.toThrow('did not save');
  phone.saveKey = async () => {
    throw new Error('Keychain is full');
  };
  await expect(openStore(phone)).rejects.toThrow('full');
  expect(phone.exists('current')).toBe(false);
});

describe('data from an earlier version of the app', () => {
  const oldPhone = () => {
    const phone = new FakePhone();
    const kv = new Memory();
    kv.set('enrollments', JSON.stringify([
      { id: 'p1', name: 'Asha', embeddingBase64: 'AAAA', enrolledAt: 1, frameCount: 5 },
    ]));
    kv.set('auth_logs', JSON.stringify([
      { id: 'l1', userId: 'p1', timestamp: 5, result: 'spoof_detected', similarityScore: 0.2, syncStatus: 'sent' },
    ]));
    phone.keys.old = 'old-key';
    phone.stores.old = { key: 'old-key', kv };
    return phone;
  };

  test('moves over once, and people have to enrol again', async () => {
    const phone = oldPhone();
    const store = await openStore(phone);
    expect(store.people().map(p => [p.name, canMatch(p)])).toEqual([['Asha', false]]);
    // Only a server's answer removes a log, so a "sent" one waits again.
    expect(store.logs()).toMatchObject([{ id: 'l1', personId: 'p1', result: 'spoof_suspected' }]);
    expect(phone.exists('old')).toBe(false);
    expect((await openStore(phone)).people()).toHaveLength(1);
  });

  test('is complete and not doubled after a crash before the old copy was deleted', async () => {
    const phone = oldPhone();
    const { deleteOld } = phone;
    phone.deleteOld = () => {
      throw new Error('crash');
    };
    await expect(openStore(phone)).rejects.toThrow('crash');
    phone.deleteOld = deleteOld;
    const store = await openStore(phone);
    expect(store.people()).toHaveLength(1);
    expect(store.logs()).toHaveLength(1);
    expect(phone.exists('old')).toBe(false);
  });

  test('stays when it cannot be read', async () => {
    const wrongKey = oldPhone();
    wrongKey.keys.old = 'other';
    await openStore(wrongKey);
    expect(wrongKey.exists('old')).toBe(true);

    const noKey = oldPhone();
    noKey.keys.old = null;
    await expect(openStore(noKey)).rejects.toThrow('missing');
    expect(noKey.exists('old')).toBe(true);
  });

  test('stays when the copy is not complete', async () => {
    const phone = oldPhone();
    const full = new Memory();
    full.set = () => undefined;
    phone.keys.current = 'k';
    phone.stores.current = { key: 'k', kv: full };
    await expect(openStore(phone)).rejects.toThrow('completely');
    expect(phone.exists('old')).toBe(true);
  });
});

test('settings refuse bad values', () => {
  const store = new Store(new Memory());
  expect(() => store.setThreshold(0)).toThrow();
  expect(() => store.setSyncAddress('http://example.com')).toThrow('https');
  store.setSyncAddress('https://example.com/logs');
  expect(store.settings().syncAddress).toBe('https://example.com/logs');
  store.setSyncAddress('  ');
  expect(store.settings().syncAddress).toBeNull();
});

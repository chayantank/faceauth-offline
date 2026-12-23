/**
 * Encrypted storage: MMKV with AES-256, and its key in the iOS Keychain or
 * behind the Android Keystore. The rules are in core/store.ts.
 */

import * as Keychain from 'react-native-keychain';
import { createMMKV, deleteMMKV, existsMMKV } from 'react-native-mmkv';

import { openStore } from '../core/store';
import type { Platform, Store } from '../core/store';

const CURRENT = { id: 'faceauth-v2', service: 'com.faceauth.app.db.v2' };
/** Storage of earlier versions. Its data moves to the current one when the app opens. */
const OLD = { id: 'faceauth-secure-db', service: 'com.faceauth.app.db' };

const platform: Platform = {
  async readKey(name) {
    const saved = await Keychain.getGenericPassword({
      service: name === 'old' ? OLD.service : CURRENT.service,
    });
    return saved ? saved.password : null;
  },
  async saveKey(key) {
    await Keychain.setGenericPassword('storage-key', key, {
      service: CURRENT.service,
      accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  },
  exists: name => existsMMKV(name === 'old' ? OLD.id : CURRENT.id),
  open: (name, encryptionKey) =>
    name === 'old'
      ? createMMKV({ id: OLD.id, encryptionKey })
      : createMMKV({ id: CURRENT.id, encryptionKey, encryptionType: 'AES-256' }),
  deleteOld() {
    deleteMMKV(OLD.id);
  },
};

let store: Store | null = null;

export async function initializeStore(): Promise<void> {
  if (!store) store = await openStore(platform);
}

/** Only for screens, which App shows after `initializeStore` is done. */
export function getStore(): Store {
  if (!store) throw new Error('The storage is not open yet');
  return store;
}

/** The last way out when the storage can't be opened. Only after the user agrees. */
export async function eraseEverything(): Promise<void> {
  deleteMMKV(CURRENT.id);
  deleteMMKV(OLD.id);
  await Keychain.resetGenericPassword({ service: CURRENT.service });
  await Keychain.resetGenericPassword({ service: OLD.service });
  store = null;
}

/** Decides when to upload logs. The upload itself is in core/sync.ts. */

import NetInfo from '@react-native-community/netinfo';

import { uploadLogs } from '../core/sync';
import type { SyncResult } from '../core/sync';
import { getStore } from '../storage/SecureDB';

const EVERY_MS = 5 * 60 * 1000;

let running: Promise<SyncResult> | null = null;

/** Upload waiting logs now. Resolves to null when no address is set. */
export function sync(): Promise<SyncResult> | null {
  const store = getStore();
  const { syncAddress } = store.settings();
  if (!syncAddress) return null;
  if (!running) {
    running = uploadLogs(store, syncAddress, fetch)
      .then(result => {
        if (result.uploaded > 0) store.setLastUpload(Date.now());
        return result;
      })
      .finally(() => {
        running = null;
      });
  }
  return running;
}

/** Upload when the network comes back, and every five minutes while it is there. */
export function startAutoSync(): () => void {
  let online = false;
  const attempt = () => {
    if (online) sync()?.catch(e => console.warn('Upload failed:', e));
  };
  const stopListening = NetInfo.addEventListener(state => {
    const wasOnline = online;
    online = state.isConnected === true;
    if (!wasOnline) attempt();
  });
  const timer = setInterval(attempt, EVERY_MS);
  return () => {
    stopListening();
    clearInterval(timer);
  };
}

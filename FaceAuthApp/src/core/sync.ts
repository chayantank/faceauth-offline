/** Uploading sign-in logs to an address the user sets. The format is in docs/SYNC.md. */

export interface AuthLog {
  id: string;
  personId: string | null;
  time: number;
  result: 'match' | 'no_match' | 'spoof_suspected' | 'challenge_failed' | 'error';
  similarity: number;
  /** null on logs from versions that did not measure it. */
  liveScore: number | null;
}

export interface LogQueue {
  logs(): AuthLog[];
  deleteLogs(ids: readonly string[]): void;
}

export interface SyncResult {
  uploaded: number;
  /** Still on the phone. */
  waiting: number;
  error: string | null;
}

const BATCH = 50;
const TRIES = 4;
const FIRST_WAIT_MS = 1_000;
const TIMEOUT_MS = 15_000;

/** Returns the address in standard form, or throws if it isn't plain HTTPS. */
export function checkAddress(address: string): string {
  const text = address.trim();
  if (!/^https:\/\/[^\s/?#@\\]+([/?][^\s#\\]*)?$/i.test(text)) {
    throw new Error('The address must start with https:// and have no user name in it.');
  }
  return text;
}

class NoRetry extends Error {}

async function post(address: string, logs: AuthLog[], send: typeof fetch): Promise<string[]> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const response = await send(address, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: 1, logs }),
      signal: stop.signal,
    });
    if (!response.ok) {
      const message = `The server answered ${response.status}`;
      const temporary = response.status >= 500 || response.status === 429 || response.status === 408;
      throw temporary ? new Error(message) : new NoRetry(message);
    }
    const body = await response.json().catch(() => null);
    if (!Array.isArray(body?.accepted)) {
      throw new NoRetry('The server did not say which logs it saved');
    }
    const accepted = new Set(body.accepted);
    return logs.map(l => l.id).filter(id => accepted.has(id));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Upload everything in the queue. A log is deleted only after the server lists
 * its id as accepted. If that answer gets lost, the log is sent again with the
 * same id, so the server can recognise it.
 */
export async function uploadLogs(
  queue: LogQueue,
  address: string,
  send: typeof fetch,
  wait: (ms: number) => Promise<void> = ms => new Promise(done => setTimeout(done, ms)),
): Promise<SyncResult> {
  const url = checkAddress(address);
  let uploaded = 0;
  let error: string | null = null;
  while (error === null) {
    const batch = queue.logs().slice(0, BATCH);
    if (batch.length === 0) break;
    for (let attempt = 1; ; attempt++) {
      try {
        const accepted = await post(url, batch, send);
        queue.deleteLogs(accepted);
        uploaded += accepted.length;
        if (accepted.length < batch.length) error = 'The server did not accept every log';
        break;
      } catch (e) {
        if (e instanceof NoRetry || attempt === TRIES) {
          error = e instanceof Error ? e.message : String(e);
          break;
        }
        await wait(FIRST_WAIT_MS * 2 ** (attempt - 1));
      }
    }
  }
  return { uploaded, waiting: queue.logs().length, error };
}

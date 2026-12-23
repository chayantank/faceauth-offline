/** Uploads over real HTTP to a small server on this computer. */

import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { checkAddress, uploadLogs } from '../src/core/sync';
import type { AuthLog, LogQueue } from '../src/core/sync';

class Queue implements LogQueue {
  constructor(public list: AuthLog[]) {}
  logs = () => [...this.list];
  deleteLogs = (ids: readonly string[]) => {
    this.list = this.list.filter(l => !ids.includes(l.id));
  };
}
const queueOf = (n: number) =>
  new Queue(Array.from({ length: n }, (_, i) => ({
    id: `log${i}`, personId: null, time: i, result: 'no_match' as const, similarity: 0.1, liveScore: 0.9,
  })));

type Handler = (logs: AuthLog[], request: number, res: ServerResponse) => void;
let server: Server;
let handler: Handler;
let requests: { method?: string; type?: string; version: number }[];
/** Saves each id once, as docs/SYNC.md asks of a server. */
let saved: Map<string, AuthLog>;

const accept: Handler = (logs, _, res) => {
  logs.forEach(l => saved.set(l.id, l));
  res.end(JSON.stringify({ accepted: logs.map(l => l.id) }));
};

beforeEach(async () => {
  requests = [];
  saved = new Map();
  handler = accept;
  server = createServer((req: IncomingMessage, res) => {
    let text = '';
    req.on('data', d => (text += d));
    req.on('end', () => {
      const body = JSON.parse(text);
      requests.push({ method: req.method, type: req.headers['content-type'], version: body.version });
      handler(body.logs, requests.length, res);
    });
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
});
afterEach(() => new Promise(done => server.close(done)));

/** The app only takes https, so this test sends the same request to the local server. */
const send = ((_: string, options: RequestInit) =>
  fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/logs`, options)) as typeof fetch;
const waits: number[] = [];
const upload = (queue: Queue) => {
  waits.length = 0;
  return uploadLogs(queue, 'https://example.com/logs', send, async ms => {
    waits.push(ms);
  });
};

test('uploads in batches and deletes what the server confirmed', async () => {
  const queue = queueOf(120);
  expect(await upload(queue)).toEqual({ uploaded: 120, waiting: 0, error: null });
  expect(saved.size).toBe(120);
  expect(requests).toEqual(Array(3).fill({ method: 'POST', type: 'application/json', version: 1 }));
});

test('tries again when the server has a problem', async () => {
  handler = (logs, n, res) => {
    if (n < 3) res.writeHead(503).end();
    else accept(logs, n, res);
  };
  expect(await upload(queueOf(2))).toEqual({ uploaded: 2, waiting: 0, error: null });
  expect(waits).toEqual([1000, 2000]);
});

test('a lost answer does not make duplicates', async () => {
  handler = (logs, n, res) => {
    if (n > 1) return accept(logs, n, res);
    // Saved, but the connection breaks before the phone hears about it.
    logs.forEach(l => saved.set(l.id, l));
    res.destroy();
  };
  expect(await upload(queueOf(3))).toEqual({ uploaded: 3, waiting: 0, error: null });
  expect(requests).toHaveLength(2);
  expect(saved.size).toBe(3);
});

test('keeps every log when the server stays down, refuses, or answers something else', async () => {
  const cases: [Handler, number, string][] = [
    [(_, _n, res) => res.writeHead(500).end(), 4, '500'],
    [(_, _n, res) => res.writeHead(401).end(), 1, '401'],
    [(_, _n, res) => res.end('<html>hello</html>'), 1, 'did not say'],
  ];
  for (const [answer, tries, message] of cases) {
    handler = answer;
    requests = [];
    const queue = queueOf(2);
    const result = await upload(queue);
    expect(result).toMatchObject({ uploaded: 0, waiting: 2 });
    expect(result.error).toContain(message);
    expect(requests).toHaveLength(tries);
  }
});

test('deletes only the accepted logs, and ignores ids it did not send', async () => {
  handler = (logs, _, res) => res.end(JSON.stringify({ accepted: [logs[0].id, 'unknown', 7] }));
  const queue = queueOf(3);
  expect(await upload(queue)).toMatchObject({ uploaded: 1, waiting: 2 });
  expect(queue.list.map(l => l.id)).toEqual(['log1', 'log2']);
});

test('gives up on a server that never answers', async () => {
  jest.useFakeTimers();
  const never = ((_: string, { signal }: RequestInit) =>
    new Promise((_done, fail) => signal!.addEventListener('abort', () => fail(new Error('Aborted'))))) as typeof fetch;
  const queue = queueOf(1);
  const result = uploadLogs(queue, 'https://example.com', never, async () => undefined);
  await jest.advanceTimersByTimeAsync(4 * 15_000);
  jest.useRealTimers();
  expect(await result).toEqual({ uploaded: 0, waiting: 1, error: 'Aborted' });
});

test('counts a log once, also when the server lists it twice', async () => {
  handler = (logs, _, res) => res.end(JSON.stringify({ accepted: logs.flatMap(l => [l.id, l.id]) }));
  expect(await upload(queueOf(2))).toEqual({ uploaded: 2, waiting: 0, error: null });
  handler = (logs, _, res) => res.end(JSON.stringify({ accepted: logs.map(() => logs[0].id) }));
  expect(await upload(queueOf(1))).toEqual({ uploaded: 1, waiting: 0, error: null });
  handler = (logs, _, res) => res.end(JSON.stringify({ accepted: ['log0', 'log0', 'log0'] }));
  const queue = queueOf(3);
  expect(await upload(queue)).toMatchObject({ uploaded: 1, waiting: 2, error: expect.stringContaining('every log') });
});

test('takes only https addresses', async () => {
  expect(checkAddress(' https://example.com/a?b=c ')).toBe('https://example.com/a?b=c');
  for (const bad of ['', 'http://example.com', 'https://', 'https://me:pw@example.com', 'https://a b', 'ftp://x']) {
    expect(() => checkAddress(bad)).toThrow();
  }
  await expect(uploadLogs(queueOf(1), 'http://example.com', send)).rejects.toThrow('https');
});

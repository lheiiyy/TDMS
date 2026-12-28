import { createHash } from 'node:crypto';
import { inspect } from 'node:util';
import { jest } from '@jest/globals';
import type { AuditWriter } from '../database/audit.writer.js';
import type { IdService } from '../database/id.service.js';
import type { UnitOfWork } from '../database/unit-of-work.js';
import { FixedClock } from '../settings/clock.port.js';
import type { SettingsService } from '../settings/settings.service.js';
import type { FileOwnerRegistry } from './file-owner.registry.js';
import type { FileStore } from './file-store.port.js';
import type { FilesRepository } from './files.repository.js';
import { fileStoreFor } from './files.module.js';
import { FilesService, UPLOAD_TRANSACTION_MS } from './files.service.js';
import { ObjectFileStore } from './object.file-store.js';
import { BACKUP_TIMEOUT_MS, FILE_TIMEOUT_MS, R2ObjectClient } from './r2.object-client.js';

const KEY = 'files/FIL-000001';
const BACKUP = 'backups/BKP-20261221T010203Z-nightly.data.gz';
// Made-up values on a reserved name (RFC 2606): no real endpoint, account or key.
const SETTINGS = {
  endpoint: 'https://store.example.invalid',
  bucket: 'planted-bucket',
  accessKeyId: 'planted-access-key',
  secretAccessKey: 'planted-secret-key',
};
const NOW = new Date('2026-12-28T01:02:03.000Z');
const sha256 = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex');

interface Call {
  url: string;
  init: RequestInit;
  headers: Record<string, string>;
}
type Answer = Response | Error;

/** A client whose `fetch` records every request and gives the planned answers in order. */
function recorder(...answers: Answer[]): { client: R2ObjectClient; calls: Call[] } {
  const calls: Call[] = [];
  const clock = new FixedClock('2026-12-28');
  clock.at(NOW);
  const client = new R2ObjectClient(SETTINGS, clock, (url, init) => {
    calls.push({ url: String(url), init: init!, headers: init!.headers as Record<string, string> });
    const answer = answers.shift();
    if (!answer) return Promise.reject(new Error('unplanned request'));
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  });
  return { client, calls };
}
const status = (code: number, body: string | null = null): Response =>
  new Response(body, { status: code });
const page = (keys: string[], next?: string): Response =>
  status(
    200,
    `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>b</Name>` +
      `<IsTruncated>${next !== undefined}</IsTruncated>` +
      keys.map((k) => `<Contents><Key>${k}</Key><Size>1</Size></Contents>`).join('') +
      (next ? `<NextContinuationToken>${next}</NextContinuationToken>` : '') +
      `</ListBucketResult>`,
  );

describe('R2ObjectClient: the requests', () => {
  it('put: HEAD first, then PUT with If-None-Match, a signature and the payload hash', async () => {
    const { client, calls } = recorder(status(404), status(200));
    const body = Uint8Array.from([1, 2, 3]);
    expect(await client.putIfAbsent(KEY, body)).toBe(true);
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ['HEAD', `https://store.example.invalid/planted-bucket/${KEY}`],
      ['PUT', `https://store.example.invalid/planted-bucket/${KEY}`],
    ]);
    expect(calls[1]!.headers).toMatchObject({
      'if-none-match': '*',
      'content-type': 'application/octet-stream',
      'x-amz-content-sha256': sha256(body),
      'x-amz-date': '20261228T010203Z',
    });
    expect(calls[1]!.headers['authorization']).toMatch(
      /^AWS4-HMAC-SHA256 Credential=planted-access-key\/20261228\/auto\/s3\/aws4_request,SignedHeaders=content-type;host;if-none-match;x-amz-content-sha256;x-amz-date,Signature=[0-9a-f]{64}$/,
    );
    expect(Array.from(calls[1]!.init.body as Uint8Array)).toEqual([1, 2, 3]);
  });

  it('get, exists and delete: method, path and a signed empty body', async () => {
    const { client, calls } = recorder(status(200, 'abc'), status(200), status(204));
    expect(Buffer.from((await client.get(KEY))!).toString()).toBe('abc');
    expect(await client.exists(KEY)).toBe(true);
    await client.delete(KEY);
    expect(calls.map((c) => c.init.method)).toEqual(['GET', 'HEAD', 'DELETE']);
    for (const c of calls) {
      expect(c.url).toBe(`https://store.example.invalid/planted-bucket/${KEY}`);
      expect(c.init.body).toBeUndefined();
      expect(c.headers['x-amz-content-sha256']).toBe(sha256(''));
      expect(c.headers['authorization']).toContain('Signature=');
    }
  });

  it('never follows a redirect, so signed headers do not reach another host', async () => {
    const { client, calls } = recorder(status(307));
    await expect(client.get(KEY)).rejects.toMatchObject({ code: 'EXTERNAL' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init.redirect).toBe('error');
  });

  it('list: reads every page with the token of the page before', async () => {
    const { client, calls } = recorder(page([KEY], 'a+/=&amp;b'), page(['files/FIL-000002']));
    expect(await client.listKeys('files/')).toEqual([KEY, 'files/FIL-000002']);
    expect(calls.map((c) => c.url)).toEqual([
      'https://store.example.invalid/planted-bucket?list-type=2&prefix=files%2F',
      'https://store.example.invalid/planted-bucket?continuation-token=a%2B%2F%3D%26b&list-type=2&prefix=files%2F',
    ]);
  });
});

describe('R2ObjectClient: never overwrites', () => {
  it('sends no PUT when the object is there', async () => {
    const { client, calls } = recorder(status(200));
    expect(await client.putIfAbsent(KEY, new Uint8Array())).toBe(false);
    expect(calls).toHaveLength(1);
  });
  it('a 412 answer to the PUT (another writer was first) is "already exists"', async () => {
    const { client } = recorder(status(404), status(412));
    await expect(new ObjectFileStore(client).put(KEY, new Uint8Array())).rejects.toThrow(
      'Storage key already exists.',
    );
  });
});

describe('R2ObjectClient: missing objects', () => {
  it('a 404 is a missing object for GET, HEAD and DELETE', async () => {
    const { client } = recorder(
      status(404, '<Error><Code>NoSuchKey</Code></Error>'),
      status(404),
      status(404, '<Error><Code>NoSuchKey</Code></Error>'),
    );
    expect(await client.get(KEY)).toBeNull();
    expect(await client.exists(KEY)).toBe(false);
    await expect(client.delete(KEY)).resolves.toBeUndefined();
  });
  it('a missing bucket is a failure, not a missing object', async () => {
    const gone = (): Response => status(404, '<Error><Code>NoSuchBucket</Code></Error>');
    const { client } = recorder(gone(), gone(), status(404), gone(), gone());
    await expect(client.get(KEY)).rejects.toMatchObject({ code: 'EXTERNAL' });
    await expect(client.delete(KEY)).rejects.toMatchObject({ code: 'EXTERNAL' });
    await expect(client.putIfAbsent(KEY, new Uint8Array())).rejects.toMatchObject({
      code: 'EXTERNAL',
    });
    await expect(client.listKeys('files/')).rejects.toMatchObject({ code: 'EXTERNAL' });
  });
});

describe('R2ObjectClient: failures are the safe error', () => {
  const LEAK =
    'planted-bucket planted-access-key planted-secret-key https://store.example.invalid planted-answer-body';
  const failures: [string, () => Answer][] = [
    ['a network error', () => new TypeError(LEAK, { cause: new Error(LEAK) })],
    ['400', () => status(400, LEAK)],
    ['403', () => status(403, LEAK)],
    ['409', () => status(409, LEAK)],
    ['500', () => status(500, LEAK)],
    ['503', () => status(503, LEAK)],
    ['302', () => status(302, LEAK)],
  ];
  const calls: [string, (c: R2ObjectClient) => Promise<unknown>][] = [
    ['get', (c) => c.get(KEY)],
    ['exists', (c) => c.exists(KEY)],
    ['delete', (c) => c.delete(KEY)],
    ['put', (c) => c.putIfAbsent(KEY, new Uint8Array())],
    ['list', (c) => c.listKeys('files/')],
  ];

  it.each(failures)('%s: EXTERNAL, no cause, no detail, no retry', async (_name, answer) => {
    for (const [, call] of calls) {
      const r = recorder(answer());
      const error = await call(r.client).then(
        () => null,
        (e: unknown) => e as Error,
      );
      expect(error).toMatchObject({ code: 'EXTERNAL', message: 'File storage is not available.' });
      expect(error!.cause).toBeUndefined();
      expect(inspect(error, { depth: 10, showHidden: true })).not.toMatch(/planted|example/);
      expect(r.calls).toHaveLength(1);
    }
  });

  it('a failed PUT after a clean HEAD is the same error', async () => {
    const { client } = recorder(status(404), status(500, LEAK));
    await expect(client.putIfAbsent(KEY, new Uint8Array())).rejects.toMatchObject({
      code: 'EXTERNAL',
    });
  });

  it('a body that breaks off is the same error, not a short object', async () => {
    const broken = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(Uint8Array.from([1]));
        c.error(new Error(LEAK));
      },
    });
    const { client } = recorder(new Response(broken, { status: 200 }));
    await expect(client.get(KEY)).rejects.toMatchObject({ code: 'EXTERNAL' });
  });

  it('a logged client or store shows no setting', () => {
    const { client } = recorder();
    for (const shown of [client, new ObjectFileStore(client)]) {
      expect(inspect(shown, { depth: 10, showHidden: true })).not.toMatch(/planted|example/);
      expect(JSON.stringify(shown)).not.toMatch(/planted|example/);
    }
  });
});

describe('R2ObjectClient: a list answer it cannot trust is an error, never a short list', () => {
  it.each([
    ['not XML', () => [status(200, 'hello')]],
    ['no IsTruncated', () => [status(200, '<ListBucketResult></ListBucketResult>')]],
    [
      'cut off',
      () => [status(200, '<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>f')],
    ],
    [
      'truncated without a token',
      () => [status(200, '<ListBucketResult><IsTruncated>true</IsTruncated></ListBucketResult>')],
    ],
    ['a repeated token', () => [page([KEY], 't1'), page([], 't2'), page([], 't1')]],
  ] as [string, () => Response[]][])('%s', async (_name, answers) => {
    const { client } = recorder(...answers());
    await expect(client.listKeys('files/')).rejects.toMatchObject({ code: 'EXTERNAL' });
  });

  it('the store keeps only the known key forms of the prefix, sorted', async () => {
    const { client } = recorder(
      page(['files/FIL-000002', 'files/notes.txt', BACKUP, 'files/', KEY, 'files/&lt;x&gt;']),
    );
    expect(await new ObjectFileStore(client).list()).toEqual([KEY, 'files/FIL-000002']);
  });
});

describe('R2ObjectClient: time limits', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  /** A `fetch` that never answers and fails only when the request is stopped. */
  function silent(): { client: R2ObjectClient; signals: AbortSignal[] } {
    const signals: AbortSignal[] = [];
    const client = new R2ObjectClient(SETTINGS, new FixedClock('2026-12-28'), (_url, init) => {
      const signal = init!.signal!;
      signals.push(signal);
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('stopped')));
      });
    });
    return { client, signals };
  }

  it.each([
    ['files/', 10_000, (c: R2ObjectClient) => c.get(KEY)],
    ['files/ list', 10_000, (c: R2ObjectClient) => c.listKeys('files/')],
    ['backups/', 300_000, (c: R2ObjectClient) => c.get(BACKUP)],
    ['backups/ list', 300_000, (c: R2ObjectClient) => c.listKeys('backups/')],
  ] as [string, number, (c: R2ObjectClient) => Promise<unknown>][])(
    'a call on %s stops after %i ms',
    async (_name, limit, call) => {
      jest.useFakeTimers();
      const { client, signals } = silent();
      const result = call(client).then(
        () => 'answered',
        (e: { code?: string }) => e.code,
      );
      await jest.advanceTimersByTimeAsync(limit - 1);
      expect(signals[0]!.aborted).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      expect(signals[0]!.aborted).toBe(true);
      expect(await result).toBe('EXTERNAL');
    },
  );

  it('leaves no timer behind after an answer', async () => {
    jest.useFakeTimers();
    const { client } = recorder(status(404));
    await client.exists(KEY);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('the upload transaction outlives the two store calls of one upload', async () => {
    expect(FILE_TIMEOUT_MS).toBe(10_000);
    expect(BACKUP_TIMEOUT_MS).toBe(300_000);
    expect(UPLOAD_TRANSACTION_MS).toBeGreaterThan(2 * FILE_TIMEOUT_MS);

    const limits: (number | undefined)[] = [];
    const uow = {
      run: (_fn: unknown, options?: { timeoutMs?: number }) => {
        limits.push(options?.timeoutMs);
        return Promise.resolve('FIL-000001');
      },
    };
    const service = new FilesService(
      uow as unknown as UnitOfWork,
      {} as FilesRepository,
      {} as FileStore,
      { get: () => ({}) } as unknown as FileOwnerRegistry,
      { getEffective: () => Promise.resolve({ value: '5' }) } as unknown as SettingsService,
      {} as AuditWriter,
      {} as IdService,
    );
    const pdf = Buffer.from('%PDF-1.7\n');
    await service.upload(
      {
        owner_ref: { type: 'synthetic', id: 'X-1' },
        kind: 'attachment',
        name: 'a.pdf',
        mime: 'application/pdf',
        size: pdf.length,
        content_base64: pdf.toString('base64'),
      },
      { userId: 'USR-0001' } as never,
    );
    // The first transaction (the id) keeps the default limit; only the one that calls the store is longer.
    expect(limits).toEqual([undefined, UPLOAD_TRANSACTION_MS]);
  });
});

describe('fileStoreFor', () => {
  it('builds the object store for r2', () => {
    const store = fileStoreFor({ provider: 'r2', root: null, r2: SETTINGS });
    expect(store).toBeInstanceOf(ObjectFileStore);
    expect(store.provider).toBe('object');
  });
});

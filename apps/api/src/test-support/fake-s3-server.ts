import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { signV4 } from '../files/sigv4.js';

/** One key a page, so a list of two keys already needs a second page. */
const PAGE_SIZE = 1;

export interface FakeS3 {
  /** `http://127.0.0.1:<port>`. */
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Makes an empty bucket and gives its name. */
  newBucket(): string;
  /** The number of requests answered so far. */
  readonly requests: number;
  close(): Promise<void>;
}

const error = (code: string): string => `<Error><Code>${code}</Code></Error>`;

/**
 * A small S3-like server for tests (FS-40-FILESTORE): loopback only, objects in memory, the five calls the r2
 * adapter makes. It signs each request again from what arrived and refuses one that differs, so an address or
 * header changed on the way is caught. It is not R2: the behaviour of the real store is checked on staging.
 */
export async function startFakeS3(): Promise<FakeS3> {
  const accessKeyId = 'fake-access-key';
  const secretAccessKey = 'fake-secret-key';
  const buckets = new Map<string, Map<string, Buffer>>();
  let requests = 0;

  function isSigned(req: IncomingMessage, url: URL, body: Buffer): boolean {
    const names = /SignedHeaders=([^,]+),/.exec(req.headers.authorization ?? '')?.[1]?.split(';');
    const date = req.headers['x-amz-date'];
    if (!names || typeof date !== 'string') return false;
    const own = ['host', 'x-amz-date', 'x-amz-content-sha256'];
    if (!own.every((n) => names.includes(n))) return false;
    const expected = signV4({
      method: req.method!,
      host: req.headers.host!,
      path: decodeURIComponent(url.pathname),
      query: Object.fromEntries(url.searchParams),
      headers: Object.fromEntries(
        names.filter((n) => !own.includes(n)).map((n) => [n, String(req.headers[n] ?? '')]),
      ),
      payloadSha256: createHash('sha256').update(body).digest('hex'),
      region: 'auto',
      now: new Date(date.replace(/^(....)(..)(..T..)(..)(..Z)$/, '$1-$2-$3:$4:$5')),
      accessKeyId,
      secretAccessKey,
    });
    return expected['authorization'] === req.headers.authorization;
  }

  function list(bucket: Map<string, Buffer>, url: URL): string {
    const prefix = url.searchParams.get('prefix') ?? '';
    const after = Buffer.from(
      url.searchParams.get('continuation-token') ?? '',
      'base64',
    ).toString();
    const rest = [...bucket.keys()].filter((k) => k.startsWith(prefix) && k > after).sort();
    const page = rest.slice(0, PAGE_SIZE);
    const more = rest.length > page.length;
    const next = Buffer.from(page.at(-1) ?? '').toString('base64');
    return (
      `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><IsTruncated>${more}</IsTruncated>` +
      page.map((k) => `<Contents><Key>${k}</Key></Contents>`).join('') +
      (more ? `<NextContinuationToken>${next}</NextContinuationToken>` : '') +
      '</ListBucketResult>'
    );
  }

  function answer(req: IncomingMessage, body: Buffer): [number, (string | Buffer)?] {
    const url = new URL(req.url!, `http://${req.headers.host}`);
    if (!isSigned(req, url, body)) return [403, error('SignatureDoesNotMatch')];
    const [, name = '', ...rest] = url.pathname.split('/');
    const key = rest.join('/');
    const bucket = buckets.get(name);
    if (!bucket) return [404, error('NoSuchBucket')];
    if (key === '')
      return req.method === 'GET' && url.searchParams.get('list-type') === '2'
        ? [200, list(bucket, url)]
        : [400];
    const object = bucket.get(key);
    switch (req.method) {
      case 'PUT':
        if (object && req.headers['if-none-match'] === '*')
          return [412, error('PreconditionFailed')];
        bucket.set(key, body);
        return [200];
      case 'GET':
      case 'HEAD':
        return object ? [200, object] : [404, error('NoSuchKey')];
      case 'DELETE':
        bucket.delete(key);
        return [204];
      default:
        return [405];
    }
  }

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      requests += 1;
      const [status, body] = answer(req, Buffer.concat(chunks));
      res.writeHead(status).end(req.method === 'HEAD' ? undefined : body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    accessKeyId,
    secretAccessKey,
    newBucket() {
      const name = `test-bucket-${buckets.size + 1}`;
      buckets.set(name, new Map());
      return name;
    },
    get requests() {
      return requests;
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((e) => (e ? reject(e) : resolve()));
        server.closeAllConnections();
      }),
  };
}

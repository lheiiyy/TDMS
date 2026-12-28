import { createHash } from 'node:crypto';
import type { Clock } from '../settings/clock.port.js';
import { storeUnavailable } from './file-store.port.js';
import type { R2Settings } from './files.config.js';
import type { ObjectClient } from './object.file-store.js';
import { canonicalPath, canonicalQuery, signV4 } from './sigv4.js';

/** The longest time for one request on an uploaded file, and on a backup (a backup object can be large). */
export const FILE_TIMEOUT_MS = 10_000;
export const BACKUP_TIMEOUT_MS = 300_000;

/** R2 has one region name; it is not a setting. */
const REGION = 'auto';

type Method = 'GET' | 'HEAD' | 'PUT' | 'DELETE';
interface RequestParts {
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: Uint8Array;
}
/** A finished answer: the body is read inside the time limit, so no caller touches the network again. */
interface Answer {
  status: number;
  body: Uint8Array;
}

const text = (bytes: Uint8Array): string => Buffer.from(bytes).toString('utf8');
const firstMatch = (xml: string, pattern: RegExp): string | undefined => pattern.exec(xml)?.[1];
const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s: string): string =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_m, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&(lt|gt|quot|apos);/g, (_m, name: string) => XML_ENTITIES[name]!)
    .replace(/&amp;/g, '&');

/**
 * The Cloudflare R2 client (FS-40-FILESTORE): the only code that calls the object store, over the S3 API with
 * path-style addresses. Every request is signed (sigv4.ts), has a time limit, follows no redirect and is never
 * repeated. Every failure becomes `storeUnavailable()` with nothing attached: no endpoint, bucket, key or answer
 * text reaches an error or a log. The settings are private fields, so a logged client shows none of them.
 */
export class R2ObjectClient implements ObjectClient {
  readonly #settings: R2Settings;
  readonly #clock: Clock;
  readonly #fetch: typeof fetch;

  constructor(settings: R2Settings, clock: Clock, fetchFn: typeof fetch = fetch) {
    this.#settings = settings;
    this.#clock = clock;
    this.#fetch = fetchFn;
  }

  /**
   * False when the key holds an object. The HEAD check keeps the rule for ordinary calls; `If-None-Match` closes
   * the gap between two writers (412: the other one was first).
   */
  async putIfAbsent(key: string, bytes: Uint8Array): Promise<boolean> {
    if (await this.exists(key)) return false;
    const { status } = await this.#send('PUT', key, {
      headers: { 'content-type': 'application/octet-stream', 'if-none-match': '*' },
      body: bytes,
    });
    if (status === 412) return false;
    if (status !== 200) throw storeUnavailable();
    return true;
  }

  async get(key: string): Promise<Uint8Array | null> {
    const answer = await this.#send('GET', key);
    if (isMissingObject(answer)) return null;
    if (answer.status !== 200) throw storeUnavailable();
    return answer.body;
  }

  /** A HEAD answer has no body, so a missing bucket looks like a missing object here; the next PUT shows it. */
  async exists(key: string): Promise<boolean> {
    const { status } = await this.#send('HEAD', key);
    if (status === 404) return false;
    if (status !== 200) throw storeUnavailable();
    return true;
  }

  async delete(key: string): Promise<void> {
    const answer = await this.#send('DELETE', key);
    if (answer.status !== 204 && answer.status !== 200 && !isMissingObject(answer))
      throw storeUnavailable();
  }

  /** Every key of the prefix, all pages. An answer that is not complete and readable is an error, never a short list. */
  async listKeys(prefix: string): Promise<string[]> {
    const keys: string[] = [];
    const seen = new Set<string>();
    let token: string | undefined;
    for (;;) {
      const query: Record<string, string> = { 'list-type': '2', prefix };
      if (token !== undefined) query['continuation-token'] = token;
      const { status, body } = await this.#send('GET', prefix, { query });
      const xml = text(body);
      const truncated = firstMatch(xml, /<IsTruncated>(true|false)<\/IsTruncated>/);
      if (status !== 200 || truncated === undefined || !xml.includes('</ListBucketResult>'))
        throw storeUnavailable();
      for (const m of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) keys.push(unescapeXml(m[1]!));
      if (truncated === 'false') return keys;
      const next = firstMatch(xml, /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/);
      if (next === undefined || seen.has(next)) throw storeUnavailable();
      seen.add(next);
      token = unescapeXml(next);
    }
  }

  /** One signed request. With a query it goes to the bucket (a list of the prefix `key`), else to the object. */
  async #send(method: Method, key: string, parts: RequestParts = {}): Promise<Answer> {
    const { endpoint, bucket, accessKeyId, secretAccessKey } = this.#settings;
    const { query = {}, headers = {}, body } = parts;
    const path = parts.query ? `/${bucket}` : `/${bucket}/${key}`;
    const limit = key.startsWith('backups/') ? BACKUP_TIMEOUT_MS : FILE_TIMEOUT_MS;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), limit);
    try {
      const search = canonicalQuery(query);
      const response = await this.#fetch(
        `${endpoint}${canonicalPath(path)}${search === '' ? '' : `?${search}`}`,
        {
          method,
          headers: signV4({
            method,
            host: new URL(endpoint).host,
            path,
            query,
            headers,
            payloadSha256: createHash('sha256')
              .update(body ?? '')
              .digest('hex'),
            region: REGION,
            now: this.#clock.now(),
            accessKeyId,
            secretAccessKey,
          }),
          // The bytes are not shared memory; the cast only narrows the buffer type that `fetch` asks for.
          body: body as Uint8Array<ArrayBuffer> | undefined,
          redirect: 'error',
          signal: stop.signal,
        },
      );
      return { status: response.status, body: new Uint8Array(await response.arrayBuffer()) };
    } catch {
      // Never the cause: a network error carries the address, and a header error can carry a value.
      throw storeUnavailable();
    } finally {
      clearTimeout(timer);
    }
  }
}

/** A 404 for the object itself. A missing bucket is a wrong setting, not a missing object. */
function isMissingObject(answer: Answer): boolean {
  return answer.status === 404 && !text(answer.body).includes('<Code>NoSuchBucket</Code>');
}

import { createHash, createHmac } from 'node:crypto';

/**
 * AWS Signature Version 4 for the header form of one S3 request (FS-40-FILESTORE). Cloudflare R2 speaks the same
 * API and needs every request signed. Pure: no I/O and no clock read; the caller passes the instant in.
 * Checked in sigv4.spec.ts against the examples AWS publishes. Not supported, because nothing here needs it:
 * streaming (chunked) payloads, multipart, signed URLs and session tokens.
 */
export interface SigV4Request {
  method: string;
  /** The host the request goes to, with the port when it is not the default one. */
  host: string;
  /** The path before encoding; it starts with a slash. */
  path: string;
  /** Query names and values before encoding. */
  query: Readonly<Record<string, string>>;
  /** Other headers to send; all of them are signed. */
  headers: Readonly<Record<string, string>>;
  /** Hex SHA-256 of the body (of the empty text when there is none). */
  payloadSha256: string;
  region: string;
  now: Date;
  accessKeyId: string;
  secretAccessKey: string;
}

const encode = (text: string): string =>
  encodeURIComponent(text).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** The encoded path. The request must be sent with exactly this text, or the signature does not match. */
export function canonicalPath(path: string): string {
  return path.split('/').map(encode).join('/');
}

/** The encoded query text, sorted by name. The request must be sent with exactly this text. */
export function canonicalQuery(query: Readonly<Record<string, string>>): string {
  return Object.entries(query)
    .map(([name, value]) => [encode(name), encode(value)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, value]) => `${name}=${value}`)
    .join('&');
}

const sha256Hex = (text: string): string => createHash('sha256').update(text).digest('hex');
const hmac = (key: string | Buffer, text: string): Buffer =>
  createHmac('sha256', key).update(text).digest();

/**
 * The headers to send: the given ones (names in lower case) plus `x-amz-date`, `x-amz-content-sha256` and
 * `authorization`. `host` is signed but not returned, because the HTTP client sets it.
 */
export function signV4(r: SigV4Request): Record<string, string> {
  const amzDate = r.now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(r.headers)) headers[name.toLowerCase()] = value.trim();
  headers['x-amz-date'] = amzDate;
  headers['x-amz-content-sha256'] = r.payloadSha256;

  const signed: Record<string, string> = { ...headers, host: r.host };
  const names = Object.keys(signed).sort();
  const signedHeaders = names.join(';');
  const canonicalRequest = [
    r.method,
    canonicalPath(r.path),
    canonicalQuery(r.query),
    ...names.map((name) => `${name}:${signed[name]}`),
    '',
    signedHeaders,
    r.payloadSha256,
  ].join('\n');

  const day = amzDate.slice(0, 8);
  const scope = `${day}/${r.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = ['s3', 'aws4_request'].reduce<Buffer>(
    hmac,
    hmac(hmac(`AWS4${r.secretAccessKey}`, day), r.region),
  );
  const signature = hmac(signingKey, stringToSign).toString('hex');
  headers['authorization'] =
    `AWS4-HMAC-SHA256 Credential=${r.accessKeyId}/${scope},SignedHeaders=${signedHeaders},Signature=${signature}`;
  return headers;
}

import { createHash } from 'node:crypto';
import { canonicalPath, canonicalQuery, signV4, type SigV4Request } from './sigv4.js';

/**
 * The public AWS documentation examples, "Authenticating Requests: Using the Authorization Header (AWS Signature
 * Version 4)": https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html
 * The key pair below is the AWS documentation example. It is public, belongs to nobody and opens nothing. It is
 * the only key pair allowed in this repository.
 */
const AWS_DOC_EXAMPLE = {
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
};
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const EMPTY = sha256('');

const example = (over: Partial<SigV4Request>): SigV4Request => ({
  method: 'GET',
  host: 'examplebucket.s3.amazonaws.com',
  path: '/',
  query: {},
  headers: {},
  payloadSha256: EMPTY,
  region: 'us-east-1',
  now: new Date('2013-05-24T00:00:00.000Z'),
  ...AWS_DOC_EXAMPLE,
  ...over,
});
const PREFIX =
  'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,';

describe('signV4: the published AWS S3 examples', () => {
  it('GET Object (with a Range header)', () => {
    const h = signV4(example({ path: '/test.txt', headers: { Range: 'bytes=0-9' } }));
    expect(h['authorization']).toBe(
      `${PREFIX}SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41`,
    );
  });

  it('PUT Object (a key with a character that must be encoded)', () => {
    const h = signV4(
      example({
        method: 'PUT',
        path: '/test$file.text',
        headers: {
          Date: 'Fri, 24 May 2013 00:00:00 GMT',
          'x-amz-storage-class': 'REDUCED_REDUNDANCY',
        },
        payloadSha256: sha256('Welcome to Amazon S3.'),
      }),
    );
    expect(h['authorization']).toBe(
      `${PREFIX}SignedHeaders=date;host;x-amz-content-sha256;x-amz-date;x-amz-storage-class,Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd`,
    );
  });

  it('GET Bucket Lifecycle (a query name without a value)', () => {
    const h = signV4(example({ query: { lifecycle: '' } }));
    expect(h['authorization']).toBe(
      `${PREFIX}SignedHeaders=host;x-amz-content-sha256;x-amz-date,Signature=fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543`,
    );
  });

  it('GET Bucket, List Objects (two query values)', () => {
    const h = signV4(example({ query: { prefix: 'J', 'max-keys': '2' } }));
    expect(h['authorization']).toBe(
      `${PREFIX}SignedHeaders=host;x-amz-content-sha256;x-amz-date,Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7`,
    );
  });
});

describe('signV4: what it returns', () => {
  it('returns the caller headers in lower case plus date, payload hash and authorization, never the secret', () => {
    const h = signV4(example({ headers: { 'If-None-Match': '  * ' } }));
    expect(Object.keys(h).sort()).toEqual([
      'authorization',
      'if-none-match',
      'x-amz-content-sha256',
      'x-amz-date',
    ]);
    expect(h['if-none-match']).toBe('*');
    expect(h['x-amz-date']).toBe('20130524T000000Z');
    expect(h['x-amz-content-sha256']).toBe(EMPTY);
    expect(JSON.stringify(h)).not.toContain(AWS_DOC_EXAMPLE.secretAccessKey);
  });

  it('is pure: the same input gives the same signature, and another instant gives another one', () => {
    const a = signV4(example({}));
    expect(signV4(example({}))).toEqual(a);
    expect(signV4(example({ now: new Date('2013-05-24T00:00:01.000Z') }))).not.toEqual(a);
  });
});

describe('canonicalPath and canonicalQuery', () => {
  it('encodes every character outside the unreserved set and keeps the slashes of a path', () => {
    expect(canonicalPath('/b/files/FIL-000001')).toBe('/b/files/FIL-000001');
    expect(canonicalPath("/a b/!'()*$~")).toBe('/a%20b/%21%27%28%29%2A%24~');
  });
  it('sorts the names and encodes a value, slash included', () => {
    expect(
      canonicalQuery({ prefix: 'files/', 'list-type': '2', 'continuation-token': 'a+/=' }),
    ).toBe('continuation-token=a%2B%2F%3D&list-type=2&prefix=files%2F');
  });
});

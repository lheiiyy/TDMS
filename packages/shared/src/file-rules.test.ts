// FS-25 T1: pure rules of the file service.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64DecodedLength,
  checkMagic,
  checkPhotoCount,
  checkSize,
  checkUploadRequest,
  downloadName,
  magicBytesMatch,
  maxBase64Length,
  maxBytes,
  sanitizeName,
} from './file-rules.js';

const PDF = 'application/pdf';
const JPEG = 'image/jpeg';
const PNG = 'image/png';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const bytes = (...v: number[]): Uint8Array => Uint8Array.from(v);
const good = {
  kind: 'photo',
  owner_ref: { type: 'capar_finding', id: 'CFN-000001' },
  name: 'a.jpg',
  mime: JPEG,
  size: 3,
  content_base64: 'AAAA',
  client_ref: 'c1',
};
const paths = (r: { ok: boolean; fields?: { path: string; code: string }[] }): string[] =>
  r.ok ? [] : (r.fields ?? []).map((f) => `${f.path}:${f.code}`);

test('magic bytes: matching, mismatching and truncated for each allowed type', () => {
  assert.equal(magicBytesMatch(PDF, bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31)), true);
  assert.equal(magicBytesMatch(JPEG, bytes(0xff, 0xd8, 0xff, 0xe0)), true);
  assert.equal(
    magicBytesMatch(PNG, bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)),
    true,
  );
  assert.equal(magicBytesMatch(DOCX, bytes(0x50, 0x4b, 0x03, 0x04, 0)), true);
  // A PNG declared as a JPEG, a JPEG declared as a PDF.
  assert.equal(magicBytesMatch(JPEG, bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), false);
  assert.equal(magicBytesMatch(PDF, bytes(0xff, 0xd8, 0xff)), false);
  // Truncated and empty.
  assert.equal(magicBytesMatch(PNG, bytes(0x89, 0x50, 0x4e)), false);
  assert.equal(magicBytesMatch(PDF, bytes()), false);
  // A type that is not allowed has no signature.
  assert.equal(magicBytesMatch('text/html', bytes(0x3c)), false);
  assert.deepEqual(checkMagic(PDF, bytes(1, 2, 3)), [
    { path: 'content_base64', code: 'VALUE', message: 'Not an allowed value.' },
  ]);
  assert.deepEqual(checkMagic(PDF, bytes(0x25, 0x50, 0x44, 0x46, 0x2d)), []);
});

test('size limit: 10 MB passes, 10 MB plus 1 byte is refused, declared and real size must agree', () => {
  const ten = 10 * 1024 * 1024;
  assert.equal(maxBytes(10), ten);
  assert.deepEqual(checkSize(ten, ten, 10), []);
  assert.deepEqual(
    checkSize(ten + 1, ten + 1, 10).map((p) => `${p.path}:${p.code}`),
    ['size:RANGE'],
  );
  // The declared size is not trusted.
  assert.deepEqual(
    checkSize(5, 6, 10).map((p) => `${p.path}:${p.code}`),
    ['size:VALUE'],
  );
  assert.deepEqual(
    checkSize(0, 0, 10).map((p) => `${p.path}:${p.code}`),
    ['content_base64:REQUIRED'],
  );
  // The limit comes from the setting, not from the rule.
  assert.deepEqual(checkSize(2 * 1024 * 1024 + 1, 2 * 1024 * 1024 + 1, 2).length, 1);
});

test('photo count: 5 allowed, the 6th refused; other kinds are not counted', () => {
  assert.deepEqual(checkPhotoCount('photo', 4, 5), []);
  assert.deepEqual(
    checkPhotoCount('photo', 5, 5).map((p) => `${p.path}:${p.code}`),
    ['kind:RANGE'],
  );
  assert.deepEqual(checkPhotoCount('document', 99, 5), []);
  assert.deepEqual(checkPhotoCount('photo', 2, 2).length, 1);
});

test('sanitizeName removes paths, controls and leading dots, and is never empty', () => {
  assert.equal(sanitizeName('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeName('C:\\Users\\x\\scan.pdf'), 'scan.pdf');
  assert.equal(sanitizeName('..hidden.png'), 'hidden.png');
  assert.equal(sanitizeName('a\u0000b\nc.pdf'), 'abc.pdf');
  assert.equal(sanitizeName('a<b>:c.pdf'), 'a_b__c.pdf');
  assert.equal(sanitizeName('...'), 'file');
  assert.equal(sanitizeName('/'), 'file');
  const long = sanitizeName('x'.repeat(300) + '.pdf');
  assert.equal(long.length, 120);
  assert.ok(long.endsWith('.pdf'));
});

test('downloadName uses the stable id and the extension of the verified type', () => {
  assert.equal(downloadName('FIL-000001', PDF), 'FIL-000001.pdf');
  assert.equal(downloadName('FIL-000002', JPEG), 'FIL-000002.jpg');
  assert.equal(downloadName('FIL-000003', DOCX), 'FIL-000003.docx');
});

test('base64 length helpers', () => {
  assert.equal(base64DecodedLength('AAAA'), 3);
  assert.equal(base64DecodedLength('AAA='), 2);
  assert.equal(base64DecodedLength('AA=='), 1);
  assert.equal(base64DecodedLength('AAA'), -1);
  assert.equal(base64DecodedLength('AA A'), -1);
  assert.equal(base64DecodedLength('A=AA'), -1);
  assert.equal(maxBase64Length(10), Math.ceil((10 * 1024 * 1024) / 3) * 4);
});

test('checkUploadRequest accepts a good body and sanitises the name', () => {
  const r = checkUploadRequest({ ...good, name: '../x/a.jpg' });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.value.name, 'a.jpg');
    assert.equal(r.value.ownerType, 'capar_finding');
    assert.equal(r.value.clientRef, 'c1');
  }
  assert.equal(checkUploadRequest({ ...good, client_ref: undefined }).ok, true);
});

test('checkUploadRequest names every problem and never echoes a value', () => {
  assert.deepEqual(paths(checkUploadRequest(null)), [
    'kind:REQUIRED',
    'owner_ref:REQUIRED',
    'name:REQUIRED',
    'mime:REQUIRED',
    'size:REQUIRED',
    'content_base64:REQUIRED',
  ]);
  assert.deepEqual(paths(checkUploadRequest({ ...good, mime: 'text/html' })), ['mime:VALUE']);
  assert.deepEqual(paths(checkUploadRequest({ ...good, extra: 1 })), ['extra:UNKNOWN_FIELD']);
  assert.deepEqual(paths(checkUploadRequest({ ...good, kind: 'Photo!' })), ['kind:FORMAT']);
  assert.deepEqual(paths(checkUploadRequest({ ...good, size: 1.5 })), ['size:TYPE']);
  assert.deepEqual(paths(checkUploadRequest({ ...good, size: 0 })), ['size:RANGE']);
  assert.deepEqual(paths(checkUploadRequest({ ...good, owner_ref: { type: 'X', id: '' } })), [
    'owner_ref.type:FORMAT',
    'owner_ref.id:FORMAT',
  ]);
  // A photo must be an image.
  assert.deepEqual(paths(checkUploadRequest({ ...good, mime: PDF })), ['mime:VALUE']);
  assert.equal(checkUploadRequest({ ...good, kind: 'document', mime: PDF }).ok, true);
  const bad = checkUploadRequest({ ...good, mime: 'secret-value/x' });
  assert.equal(JSON.stringify(bad).includes('secret-value'), false);
});

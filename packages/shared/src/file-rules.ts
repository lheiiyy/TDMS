// File upload rules (FS-25; API-CONTRACT section 6.9; ARCHITECTURE upload checks; CONFIGURATION CFG-062, CFG-016).
// Pure: no I/O, no clock, no hashing. The server decodes the bytes and computes `sha256`; these rules only judge
// what they are given. The limits (photos per record, maximum size in MB) are arguments, read from settings.
import type { FieldProblem } from './envelope.js';
import {
  CONTROL,
  isPlain,
  problem,
  requiredText,
  unknownKeys,
  type Checked,
} from './rules-common.js';

export type { Checked };

/** The allowed types (first slice; the per-category list of CFG-016 is the library slice's). */
export const ALLOWED_TYPES = [
  { mime: 'application/pdf', ext: 'pdf', family: 'pdf' },
  { mime: 'image/jpeg', ext: 'jpg', family: 'jpeg' },
  { mime: 'image/png', ext: 'png', family: 'png' },
  {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ext: 'docx',
    family: 'zip',
  },
] as const;
export type AllowedMime = (typeof ALLOWED_TYPES)[number]['mime'];

/** The only kind with a count limit (CFG-062 photos per finding); a photo must be an image. */
export const PHOTO_KIND = 'photo';
export const FILE_ID_PATTERN = /^FIL-[0-9]{6}$/;
export const KIND_PATTERN = /^[a-z][a-z0-9_]{0,29}$/;
export const OWNER_TYPE_PATTERN = /^[a-z][a-z0-9_]{0,59}$/;
export const OWNER_ID_MAX = 64;
export const NAME_MAX = 120;
export const CLIENT_REF_MAX = 64;
export const BYTES_PER_MB = 1024 * 1024;
const UPLOAD_KEYS = ['kind', 'owner_ref', 'name', 'mime', 'size', 'content_base64', 'client_ref'];
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export function typeOf(mime: string): (typeof ALLOWED_TYPES)[number] | undefined {
  return ALLOWED_TYPES.find((t) => t.mime === mime);
}

export function isImageMime(mime: string): boolean {
  return mime === 'image/jpeg' || mime === 'image/png';
}

export function maxBytes(maxFileSizeMb: number): number {
  return Math.floor(maxFileSizeMb * BYTES_PER_MB);
}

/** The largest base64 text the upload route accepts for a size limit in MB: 4 characters per 3 bytes, plus padding. */
export function maxBase64Length(maxFileSizeMb: number): number {
  return Math.ceil(maxBytes(maxFileSizeMb) / 3) * 4;
}

/** The byte length a valid base64 text decodes to, or -1 when the text is not canonical base64. */
export function base64DecodedLength(text: string): number {
  if (text.length % 4 !== 0 || !BASE64.test(text)) return -1;
  const pad = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  return (text.length / 4) * 3 - pad;
}

/** A safe display name: no path, no control characters, no leading dots, at most NAME_MAX characters; never empty. */
export function sanitizeName(raw: string): string {
  const last = raw.split(/[\\/]/).pop() ?? '';
  let s = last
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"|?*]/g, '_')
    .trim()
    .replace(/^\.+/, '');
  if (s.length > NAME_MAX) {
    const dot = s.lastIndexOf('.');
    const ext = dot > 0 && s.length - dot <= 10 ? s.slice(dot) : '';
    s = s.slice(0, NAME_MAX - ext.length) + ext;
  }
  return s === '' ? 'file' : s;
}

/** The name a download is given: the stable id and the extension of the verified type. The client name is never used. */
export function downloadName(fileId: string, mime: string): string {
  const t = typeOf(mime);
  return t ? `${fileId}.${t.ext}` : fileId;
}

const startsWith = (b: Uint8Array, sig: readonly number[]): boolean =>
  b.length >= sig.length && sig.every((v, i) => b[i] === v);

/** Magic bytes of the declared type (a truncated file fails). A Word file is a ZIP container: `PK\x03\x04`. */
export function magicBytesMatch(mime: string, bytes: Uint8Array): boolean {
  const t = typeOf(mime);
  if (!t) return false;
  switch (t.family) {
    case 'pdf':
      return startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]);
    case 'jpeg':
      return startsWith(bytes, [0xff, 0xd8, 0xff]);
    case 'png':
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    default:
      return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]);
  }
}

export interface UploadRequest {
  kind: string;
  ownerType: string;
  ownerId: string;
  name: string;
  mime: string;
  size: number;
  contentBase64: string;
  clientRef: string | null;
}

/** Checks the body of `files.upload` `{kind, owner_ref{type,id}, name, mime, size, content_base64, client_ref}`. */
export function checkUploadRequest(body: unknown): Checked<UploadRequest> {
  const b = isPlain(body) ? body : {};
  const fields: FieldProblem[] = [];
  unknownKeys(b, UPLOAD_KEYS, fields);
  const kind = requiredText(b, 'kind', 30, fields);
  if (kind !== '' && !KIND_PATTERN.test(kind)) fields.push(problem('kind', 'FORMAT'));
  let ownerType = '';
  let ownerId = '';
  const ref = b.owner_ref;
  if (ref === undefined || ref === null) fields.push(problem('owner_ref', 'REQUIRED'));
  else if (!isPlain(ref)) fields.push(problem('owner_ref', 'TYPE'));
  else {
    for (const k of Object.keys(ref))
      if (k !== 'type' && k !== 'id') fields.push(problem('owner_ref', 'UNKNOWN_FIELD'));
    const t = ref.type;
    if (t === undefined) fields.push(problem('owner_ref.type', 'REQUIRED'));
    else if (typeof t !== 'string') fields.push(problem('owner_ref.type', 'TYPE'));
    else if (!OWNER_TYPE_PATTERN.test(t)) fields.push(problem('owner_ref.type', 'FORMAT'));
    else ownerType = t;
    const i = ref.id;
    if (i === undefined) fields.push(problem('owner_ref.id', 'REQUIRED'));
    else if (typeof i !== 'string') fields.push(problem('owner_ref.id', 'TYPE'));
    else if (i === '' || i.length > OWNER_ID_MAX || CONTROL.test(i))
      fields.push(problem('owner_ref.id', 'FORMAT'));
    else ownerId = i;
  }
  const rawName = requiredText(b, 'name', 255, fields);
  const mime = requiredText(b, 'mime', 120, fields);
  if (mime !== '' && !typeOf(mime)) fields.push(problem('mime', 'VALUE'));
  let size = 0;
  if (b.size === undefined) fields.push(problem('size', 'REQUIRED'));
  else if (typeof b.size !== 'number' || !Number.isInteger(b.size))
    fields.push(problem('size', 'TYPE'));
  else if (b.size < 1) fields.push(problem('size', 'RANGE'));
  else size = b.size;
  let contentBase64 = '';
  if (b.content_base64 === undefined) fields.push(problem('content_base64', 'REQUIRED'));
  else if (typeof b.content_base64 !== 'string') fields.push(problem('content_base64', 'TYPE'));
  else if (b.content_base64 === '') fields.push(problem('content_base64', 'REQUIRED'));
  else contentBase64 = b.content_base64;
  let clientRef: string | null = null;
  if (b.client_ref !== undefined && b.client_ref !== null) {
    if (typeof b.client_ref !== 'string') fields.push(problem('client_ref', 'TYPE'));
    else if (b.client_ref.length > CLIENT_REF_MAX || CONTROL.test(b.client_ref))
      fields.push(problem('client_ref', 'FORMAT'));
    else clientRef = b.client_ref;
  }
  if (kind === PHOTO_KIND && mime !== '' && typeOf(mime) && !isImageMime(mime))
    fields.push(problem('mime', 'VALUE'));
  if (fields.length > 0) return { ok: false, fields };
  return {
    ok: true,
    value: {
      kind,
      ownerType,
      ownerId,
      name: sanitizeName(rawName),
      mime,
      size,
      contentBase64,
      clientRef,
    },
  };
}

/** Size limit: the declared size and the real byte count must agree, and must not exceed the limit (CFG-062). */
export function checkSize(declared: number, actual: number, maxFileSizeMb: number): FieldProblem[] {
  const out: FieldProblem[] = [];
  if (actual > maxBytes(maxFileSizeMb)) out.push(problem('size', 'RANGE'));
  else if (declared !== actual) out.push(problem('size', 'VALUE'));
  if (actual < 1 && out.length === 0) out.push(problem('content_base64', 'REQUIRED'));
  return out;
}

/** Count limit: `existing` active photos of the record; the new one is refused when the limit is already reached. */
export function checkPhotoCount(
  kind: string,
  existing: number,
  photosPerRecord: number,
): FieldProblem[] {
  if (kind !== PHOTO_KIND) return [];
  return existing >= photosPerRecord ? [problem('kind', 'RANGE')] : [];
}

/** Magic bytes against the declared type. */
export function checkMagic(mime: string, bytes: Uint8Array): FieldProblem[] {
  return magicBytesMatch(mime, bytes) ? [] : [problem('content_base64', 'VALUE')];
}

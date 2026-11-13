// Validation kernel (FS-06, port of archive/apps-script/src/core/validate.js; API-CONTRACT §2.2 and §3). A schema describes the allowed input;
// run() returns { ok: true, value } with a new object holding only the declared fields, or { ok: false, fields: [{ path, code, message }] }.
// A message is fixed text per code and never carries the submitted value. Field codes: a subset of FIELD_CODES (REQUIRED, TYPE, UNKNOWN_FIELD,
// FORMAT, LENGTH, RANGE, ENUM; VALUE comes only from the envelope check).
//
// Schema: { type: 'object', fields: { name: spec } } where spec is
//   { type: 'text', required, nullable, min, max (<= 50,000), pattern: RegExp }
//   { type: 'int' | 'number', required, nullable, min, max }
//   { type: 'bool' | 'date' | 'timestamp', required, nullable }
//   { type: 'enum', values: [text, ...], required, nullable }
//   { type: 'list', items: spec, min, max (default 500), required, nullable }
//   { type: 'object', fields: {...}, required, nullable }
// Absent means unchanged; null means clear and is accepted only for a nullable field (API-CONTRACT §3). Nothing is converted.
import { isValidDate, isValidTimestamp } from './dates.js';
import { validation, type AppError } from './errors.js';
import type { FieldProblem } from './envelope.js';

export const MAX_TEXT = 50000;
const DEFAULT_MAX_LIST = 500;
const MAX_FIELDS = 50;
const MAX_KEY_SHOWN = 40;
const TYPES = ['text', 'int', 'number', 'bool', 'date', 'timestamp', 'enum', 'list', 'object'];
const POISON = ['__proto__', 'constructor', 'prototype'];
const MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  REQUIRED: 'Required.',
  TYPE: 'Wrong type.',
  UNKNOWN_FIELD: 'Unknown field.',
  FORMAT: 'Invalid format.',
  LENGTH: 'Wrong length.',
  RANGE: 'Out of range.',
  ENUM: 'Not an allowed value.',
});
const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

export interface Spec {
  type: string;
  required?: boolean;
  nullable?: boolean;
  min?: number;
  max?: number;
  pattern?: RegExp;
  values?: string[];
  items?: Spec;
  fields?: Record<string, Spec>;
}

export type ObjectSchema = Spec & { type: 'object'; fields: Record<string, Spec> };

export type ValidateResult =
  { ok: true; value: Record<string, unknown> } | { ok: false; fields: FieldProblem[] };

type Checked = { ok: true; value: unknown } | { ok: false };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function bad(msg: string): Error {
  return new Error('Invalid schema: ' + msg);
}

function checkSpec(spec: unknown, where: string): void {
  if (!isPlainObject(spec) || !TYPES.includes(spec.type as string))
    throw bad(where + ' needs a known type.');
  const s = spec as unknown as Spec;
  if (
    s.type === 'text' &&
    s.max !== undefined &&
    !(Number.isInteger(s.max) && s.max >= 0 && s.max <= MAX_TEXT)
  )
    throw bad(where + ' text max must be 0 to ' + MAX_TEXT + '.');
  if (s.type === 'text' && s.pattern !== undefined && !(s.pattern instanceof RegExp))
    throw bad(where + ' pattern must be a RegExp.');
  if (
    s.type === 'enum' &&
    !(
      Array.isArray(s.values) &&
      s.values.length > 0 &&
      s.values.every((x) => typeof x === 'string')
    )
  )
    throw bad(where + ' enum needs a list of text values.');
  if (s.type === 'list') {
    checkSpec(s.items, where + '[]');
    if (s.max !== undefined && !(Number.isInteger(s.max) && s.max >= 0))
      throw bad(where + ' list max must be a whole number.');
  }
  if (s.type === 'object') {
    if (!isPlainObject(s.fields)) throw bad(where + ' object needs fields.');
    const fields = s.fields as Record<string, Spec>;
    Object.keys(fields).forEach((k) => {
      if (POISON.includes(k)) throw bad(where + ' may not declare the field ' + k + '.');
      checkSpec(fields[k], where + '.' + k);
    });
  }
}

// Keeps a hostile key from being echoed raw: short, and only letters, digits and underscore.
function shownKey(k: string): string {
  let s = k.length > MAX_KEY_SHOWN ? k.slice(0, MAX_KEY_SHOWN) : k;
  s = s.replace(/[^A-Za-z0-9_]/g, '?');
  return s;
}

function join(path: string, key: string): string {
  return path === '$' ? key : path + '.' + key;
}

function add(out: FieldProblem[], path: string, code: string): void {
  if (out.length < MAX_FIELDS) out.push({ path, code, message: MESSAGES[code]! });
}

function fail(out: FieldProblem[], path: string, code: string): Checked {
  add(out, path, code);
  return { ok: false };
}

// Returns { ok, value } for one value against one spec. Pushes problems to `out`. `patch` skips the required check.
function check(v: unknown, spec: Spec, path: string, out: FieldProblem[], patch: boolean): Checked {
  if (v === null) {
    if (spec.nullable === true) return { ok: true, value: null };
    add(out, path, 'TYPE');
    return { ok: false };
  }
  switch (spec.type) {
    case 'text': {
      if (typeof v !== 'string') return fail(out, path, 'TYPE');
      const max = spec.max === undefined ? MAX_TEXT : spec.max;
      if (v.length > max || (spec.min !== undefined && v.length < spec.min))
        return fail(out, path, 'LENGTH');
      if (spec.pattern && !spec.pattern.test(v)) return fail(out, path, 'FORMAT');
      return { ok: true, value: v };
    }
    case 'int':
    case 'number': {
      if (
        typeof v !== 'number' ||
        !Number.isFinite(v) ||
        (spec.type === 'int' && !Number.isInteger(v))
      )
        return fail(out, path, 'TYPE');
      if ((spec.min !== undefined && v < spec.min) || (spec.max !== undefined && v > spec.max))
        return fail(out, path, 'RANGE');
      return { ok: true, value: v };
    }
    case 'bool':
      return typeof v === 'boolean' ? { ok: true, value: v } : fail(out, path, 'TYPE');
    case 'date':
      if (typeof v !== 'string') return fail(out, path, 'TYPE');
      return isValidDate(v) ? { ok: true, value: v } : fail(out, path, 'FORMAT');
    case 'timestamp':
      if (typeof v !== 'string') return fail(out, path, 'TYPE');
      return isValidTimestamp(v) ? { ok: true, value: v } : fail(out, path, 'FORMAT');
    case 'enum': {
      if (typeof v !== 'string') return fail(out, path, 'TYPE');
      return (spec.values as string[]).includes(v)
        ? { ok: true, value: v }
        : fail(out, path, 'ENUM');
    }
    case 'list': {
      if (!Array.isArray(v)) return fail(out, path, 'TYPE');
      const max = spec.max === undefined ? DEFAULT_MAX_LIST : spec.max;
      if (v.length > max || (spec.min !== undefined && v.length < spec.min))
        return fail(out, path, 'LENGTH');
      const items: unknown[] = [];
      let ok = true;
      for (let i = 0; i < v.length; i++) {
        const r = check(v[i], spec.items as Spec, path + '[' + i + ']', out, patch);
        if (r.ok) items.push(r.value);
        else ok = false;
      }
      return ok ? { ok: true, value: items } : { ok: false };
    }
    default:
      return checkObject(v, spec, path, out, patch);
  }
}

function checkObject(
  v: unknown,
  spec: Spec,
  path: string,
  out: FieldProblem[],
  patch: boolean,
): Checked {
  if (!isPlainObject(v)) return fail(out, path, 'TYPE');
  const specFields = spec.fields as Record<string, Spec>;
  let ok = true;
  const value: Record<string, unknown> = {};
  // Unknown keys first. __proto__, constructor and prototype can never be declared, so they always land here, at every level.
  Object.keys(v).forEach((k) => {
    if (!has(specFields, k) || POISON.includes(k)) {
      add(out, join(path, shownKey(k)), 'UNKNOWN_FIELD');
      ok = false;
    }
  });
  Object.keys(specFields).forEach((k) => {
    const sub = specFields[k] as Spec;
    const p = join(path, k);
    if (!has(v, k) || v[k] === undefined) {
      if (sub.required === true && !patch) {
        add(out, p, 'REQUIRED');
        ok = false;
      }
      return;
    }
    if (v[k] === null && sub.required === true && sub.nullable !== true && !patch) {
      add(out, p, 'REQUIRED');
      ok = false;
      return;
    }
    const r = check(v[k], sub, p, out, patch);
    if (r.ok) value[k] = r.value;
    else ok = false;
  });
  return ok ? { ok: true, value } : { ok: false };
}

/** schema: { type: 'object', fields }. opts: { patch: true } for updates (no required check). Throws a plain Error for a bad schema. */
export function run(input: unknown, schema: unknown, opts?: { patch?: boolean }): ValidateResult {
  if (!isPlainObject(schema) || schema.type !== 'object')
    throw bad('the top level must be an object.');
  checkSpec(schema, '$');
  const out: FieldProblem[] = [];
  const r = check(input, schema as unknown as Spec, '$', out, !!(opts && opts.patch));
  return r.ok && out.length === 0
    ? { ok: true, value: r.value as Record<string, unknown> }
    : { ok: false, fields: out };
}

/** A failed result becomes a VALIDATION AppError; a passed result gives null. */
export function toError(result: ValidateResult): AppError | null {
  return result.ok ? null : validation(result.fields);
}

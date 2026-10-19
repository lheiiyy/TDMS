'use strict';
// Validation kernel (ARCHITECTURE pipeline step 7, API-CONTRACT §2.2 and §3). A schema describes the allowed input; run() returns
// { ok: true, value } with a new object holding only the declared fields, or { ok: false, fields: [{ path, code, message }] }.
// A message is fixed text per code and never carries the submitted value. Field codes: a subset of Envelope.FIELD_CODES (REQUIRED, TYPE, UNKNOWN_FIELD, FORMAT, LENGTH, RANGE, ENUM; VALUE comes only from the envelope check).
// core/ may call rules/ one way (the date and timestamp types use DateRules, read at call time); rules/ never call core/ (ARC-14).
//
// Schema: { type: 'object', fields: { name: spec } } where spec is
//   { type: 'text', required, nullable, min, max (<= 50,000), pattern: RegExp }
//   { type: 'int' | 'number', required, nullable, min, max }
//   { type: 'bool' | 'date' | 'timestamp', required, nullable }
//   { type: 'enum', values: [text, ...], required, nullable }
//   { type: 'list', items: spec, min, max (default 500), required, nullable }
//   { type: 'object', fields: {...}, required, nullable }
// Absent means unchanged; null means clear and is accepted only for a nullable field (API-CONTRACT §3). Nothing is converted.
const Validate = (function () {
  const MAX_TEXT = 50000;
  const DEFAULT_MAX_LIST = 500;
  const MAX_FIELDS = 50;
  const MAX_KEY_SHOWN = 40;
  const TYPES = ['text', 'int', 'number', 'bool', 'date', 'timestamp', 'enum', 'list', 'object'];
  const POISON = ['__proto__', 'constructor', 'prototype'];
  const MESSAGES = Object.freeze({
    REQUIRED: 'Required.', TYPE: 'Wrong type.', UNKNOWN_FIELD: 'Unknown field.', FORMAT: 'Invalid format.', LENGTH: 'Wrong length.',
    RANGE: 'Out of range.', ENUM: 'Not an allowed value.',
  });
  const has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  function isPlainObject(v) {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    const proto = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
  }

  function bad(msg) {
    return new Error('Invalid schema: ' + msg);
  }

  function checkSpec(spec, where) {
    if (!isPlainObject(spec) || TYPES.indexOf(spec.type) === -1) throw bad(where + ' needs a known type.');
    if (spec.type === 'text' && spec.max !== undefined && !(Number.isInteger(spec.max) && spec.max >= 0 && spec.max <= MAX_TEXT)) throw bad(where + ' text max must be 0 to ' + MAX_TEXT + '.');
    if (spec.type === 'text' && spec.pattern !== undefined && !(spec.pattern instanceof RegExp)) throw bad(where + ' pattern must be a RegExp.');
    if (spec.type === 'enum' && !(Array.isArray(spec.values) && spec.values.length > 0 && spec.values.every(function (x) { return typeof x === 'string'; }))) throw bad(where + ' enum needs a list of text values.');
    if (spec.type === 'list') {
      checkSpec(spec.items, where + '[]');
      if (spec.max !== undefined && !(Number.isInteger(spec.max) && spec.max >= 0)) throw bad(where + ' list max must be a whole number.');
    }
    if (spec.type === 'object') {
      if (!isPlainObject(spec.fields)) throw bad(where + ' object needs fields.');
      Object.keys(spec.fields).forEach(function (k) {
        if (POISON.indexOf(k) !== -1) throw bad(where + ' may not declare the field ' + k + '.');
        checkSpec(spec.fields[k], where + '.' + k);
      });
    }
  }

  // Keeps a hostile key from being echoed raw: short, and only letters, digits and underscore.
  function shownKey(k) {
    let s = k.length > MAX_KEY_SHOWN ? k.slice(0, MAX_KEY_SHOWN) : k;
    s = s.replace(/[^A-Za-z0-9_]/g, '?');
    return s;
  }

  function join(path, key) {
    return path === '$' ? key : path + '.' + key;
  }

  function add(out, path, code) {
    if (out.length < MAX_FIELDS) out.push({ path: path, code: code, message: MESSAGES[code] });
  }

  // Returns { ok, value } for one value against one spec. Pushes problems to `out`. `patch` skips the required check.
  function check(v, spec, path, out, patch) {
    if (v === null) {
      if (spec.nullable === true) return { ok: true, value: null };
      add(out, path, 'TYPE');
      return { ok: false };
    }
    switch (spec.type) {
      case 'text': {
        if (typeof v !== 'string') return fail(out, path, 'TYPE');
        const max = spec.max === undefined ? MAX_TEXT : spec.max;
        if (v.length > max || (spec.min !== undefined && v.length < spec.min)) return fail(out, path, 'LENGTH');
        if (spec.pattern && !spec.pattern.test(v)) return fail(out, path, 'FORMAT');
        return { ok: true, value: v };
      }
      case 'int':
      case 'number': {
        if (typeof v !== 'number' || !Number.isFinite(v) || (spec.type === 'int' && !Number.isInteger(v))) return fail(out, path, 'TYPE');
        if ((spec.min !== undefined && v < spec.min) || (spec.max !== undefined && v > spec.max)) return fail(out, path, 'RANGE');
        return { ok: true, value: v };
      }
      case 'bool':
        return typeof v === 'boolean' ? { ok: true, value: v } : fail(out, path, 'TYPE');
      case 'date':
        if (typeof v !== 'string') return fail(out, path, 'TYPE');
        return DateRules.isValidDate(v) ? { ok: true, value: v } : fail(out, path, 'FORMAT');
      case 'timestamp':
        if (typeof v !== 'string') return fail(out, path, 'TYPE');
        return DateRules.isValidTimestamp(v) ? { ok: true, value: v } : fail(out, path, 'FORMAT');
      case 'enum': {
        if (typeof v !== 'string') return fail(out, path, 'TYPE');
        return spec.values.indexOf(v) !== -1 ? { ok: true, value: v } : fail(out, path, 'ENUM');
      }
      case 'list': {
        if (!Array.isArray(v)) return fail(out, path, 'TYPE');
        const max = spec.max === undefined ? DEFAULT_MAX_LIST : spec.max;
        if (v.length > max || (spec.min !== undefined && v.length < spec.min)) return fail(out, path, 'LENGTH');
        const items = [];
        let ok = true;
        for (let i = 0; i < v.length; i++) {
          const r = check(v[i], spec.items, path + '[' + i + ']', out, patch);
          if (r.ok) items.push(r.value);
          else ok = false;
        }
        return ok ? { ok: true, value: items } : { ok: false };
      }
      default:
        return checkObject(v, spec, path, out, patch);
    }
  }

  function fail(out, path, code) {
    add(out, path, code);
    return { ok: false };
  }

  function checkObject(v, spec, path, out, patch) {
    if (!isPlainObject(v)) return fail(out, path, 'TYPE');
    let ok = true;
    const value = {};
    // Unknown keys first. __proto__, constructor and prototype can never be declared, so they always land here, at every level.
    Object.keys(v).forEach(function (k) {
      if (!has(spec.fields, k) || POISON.indexOf(k) !== -1) {
        add(out, join(path, shownKey(k)), 'UNKNOWN_FIELD');
        ok = false;
      }
    });
    Object.keys(spec.fields).forEach(function (k) {
      const sub = spec.fields[k];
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
    return ok ? { ok: true, value: value } : { ok: false };
  }

  // schema: { type: 'object', fields }. opts: { patch: true } for updates (no required check). Throws a plain Error for a bad schema.
  function run(input, schema, opts) {
    if (!isPlainObject(schema) || schema.type !== 'object') throw bad('the top level must be an object.');
    checkSpec(schema, '$');
    const out = [];
    const r = check(input, schema, '$', out, !!(opts && opts.patch));
    return r.ok && out.length === 0 ? { ok: true, value: r.value } : { ok: false, fields: out };
  }

  // A failed result becomes a VALIDATION AppError; a passed result gives null.
  function toError(result) {
    return result.ok ? null : Errors.validation(result.fields);
  }

  return Object.freeze({ run: run, toError: toError, MAX_TEXT: MAX_TEXT });
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Validate;

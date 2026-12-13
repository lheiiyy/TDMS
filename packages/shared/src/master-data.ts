// Master data rules for brands (FS-28; DATA-MODEL ENT-010; plan L5). Pure: no I/O, no clock.
// The input schemas run on the validation kernel (validate.ts), so field problems carry the API-CONTRACT
// field codes and fixed messages that never echo the submitted value. FS-29 repeats this shape per entity.
import type { FieldProblem } from './envelope.js';
import { run, type ObjectSchema } from './validate.js';

export const BRAND_STATUSES = ['active', 'inactive'] as const;
export type BrandStatus = (typeof BRAND_STATUSES)[number];
export type BrandAction = 'deactivate' | 'reactivate';

/** Plan L5: 2 to 10 capital letters or digits. The code is permanent once created (ENT-010). */
export const BRAND_CODE_PATTERN = /^[A-Z0-9]{2,10}$/;
/** Plan L5: `#RRGGBB` (hex digits). No colour is stored as null; the API accepts an empty text for it. */
export const BRAND_COLOUR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
/** Plan L5: a name is 1 to 80 characters, unique among active brands (the database enforces uniqueness). */
export const BRAND_NAME_MAX = 80;
/** API-CONTRACT section 6.1: the server maximum page size. */
export const BRAND_LIST_MAX_PAGE_SIZE = 50;
/** The cursor of the brand list is the id of the last brand of the previous page. */
const BRAND_ID_PATTERN = /^BRD-[0-9]{4}$/;
/** Not blank, and no control characters (one line of display text). */
const NAME_PATTERN = /^(?=.*\S)[^\u0000-\u001f\u007f]+$/;
const COLOUR_OR_EMPTY = /^(#[0-9A-Fa-f]{6})?$/;

export function isBrandCode(value: unknown): boolean {
  return typeof value === 'string' && BRAND_CODE_PATTERN.test(value);
}

export function isBrandColour(value: unknown): boolean {
  return typeof value === 'string' && BRAND_COLOUR_PATTERN.test(value);
}

const NAME = { type: 'text', min: 1, max: BRAND_NAME_MAX, pattern: NAME_PATTERN };
const COLOUR = { type: 'text', nullable: true, max: 7, pattern: COLOUR_OR_EMPTY };
const ROW_VERSION = { type: 'int', required: true, min: 1 };

export const BRAND_CREATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    code: { type: 'text', required: true, max: 10, pattern: BRAND_CODE_PATTERN },
    name: { ...NAME, required: true },
    colour: COLOUR,
  },
};

export const BRAND_UPDATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: { row_version: ROW_VERSION, name: NAME, colour: COLOUR },
};

export const BRAND_TRANSITION_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: { row_version: ROW_VERSION, reason: { type: 'text', nullable: true } },
};

export type Checked<T> = { ok: true; value: T } | { ok: false; fields: FieldProblem[] };

export interface BrandCreateInput {
  code: string;
  name: string;
  colour: string | null;
}
export interface BrandUpdateInput {
  rowVersion: number;
  name?: string;
  colour?: string | null;
}
export interface BrandTransitionInput {
  rowVersion: number;
  reason: string | null;
}
export interface BrandListQuery {
  status: BrandStatus | 'all';
  pageSize: number;
  after: string | null;
}

const colourValue = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** Body of a create. An empty or absent colour means no colour (null). */
export function checkBrandCreate(body: unknown): Checked<BrandCreateInput> {
  const r = run(body, BRAND_CREATE_SCHEMA);
  if (!r.ok) return r;
  return {
    ok: true,
    value: {
      code: r.value.code as string,
      name: r.value.name as string,
      colour: colourValue(r.value.colour),
    },
  };
}

/** Body of an update: `row_version` and at least one of `name` and `colour`. `code` is not a field (permanent). */
export function checkBrandUpdate(body: unknown): Checked<BrandUpdateInput> {
  const r = run(body, BRAND_UPDATE_SCHEMA);
  if (!r.ok) return r;
  const value: BrandUpdateInput = { rowVersion: r.value.row_version as number };
  if ('name' in r.value) value.name = r.value.name as string;
  if ('colour' in r.value) value.colour = colourValue(r.value.colour);
  if (value.name === undefined && !('colour' in value))
    return { ok: false, fields: [{ path: '$', code: 'REQUIRED', message: 'Required.' }] };
  return { ok: true, value };
}

/** Body of a deactivate or a reactivate: `row_version` and an optional `reason` (blank means none). */
export function checkBrandTransition(body: unknown): Checked<BrandTransitionInput> {
  const r = run(body, BRAND_TRANSITION_SCHEMA);
  if (!r.ok) return r;
  const reason = typeof r.value.reason === 'string' ? r.value.reason.trim() : '';
  return {
    ok: true,
    value: { rowVersion: r.value.row_version as number, reason: reason === '' ? null : reason },
  };
}

/**
 * The status after an action. Deactivate makes an active brand inactive; reactivate makes an inactive brand
 * active. The same status again is no change (`changed: false`), as for lookups (FS-11): the caller answers
 * with the current record and writes nothing.
 */
export function brandTransition(
  status: BrandStatus,
  action: BrandAction,
): { next: BrandStatus; changed: boolean } {
  if (!(BRAND_STATUSES as readonly string[]).includes(status))
    throw new Error('Unknown brand status.');
  if (action !== 'deactivate' && action !== 'reactivate') throw new Error('Unknown brand action.');
  const next: BrandStatus = action === 'deactivate' ? 'inactive' : 'active';
  return { next, changed: next !== status };
}

const MESSAGES = {
  TYPE: 'Wrong type.',
  UNKNOWN_FIELD: 'Unknown field.',
  FORMAT: 'Invalid format.',
  RANGE: 'Out of range.',
  ENUM: 'Not an allowed value.',
} as const;
const QUERY_KEYS = ['status', 'page_size', 'cursor'];

/** A hostile query key is never echoed raw: short, and only letters, digits and underscore (as the kernel). */
function shownKey(k: string): string {
  return k.slice(0, 40).replace(/[^A-Za-z0-9_]/g, '?');
}

/**
 * Query of the brand list (API-CONTRACT section 6.1, cursor mode): `status` (active, inactive or all;
 * default active), `page_size` (1 to 50; default 50) and `cursor` (the id of the last brand already read).
 * Query values arrive as text; a repeated key arrives as a list and is refused.
 */
export function checkBrandListQuery(query: unknown): Checked<BrandListQuery> {
  const q =
    query !== null && typeof query === 'object' && !Array.isArray(query)
      ? (query as Record<string, unknown>)
      : {};
  const fields: FieldProblem[] = [];
  const problem = (path: string, code: keyof typeof MESSAGES): void => {
    fields.push({ path, code, message: MESSAGES[code] });
  };
  for (const k of Object.keys(q))
    if (!QUERY_KEYS.includes(k)) problem(shownKey(k), 'UNKNOWN_FIELD');
  let status: BrandListQuery['status'] = 'active';
  if (q.status !== undefined) {
    if (typeof q.status !== 'string') problem('status', 'TYPE');
    else if (q.status !== 'all' && !(BRAND_STATUSES as readonly string[]).includes(q.status))
      problem('status', 'ENUM');
    else status = q.status as BrandListQuery['status'];
  }
  let pageSize = BRAND_LIST_MAX_PAGE_SIZE;
  if (q.page_size !== undefined) {
    if (typeof q.page_size !== 'string' || !/^[0-9]{1,6}$/.test(q.page_size))
      problem('page_size', 'TYPE');
    else {
      const n = Number(q.page_size);
      if (n < 1 || n > BRAND_LIST_MAX_PAGE_SIZE) problem('page_size', 'RANGE');
      else pageSize = n;
    }
  }
  let after: string | null = null;
  if (q.cursor !== undefined) {
    if (typeof q.cursor !== 'string') problem('cursor', 'TYPE');
    else if (!BRAND_ID_PATTERN.test(q.cursor)) problem('cursor', 'FORMAT');
    else after = q.cursor;
  }
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { status, pageSize, after } };
}

// Master data rules (FS-28 brands, DATA-MODEL ENT-010, plan L5; FS-29 regions, positions, stations and
// training programs, ENT-011, ENT-013, ENT-014 and ENT-019, plan S1, S2 and S9). Pure: no I/O, no clock.
// The input schemas run on the validation kernel (validate.ts), so field problems carry the API-CONTRACT
// field codes and fixed messages that never echo the submitted value. Every entity shares the name rule
// (trimmed, 1 to 80 characters), the status transitions, the transition body and the list query.
import type { FieldProblem } from './envelope.js';
import { run, type ObjectSchema } from './validate.js';

/** The status of every master data record (the active flag, as on users). */
export const MASTER_STATUSES = ['active', 'inactive'] as const;
export type MasterStatus = (typeof MASTER_STATUSES)[number];
export type MasterAction = 'deactivate' | 'reactivate';

export const BRAND_STATUSES = MASTER_STATUSES;
export type BrandStatus = MasterStatus;
export type BrandAction = MasterAction;

/** Plan L5: 2 to 10 capital letters or digits. The code is permanent once created (ENT-010). */
export const BRAND_CODE_PATTERN = /^[A-Z0-9]{2,10}$/;
/** Plan L5: `#RRGGBB` (hex digits). No colour is stored as null; the API accepts an empty text for it. */
export const BRAND_COLOUR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
/**
 * Plan L5 and FS-29 S9: a name is 1 to 80 characters after trimming, unique among active records of the
 * entity without regard to case (the database enforces uniqueness). The same limit for every entity.
 */
export const NAME_MAX = 80;
export const BRAND_NAME_MAX = NAME_MAX;
/** API-CONTRACT section 6.1: the server maximum page size. */
export const LIST_MAX_PAGE_SIZE = 50;
export const BRAND_LIST_MAX_PAGE_SIZE = LIST_MAX_PAGE_SIZE;
/** The cursor of a list is the id of the last record of the previous page (four digits, no year part). */
export const BRAND_ID_PATTERN = /^BRD-[0-9]{4}$/;
export const REGION_ID_PATTERN = /^REG-[0-9]{4}$/;
export const POSITION_ID_PATTERN = /^POS-[0-9]{4}$/;
export const STATION_ID_PATTERN = /^STN-[0-9]{4}$/;
export const PROGRAM_ID_PATTERN = /^PRG-[0-9]{4}$/;
export const LOCATION_ID_PATTERN = /^LOC-[0-9]{4}$/;
/** Position levels (ENT-013). */
export const POSITION_LEVELS = ['staff', 'manager'] as const;
export type PositionLevel = (typeof POSITION_LEVELS)[number];
/** Plan S1: a station's certificate is valid for 1 to 120 months. */
export const VALIDITY_MONTHS_MIN = 1;
export const VALIDITY_MONTHS_MAX = 120;
/** Plan S1 and S2: a training program lasts 1 to 3650 days. */
export const DURATION_DAYS_MIN = 1;
export const DURATION_DAYS_MAX = 3650;
/** The lookup category (ENT-003) whose values a program's `training_type` must be (plan S1). */
export const TRAINING_TYPE_CATEGORY = 'training_type';
/** The lookup categories (ENT-003) whose values a location's type and visit frequency must be (plan S1). */
export const LOCATION_TYPE_CATEGORY = 'location_type';
export const VISIT_FREQUENCY_CATEGORY = 'visit_frequency';
/** Plan S1: free text limits of a location (ENT-012). */
export const OWNERSHIP_TYPE_MAX = 40;
export const ADDRESS_MAX = 200;

/** Not blank, and no control characters (one line of display text). */
const NAME_PATTERN = /^(?=.*\S)[^\u0000-\u001f\u007f]+$/;
const COLOUR_OR_EMPTY = /^(#[0-9A-Fa-f]{6})?$/;
/** A lookup value as the lookups table holds it: 1 to 200 characters, not blank, no control characters. */
const LOOKUP_VALUE = { type: 'text', min: 1, max: 200, pattern: NAME_PATTERN };

export function isBrandCode(value: unknown): boolean {
  return typeof value === 'string' && BRAND_CODE_PATTERN.test(value);
}

export function isBrandColour(value: unknown): boolean {
  return typeof value === 'string' && BRAND_COLOUR_PATTERN.test(value);
}

/**
 * FS-29 S9: the one name rule of master data. A body whose `name` is text gets it trimmed (leading and
 * trailing white space) before validation and storage; every other value is left for the kernel to
 * refuse. Returns a new object and never changes the caller's body.
 */
export function trimName(body: unknown): unknown {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return body;
  const b = body as Record<string, unknown>;
  if (typeof b.name !== 'string') return body;
  return { ...b, name: b.name.trim() };
}

const NAME = { type: 'text', min: 1, max: NAME_MAX, pattern: NAME_PATTERN };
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

export const TRANSITION_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: { row_version: ROW_VERSION, reason: { type: 'text', nullable: true } },
};
export const BRAND_TRANSITION_SCHEMA = TRANSITION_SCHEMA;

export const REGION_CREATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: { name: { ...NAME, required: true } },
};
export const REGION_UPDATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: { row_version: ROW_VERSION, name: NAME },
};

const LEVEL = { type: 'enum', values: [...POSITION_LEVELS] };
export const POSITION_CREATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    name: { ...NAME, required: true },
    level: { ...LEVEL, required: true },
    requires_ho_techval: { type: 'bool', required: true },
  },
};
export const POSITION_UPDATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    row_version: ROW_VERSION,
    name: NAME,
    level: LEVEL,
    requires_ho_techval: { type: 'bool' },
  },
};

const VALIDITY = {
  type: 'int',
  nullable: true,
  min: VALIDITY_MONTHS_MIN,
  max: VALIDITY_MONTHS_MAX,
};
export const STATION_CREATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    name: { ...NAME, required: true },
    certification_required: { type: 'bool', required: true },
    validity_months: VALIDITY,
  },
};
export const STATION_UPDATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    row_version: ROW_VERSION,
    name: NAME,
    certification_required: { type: 'bool' },
    validity_months: VALIDITY,
  },
};

const DURATION = { type: 'int', min: DURATION_DAYS_MIN, max: DURATION_DAYS_MAX };
export const PROGRAM_CREATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    name: { ...NAME, required: true },
    training_type: { ...LOOKUP_VALUE, required: true },
    duration_days: { ...DURATION, required: true },
    has_post_test: { type: 'bool', required: true },
  },
};
export const PROGRAM_UPDATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    row_version: ROW_VERSION,
    name: NAME,
    training_type: LOOKUP_VALUE,
    duration_days: DURATION,
    has_post_test: { type: 'bool' },
  },
};

const LOCATION_TYPE = { ...LOOKUP_VALUE };
const VISIT_FREQUENCY = { ...LOOKUP_VALUE, nullable: true };
const BRAND_REF = { type: 'text', max: 8, pattern: BRAND_ID_PATTERN };
const REGION_REF = { type: 'text', nullable: true, max: 8, pattern: REGION_ID_PATTERN };
const DATE_OR_NULL = { type: 'date', nullable: true };
const OWNERSHIP = {
  type: 'text',
  nullable: true,
  min: 1,
  max: OWNERSHIP_TYPE_MAX,
  pattern: NAME_PATTERN,
};
const ADDRESS = { type: 'text', nullable: true, min: 1, max: ADDRESS_MAX, pattern: NAME_PATTERN };
export const LOCATION_CREATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    location_type: { ...LOCATION_TYPE, required: true },
    name: { ...NAME, required: true },
    brand_id: { ...BRAND_REF, required: true },
    region_id: REGION_REF,
    date_opened: DATE_OR_NULL,
    date_closed: DATE_OR_NULL,
    visit_frequency: VISIT_FREQUENCY,
    ownership_type: OWNERSHIP,
    address: ADDRESS,
  },
};
export const LOCATION_UPDATE_SCHEMA: ObjectSchema = {
  type: 'object',
  fields: {
    row_version: ROW_VERSION,
    location_type: LOCATION_TYPE,
    name: NAME,
    brand_id: BRAND_REF,
    region_id: REGION_REF,
    date_opened: DATE_OR_NULL,
    date_closed: DATE_OR_NULL,
    visit_frequency: VISIT_FREQUENCY,
    ownership_type: OWNERSHIP,
    address: ADDRESS,
  },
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
export interface TransitionInput {
  rowVersion: number;
  reason: string | null;
}
export type BrandTransitionInput = TransitionInput;
export interface ListQuery {
  status: MasterStatus | 'all';
  pageSize: number;
  after: string | null;
}
export type BrandListQuery = ListQuery;

export interface RegionCreateInput {
  name: string;
}
export interface RegionUpdateInput {
  rowVersion: number;
  name?: string;
}
export interface PositionCreateInput {
  name: string;
  level: PositionLevel;
  requires_ho_techval: boolean;
}
export interface PositionUpdateInput {
  rowVersion: number;
  name?: string;
  level?: PositionLevel;
  requires_ho_techval?: boolean;
}
export interface StationCreateInput {
  name: string;
  certification_required: boolean;
  validity_months: number | null;
}
export interface StationUpdateInput {
  rowVersion: number;
  name?: string;
  certification_required?: boolean;
  validity_months?: number | null;
}
export interface ProgramCreateInput {
  name: string;
  training_type: string;
  duration_days: number;
  has_post_test: boolean;
}
export interface ProgramUpdateInput {
  rowVersion: number;
  name?: string;
  training_type?: string;
  duration_days?: number;
  has_post_test?: boolean;
}

export interface LocationFields {
  location_type: string;
  name: string;
  brand_id: string;
  region_id: string | null;
  date_opened: string | null;
  date_closed: string | null;
  visit_frequency: string | null;
  ownership_type: string | null;
  address: string | null;
}
export type LocationCreateInput = LocationFields;
export interface LocationUpdateInput extends Partial<LocationFields> {
  rowVersion: number;
}

const colourValue = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const REQUIRED_ONE: FieldProblem = { path: '$', code: 'REQUIRED', message: 'Required.' };

/** Body of a create. An empty or absent colour means no colour (null). The name is trimmed (S9). */
export function checkBrandCreate(body: unknown): Checked<BrandCreateInput> {
  const r = run(trimName(body), BRAND_CREATE_SCHEMA);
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
  const r = run(trimName(body), BRAND_UPDATE_SCHEMA);
  if (!r.ok) return r;
  const value: BrandUpdateInput = { rowVersion: r.value.row_version as number };
  if ('name' in r.value) value.name = r.value.name as string;
  if ('colour' in r.value) value.colour = colourValue(r.value.colour);
  if (value.name === undefined && !('colour' in value))
    return { ok: false, fields: [REQUIRED_ONE] };
  return { ok: true, value };
}

/** Body of a create of a FS-29 entity: the declared fields only, the name trimmed. */
function checkCreate<T>(body: unknown, schema: ObjectSchema): Checked<T> {
  const r = run(trimName(body), schema);
  if (!r.ok) return r;
  return { ok: true, value: r.value as unknown as T };
}

/**
 * Body of an update of a FS-29 entity: `row_version` and at least one of the declared fields, the name
 * trimmed. The fields sent are copied as they are (the kernel already refused a wrong type or value).
 */
function checkUpdate<T extends { rowVersion: number }>(
  body: unknown,
  schema: ObjectSchema,
): Checked<T> {
  const r = run(trimName(body), schema);
  if (!r.ok) return r;
  const { row_version: rowVersion, ...rest } = r.value;
  if (Object.keys(rest).length === 0) return { ok: false, fields: [REQUIRED_ONE] };
  return { ok: true, value: { rowVersion: rowVersion as number, ...rest } as unknown as T };
}

/** Region (ENT-011): a name only. */
export function checkRegionCreate(body: unknown): Checked<RegionCreateInput> {
  return checkCreate(body, REGION_CREATE_SCHEMA);
}
export function checkRegionUpdate(body: unknown): Checked<RegionUpdateInput> {
  return checkUpdate(body, REGION_UPDATE_SCHEMA);
}

/** Position (ENT-013): name, level (staff or manager), requires_ho_techval (required on create, no default). */
export function checkPositionCreate(body: unknown): Checked<PositionCreateInput> {
  return checkCreate(body, POSITION_CREATE_SCHEMA);
}
export function checkPositionUpdate(body: unknown): Checked<PositionUpdateInput> {
  return checkUpdate(body, POSITION_UPDATE_SCHEMA);
}

/**
 * Plan S1: `validity_months` is required when a certificate is required and empty (null) otherwise. The
 * service applies this to the record as it will be saved (the old record with the changes).
 */
export function stationValidityProblem(
  certificationRequired: boolean,
  validityMonths: number | null,
): FieldProblem | null {
  if (certificationRequired && validityMonths === null)
    return { path: 'validity_months', code: 'REQUIRED', message: 'Required.' };
  if (!certificationRequired && validityMonths !== null)
    return { path: 'validity_months', code: 'VALUE', message: 'Not an allowed value.' };
  return null;
}

/** Station (ENT-014): name, certification_required, validity_months (S1 rule). An absent validity is null. */
export function checkStationCreate(body: unknown): Checked<StationCreateInput> {
  const r = checkCreate<StationCreateInput>(body, STATION_CREATE_SCHEMA);
  if (!r.ok) return r;
  const value = { ...r.value, validity_months: r.value.validity_months ?? null };
  const problem = stationValidityProblem(value.certification_required, value.validity_months);
  if (problem) return { ok: false, fields: [problem] };
  return { ok: true, value };
}
export function checkStationUpdate(body: unknown): Checked<StationUpdateInput> {
  return checkUpdate(body, STATION_UPDATE_SCHEMA);
}

/**
 * Training program (ENT-019): name, training_type (a value of the lookup category `training_type`, which
 * the service checks against an active lookup), duration_days (1 to 3650; plan S2: days), has_post_test.
 */
export function checkProgramCreate(body: unknown): Checked<ProgramCreateInput> {
  return checkCreate(body, PROGRAM_CREATE_SCHEMA);
}
export function checkProgramUpdate(body: unknown): Checked<ProgramUpdateInput> {
  return checkUpdate(body, PROGRAM_UPDATE_SCHEMA);
}

/**
 * Plan S1: the closing date is never before the opening date (both yyyy-mm-dd, so text order is date
 * order). The service applies it to the record as it will be saved (the old record with the changes).
 */
export function locationDatesProblem(
  dateOpened: string | null,
  dateClosed: string | null,
): FieldProblem | null {
  if (dateOpened !== null && dateClosed !== null && dateClosed < dateOpened)
    return { path: 'date_closed', code: 'RANGE', message: 'Out of range.' };
  return null;
}

/**
 * Location (ENT-012): location_type and visit_frequency are lookup values (the service checks them against
 * active lookups), brand_id is required, region_id is a filter only (D005). Absent optional fields are
 * null. `date_closed` is never before `date_opened`.
 */
export function checkLocationCreate(body: unknown): Checked<LocationCreateInput> {
  const r = checkCreate<Partial<LocationFields>>(body, LOCATION_CREATE_SCHEMA);
  if (!r.ok) return r;
  const v = r.value;
  const value: LocationCreateInput = {
    location_type: v.location_type as string,
    name: v.name as string,
    brand_id: v.brand_id as string,
    region_id: v.region_id ?? null,
    date_opened: v.date_opened ?? null,
    date_closed: v.date_closed ?? null,
    visit_frequency: v.visit_frequency ?? null,
    ownership_type: v.ownership_type ?? null,
    address: v.address ?? null,
  };
  const problem = locationDatesProblem(value.date_opened, value.date_closed);
  if (problem) return { ok: false, fields: [problem] };
  return { ok: true, value };
}
export function checkLocationUpdate(body: unknown): Checked<LocationUpdateInput> {
  const r = checkUpdate<LocationUpdateInput>(body, LOCATION_UPDATE_SCHEMA);
  if (!r.ok) return r;
  const v = r.value;
  if ('date_opened' in v && 'date_closed' in v) {
    const problem = locationDatesProblem(v.date_opened ?? null, v.date_closed ?? null);
    if (problem) return { ok: false, fields: [problem] };
  }
  return r;
}

/** Body of a deactivate or a reactivate: `row_version` and an optional `reason` (blank means none). */
export function checkTransition(body: unknown): Checked<TransitionInput> {
  const r = run(body, TRANSITION_SCHEMA);
  if (!r.ok) return r;
  const reason = typeof r.value.reason === 'string' ? r.value.reason.trim() : '';
  return {
    ok: true,
    value: { rowVersion: r.value.row_version as number, reason: reason === '' ? null : reason },
  };
}
export const checkBrandTransition = checkTransition;

/**
 * The status after an action. Deactivate makes an active record inactive; reactivate makes an inactive
 * record active. The same status again is no change (`changed: false`), as for lookups (FS-11): the
 * caller answers with the current record and writes nothing. `label` names the entity in the error text.
 */
export function masterTransition(
  status: MasterStatus,
  action: MasterAction,
  label = 'record',
): { next: MasterStatus; changed: boolean } {
  if (!(MASTER_STATUSES as readonly string[]).includes(status))
    throw new Error(`Unknown ${label} status.`);
  if (action !== 'deactivate' && action !== 'reactivate')
    throw new Error(`Unknown ${label} action.`);
  const next: MasterStatus = action === 'deactivate' ? 'inactive' : 'active';
  return { next, changed: next !== status };
}

export function brandTransition(
  status: BrandStatus,
  action: BrandAction,
): { next: BrandStatus; changed: boolean } {
  return masterTransition(status, action, 'brand');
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
 * Query of a master data list (API-CONTRACT section 6.1, cursor mode): `status` (active, inactive or all;
 * default active), `page_size` (1 to 50; default 50) and `cursor` (the id of the last record already read,
 * matching `idPattern`). Query values arrive as text; a repeated key arrives as a list and is refused.
 */
export function checkListQuery(query: unknown, idPattern: RegExp): Checked<ListQuery> {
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
  let status: ListQuery['status'] = 'active';
  if (q.status !== undefined) {
    if (typeof q.status !== 'string') problem('status', 'TYPE');
    else if (q.status !== 'all' && !(MASTER_STATUSES as readonly string[]).includes(q.status))
      problem('status', 'ENUM');
    else status = q.status as ListQuery['status'];
  }
  let pageSize = LIST_MAX_PAGE_SIZE;
  if (q.page_size !== undefined) {
    if (typeof q.page_size !== 'string' || !/^[0-9]{1,6}$/.test(q.page_size))
      problem('page_size', 'TYPE');
    else {
      const n = Number(q.page_size);
      if (n < 1 || n > LIST_MAX_PAGE_SIZE) problem('page_size', 'RANGE');
      else pageSize = n;
    }
  }
  let after: string | null = null;
  if (q.cursor !== undefined) {
    if (typeof q.cursor !== 'string') problem('cursor', 'TYPE');
    else if (!idPattern.test(q.cursor)) problem('cursor', 'FORMAT');
    else after = q.cursor;
  }
  if (fields.length > 0) return { ok: false, fields };
  return { ok: true, value: { status, pageSize, after } };
}

/** Query of the brand list: `checkListQuery` with the brand id as the cursor. */
export function checkBrandListQuery(query: unknown): Checked<BrandListQuery> {
  return checkListQuery(query, BRAND_ID_PATTERN);
}

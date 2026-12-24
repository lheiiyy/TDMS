// FS-32 (plan T1): the pure rules of the master data importers: the CSV column contract of each kind, the checks of
// one row's text values, and the canonical text of the source rows that the checksum is made from. No I/O, no clock,
// no hashing (the API hashes the canonical text with SHA-256, as it does for `file_sha256`).
import type { FieldProblem } from './envelope.js';
import { MASTER_KINDS, type MasterImportKind, type RowError } from './import-rules.js';
import * as md from './master-data.js';

export interface Contract {
  /** Columns the file must have (checked once at upload). The first is always `legacy_ref`. */
  readonly required: readonly string[];
  /** Columns read when the file has them; a missing column and an empty cell both mean "none". */
  readonly optional: readonly string[];
}

/** The CSV contract of each kind (docs/API-CONTRACT.md, import section). Load order: brand and region before store. */
export const CONTRACTS: Readonly<Record<MasterImportKind, Contract>> = {
  brand: { required: ['legacy_ref', 'code', 'name'], optional: ['colour'] },
  region: { required: ['legacy_ref', 'name'], optional: [] },
  store: {
    required: ['legacy_ref', 'name', 'brand_code', 'location_type'],
    optional: [
      'region_name',
      'date_opened',
      'date_closed',
      'visit_frequency',
      'ownership_type',
      'address',
    ],
  },
  position: { required: ['legacy_ref', 'name', 'level', 'requires_ho_techval'], optional: [] },
  station: {
    required: ['legacy_ref', 'name', 'certification_required'],
    optional: ['validity_months'],
  },
};

/** The load order: a store file needs its brands (and its regions, when it names one) imported first. */
export const LOAD_ORDER: readonly MasterImportKind[] = MASTER_KINDS;

export const isMasterKind = (v: unknown): v is MasterImportKind =>
  typeof v === 'string' && (MASTER_KINDS as readonly string[]).includes(v);

/** All columns of a kind in contract order (required, then optional): the order of the checksum text. */
export const columnsOf = (kind: MasterImportKind): readonly string[] => [
  ...CONTRACTS[kind].required,
  ...CONTRACTS[kind].optional,
];

/** A cell, or null when the column is absent or the cell is blank. Values are trimmed. */
const cell = (raw: Readonly<Record<string, string>>, col: string): string | null => {
  const v = Object.hasOwn(raw, col) ? raw[col]!.trim() : '';
  return v === '' ? null : v;
};

/** `true` or `false` (any case); anything else is not a boolean. */
function bool(v: string | null): boolean | undefined {
  if (v === null) return undefined;
  const t = v.toLowerCase();
  return t === 'true' ? true : t === 'false' ? false : undefined;
}

export interface MasterRowCheck {
  /** The trimmed `legacy_ref` cell, or null when blank. */
  legacyRef: string | null;
  /** Problems by CSV column. Never cell values. */
  errors: RowError[];
  /** The body the owning service's create takes; for a store `brand_id` and `region_id` are filled by the importer. */
  body: Record<string, unknown> | null;
  /** The references a store row makes, to be looked up by the importer. */
  brandCode: string | null;
  regionName: string | null;
}

/** Maps a service field path to the CSV column the person must fix. */
const COLUMN: Readonly<Record<string, string>> = {
  brand_id: 'brand_code',
  region_id: 'region_name',
};

function toErrors(fields: readonly FieldProblem[]): RowError[] {
  return fields.map((f) => ({ field: COLUMN[f.path] ?? f.path.slice(0, 60), code: f.code }));
}

/** Placeholder ids so the kernel can check the rest of a store row before the references are looked up. */
const PLACEHOLDER_BRAND = 'BRD-0001';
const PLACEHOLDER_REGION = 'REG-0001';

/**
 * Checks one row's raw text values by the same shared rules the owning service uses (so a row the importer
 * accepts is a row the service accepts). It reads no database: whether a brand code, a lookup value or a name
 * exists is the importer's check.
 */
export function checkMasterRow(
  kind: MasterImportKind,
  raw: Readonly<Record<string, string>>,
): MasterRowCheck {
  const legacyRef = cell(raw, 'legacy_ref');
  const errors: RowError[] = [];
  const out: MasterRowCheck = { legacyRef, errors, body: null, brandCode: null, regionName: null };
  const name = cell(raw, 'name');
  let body: Record<string, unknown>;
  let result: md.Checked<unknown>;
  switch (kind) {
    case 'brand':
      body = {
        code: cell(raw, 'code') ?? undefined,
        name: name ?? undefined,
        colour: cell(raw, 'colour'),
      };
      result = md.checkBrandCreate(body);
      break;
    case 'region':
      body = { name: name ?? undefined };
      result = md.checkRegionCreate(body);
      break;
    case 'position': {
      const flag = bool(cell(raw, 'requires_ho_techval'));
      body = {
        name: name ?? undefined,
        level: cell(raw, 'level') ?? undefined,
        requires_ho_techval: flag,
      };
      result = md.checkPositionCreate(body);
      if (cell(raw, 'requires_ho_techval') !== null && flag === undefined)
        errors.push({ field: 'requires_ho_techval', code: 'VALUE' });
      break;
    }
    case 'station': {
      const certRaw = cell(raw, 'certification_required');
      const cert = bool(certRaw);
      const monthsRaw = cell(raw, 'validity_months');
      const months =
        monthsRaw !== null && /^[0-9]{1,4}$/.test(monthsRaw) ? Number(monthsRaw) : null;
      body = { name: name ?? undefined, certification_required: cert, validity_months: months };
      result = md.checkStationCreate(body);
      if (certRaw !== null && cert === undefined)
        errors.push({ field: 'certification_required', code: 'VALUE' });
      if (monthsRaw !== null && months === null)
        errors.push({ field: 'validity_months', code: 'VALUE' });
      break;
    }
    case 'store': {
      out.brandCode = cell(raw, 'brand_code');
      out.regionName = cell(raw, 'region_name');
      body = {
        name: name ?? undefined,
        location_type: cell(raw, 'location_type') ?? undefined,
        brand_id: PLACEHOLDER_BRAND,
        region_id: out.regionName === null ? null : PLACEHOLDER_REGION,
        date_opened: cell(raw, 'date_opened'),
        date_closed: cell(raw, 'date_closed'),
        visit_frequency: cell(raw, 'visit_frequency'),
        ownership_type: cell(raw, 'ownership_type'),
        address: cell(raw, 'address'),
      };
      result = md.checkLocationCreate(body);
      if (out.brandCode === null) errors.push({ field: 'brand_code', code: 'REQUIRED' });
      break;
    }
  }
  if (!result.ok) errors.push(...toErrors(result.fields));
  else out.body = result.value as Record<string, unknown>;
  // One problem per column (the first found), in column order, so a row's list is stable.
  const seen = new Set<string>();
  out.errors = errors.filter((e) => {
    if (seen.has(e.field)) return false;
    seen.add(e.field);
    return true;
  });
  if (out.errors.length > 0) out.body = null;
  return out;
}

/** The unit separator between cells (`parseCsv` rejects it in a file) and the line feed between rows of the canonical text (a quoted cell may hold a line feed, which the digest keeps as it is). */
const CELL_SEP = '\u001f';

/**
 * S4 (A): the canonical text of the source rows: for each row the values of the contract's columns in contract
 * order, trimmed (a missing column is empty), joined by U+001F; the rows sorted by the trimmed `legacy_ref` (then
 * by the text itself) and joined by a line feed. It does not depend on the file's column order, quoting, line
 * endings or row order. The API hashes it with SHA-256.
 */
export function canonicalRowsText(
  kind: MasterImportKind,
  rows: readonly Readonly<Record<string, string>>[],
): string {
  const cols = columnsOf(kind);
  const lines = rows.map((raw) => ({
    ref: (Object.hasOwn(raw, 'legacy_ref') ? raw.legacy_ref! : '').trim(),
    text: cols.map((c) => (Object.hasOwn(raw, c) ? raw[c]!.trim() : '')).join(CELL_SEP),
  }));
  lines.sort((a, b) =>
    a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : a.text < b.text ? -1 : a.text > b.text ? 1 : 0,
  );
  return lines.map((l) => l.text).join('\n');
}

// ID kernel (FS-07, DATA-MODEL §2 and §8). Pure: no Date, no clock, no I/O. Counters and locking (id_counters) belong to the repository layer later.
// The year always comes from a yyyy-mm-dd date argument, never a constant. A number that does not fit the width raises VALIDATION (FS-06 errors).
import { isValidDate } from './dates.js';
import { validation, type AppError } from './errors.js';

/** `none`: PREFIX-nnnn; `full`: PREFIX-yyyy-nnnn; `short`: PREFIX-yy-nnnn (TEMP). */
export type YearMode = 'none' | 'full' | 'short';
/**
 * `stated`: the width is written in DATA-MODEL §2 (or the Handover); `decided on #55`: chosen on issue #55 (copy into §2 at FS-08);
 * `decided on #81`: a prefix added by FS-12 (bundle versions, Leo's schema OK on issue #81).
 */
export type WidthSource = 'stated' | 'decided on #55' | 'decided on #81';

export interface IdFormat {
  readonly prefix: string;
  readonly year: YearMode;
  readonly width: number;
  readonly source: WidthSource;
}

export interface ParsedId {
  entity: string;
  year: number | null;
  number: number;
}

const row = (prefix: string, year: YearMode, width: number, source: WidthSource): IdFormat =>
  Object.freeze({ prefix, year, width, source });

/** The one table of every ID format. Prefix-only entities in §2 and the † prefixes take the widths decided on #55. */
export const registry: readonly IdFormat[] = Object.freeze([
  row('PER', 'none', 6, 'stated'),
  row('EMP', 'none', 6, 'stated'),
  row('FIL', 'none', 6, 'stated'),
  row('RST', 'none', 6, 'stated'),
  row('AUD', 'none', 6, 'stated'),
  row('USR', 'none', 4, 'stated'),
  row('LOC', 'none', 4, 'stated'),
  row('DLG', 'none', 4, 'stated'),
  row('BAT', 'full', 4, 'stated'),
  row('TRN', 'full', 4, 'stated'),
  row('TLE', 'full', 4, 'stated'),
  row('CAP', 'full', 4, 'stated'),
  row('SES', 'full', 4, 'stated'),
  row('ASM', 'full', 6, 'stated'),
  row('TST', 'full', 6, 'stated'),
  row('CRT', 'full', 6, 'stated'),
  row('VAL', 'full', 6, 'stated'),
  row('VIS', 'full', 6, 'stated'),
  row('TEMP', 'short', 4, 'stated'),
  row('UNF', 'full', 4, 'decided on #55'),
  row('MEM', 'full', 4, 'decided on #55'),
  row('HIS', 'none', 8, 'decided on #55'),
  row('BRD', 'none', 4, 'decided on #55'),
  row('REG', 'none', 4, 'decided on #55'),
  row('POS', 'none', 4, 'decided on #55'),
  row('STN', 'none', 4, 'decided on #55'),
  row('PRG', 'none', 4, 'decided on #55'),
  row('LKP', 'none', 4, 'decided on #55'),
  row('CMP', 'none', 4, 'decided on #55'),
  row('AIL', 'none', 6, 'decided on #55'),
  row('APR', 'none', 6, 'decided on #55'),
  row('ASG', 'none', 6, 'decided on #55'),
  row('CCA', 'none', 6, 'decided on #55'),
  row('CFB', 'none', 6, 'decided on #55'),
  row('CFP', 'none', 6, 'decided on #55'),
  row('COF', 'none', 6, 'decided on #55'),
  row('CSR', 'none', 6, 'decided on #55'),
  row('EML', 'none', 6, 'decided on #55'),
  row('ETI', 'none', 6, 'decided on #55'),
  row('ETK', 'none', 6, 'decided on #55'),
  row('FAQ', 'none', 6, 'decided on #55'),
  row('HOL', 'none', 6, 'decided on #55'),
  row('IMP', 'none', 6, 'decided on #55'),
  row('IMR', 'none', 6, 'decided on #55'),
  row('KRA', 'none', 6, 'decided on #55'),
  row('KTG', 'none', 6, 'decided on #55'),
  row('LMQ', 'none', 6, 'decided on #55'),
  row('MCL', 'none', 6, 'decided on #55'),
  row('MSN', 'none', 6, 'decided on #55'),
  row('MTP', 'none', 6, 'decided on #55'),
  row('NTF', 'none', 6, 'decided on #55'),
  row('PAL', 'none', 6, 'decided on #55'),
  row('PLN', 'none', 6, 'decided on #55'),
  row('RAQ', 'none', 6, 'decided on #55'),
  row('RCB', 'none', 6, 'decided on #55'),
  row('RCT', 'none', 6, 'decided on #55'),
  row('RES', 'none', 6, 'decided on #55'),
  row('RPM', 'none', 6, 'decided on #55'),
  row('SAT', 'none', 6, 'decided on #55'),
  row('SBM', 'none', 6, 'decided on #81'),
  row('SBV', 'none', 6, 'decided on #81'),
  row('SCM', 'none', 6, 'decided on #55'),
  row('SET', 'none', 6, 'decided on #55'),
  row('SFA', 'none', 6, 'decided on #55'),
  row('SPB', 'none', 6, 'decided on #55'),
  row('SPL', 'none', 6, 'decided on #55'),
  row('TAT', 'none', 6, 'decided on #55'),
  row('TDU', 'none', 6, 'decided on #55'),
  row('TLO', 'none', 6, 'decided on #55'),
  row('TLX', 'none', 6, 'decided on #55'),
  row('UBR', 'none', 6, 'decided on #55'),
  row('ULC', 'none', 6, 'decided on #55'),
  row('VFT', 'none', 6, 'decided on #55'),
  row('VOF', 'none', 6, 'decided on #55'),
]);

const BY_PREFIX: ReadonlyMap<string, IdFormat> = new Map(registry.map((e) => [e.prefix, e]));

export function find(prefix: string): IdFormat | undefined {
  return BY_PREFIX.get(prefix);
}

function fail(message: string, field: string): AppError {
  return validation({ [field]: message }, message);
}

function yearOf(date: string): number {
  return Number(date.slice(0, 4));
}

/** Builds an ID. `date` (yyyy-mm-dd) is required for a format with a year and ignored otherwise. */
export function format(prefix: string, number: number, date?: string): string {
  const f = BY_PREFIX.get(prefix);
  if (!f) throw fail('Unknown ID prefix.', 'prefix');
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 1)
    throw fail('The counter must be a whole number of 1 or more.', 'number');
  if (number >= 10 ** f.width)
    throw fail(
      'The counter ' + number + ' does not fit the ' + f.width + '-digit width of ' + prefix + '.',
      'number',
    );
  const digits = String(number).padStart(f.width, '0');
  if (f.year === 'none') return prefix + '-' + digits;
  if (typeof date !== 'string' || !isValidDate(date))
    throw fail('A valid date (yyyy-mm-dd) is required for ' + prefix + '.', 'date');
  const y = yearOf(date);
  const yy = f.year === 'short' ? String(y % 100).padStart(2, '0') : String(y).padStart(4, '0');
  return prefix + '-' + yy + '-' + digits;
}

/** Reads an ID back. Strict: exact prefix, exact year form, exact width, digits only, counter of 1 or more. A short year reads as 20yy. */
export function parse(id: string): ParsedId {
  const m = typeof id === 'string' ? /^([A-Z]+)-(\d+)(?:-(\d+))?$/.exec(id) : null;
  const f = m ? BY_PREFIX.get(m[1]!) : undefined;
  if (!m || !f) throw fail('Not a valid ID.', 'id');
  const yearPart = m[3] === undefined ? undefined : m[2]!;
  const digits = m[3] === undefined ? m[2]! : m[3];
  const yearLen = f.year === 'full' ? 4 : 2;
  if (
    f.year === 'none'
      ? yearPart !== undefined
      : yearPart === undefined || yearPart.length !== yearLen
  )
    throw fail('Not a valid ID.', 'id');
  if (digits.length !== f.width) throw fail('Not a valid ID.', 'id');
  const number = Number(digits);
  if (number < 1) throw fail('Not a valid ID.', 'id');
  let year: number | null = null;
  if (yearPart !== undefined) {
    year = f.year === 'short' ? 2000 + Number(yearPart) : Number(yearPart);
    if (year < 1) throw fail('Not a valid ID.', 'id');
  }
  return { entity: f.prefix, year, number };
}

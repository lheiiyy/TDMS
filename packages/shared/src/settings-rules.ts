// Settings rules (FS-10 PR 2, CONFIGURATION R2). Pure: "today" is an argument, never read here.
import { isValidDate } from './dates.js';

/** A field problem in the {path, code, message} shape of the validation kernel. */
export interface FieldProblem {
  path: string;
  code: string;
  message: string;
}

/**
 * A version cannot be backdated: effective_from earlier than today is refused; today and later are
 * allowed. Returns the problems found (empty when the date is acceptable). Dates are yyyy-mm-dd, so
 * a plain string comparison is a calendar comparison.
 */
export function checkNotBackdated(effectiveFrom: unknown, today: string): FieldProblem[] {
  if (typeof effectiveFrom !== 'string' || !isValidDate(effectiveFrom))
    return [{ path: 'effective_from', code: 'FORMAT', message: 'Must be a date as yyyy-mm-dd.' }];
  if (effectiveFrom < today)
    return [
      { path: 'effective_from', code: 'BACKDATED', message: 'Must be today or a later date.' },
    ];
  return [];
}

/**
 * A new version must start after the current head's date, or the chain would sort out of order
 * (the head would stay the old row). Equal or earlier is refused as NOT_AFTER_CURRENT. The head
 * date is an argument; a first version (no head) is always acceptable here.
 */
export function checkAfterCurrent(
  effectiveFrom: string,
  headEffectiveFrom: string | null | undefined,
): FieldProblem[] {
  if (headEffectiveFrom && effectiveFrom <= headEffectiveFrom)
    return [
      {
        path: 'effective_from',
        code: 'NOT_AFTER_CURRENT',
        message: 'Must be later than the effective date of the current version.',
      },
    ];
  return [];
}

/**
 * A group declared as "must total 100" (weights, CONFIGURATION) is checked as one whole: every value
 * must be a whole number from 0 to 100 written in digits, and together they must sum to exactly 100.
 * `values` is the full group keyed by setting key. Returns the problems found (empty when valid).
 */
export function checkGroupTotal(values: Readonly<Record<string, unknown>>): FieldProblem[] {
  const problems: FieldProblem[] = [];
  let sum = 0;
  for (const [key, v] of Object.entries(values)) {
    if (typeof v !== 'string' || !/^\d{1,3}$/.test(v) || Number(v) > 100) {
      problems.push({
        path: `items.${key}`,
        code: 'NOT_WHOLE_NUMBER',
        message: 'Must be a whole number from 0 to 100.',
      });
    } else sum += Number(v);
  }
  if (Object.keys(values).length === 0)
    problems.push({ path: 'items', code: 'EMPTY', message: 'A group needs at least one value.' });
  else if (problems.length === 0 && sum !== 100)
    problems.push({
      path: 'items',
      code: 'GROUP_TOTAL',
      message: `The group must total 100 (it totals ${String(sum)}).`,
    });
  return problems;
}

/** The documented default of CFG-108 (CONFIGURATION §1.2): Monday to Friday, as the stored JSON text. */
export const WORKING_WEEKDAYS_DEFAULT = '[1,2,3,4,5]';

/**
 * CFG-108 working weekdays (CONFIGURATION §1.2): the stored value is the JSON text of a list with
 * 1 to 7 entries, each a whole number from 1 (Monday) to 7 (Sunday), with no repeats. Returns the
 * problems found (empty when the value is valid). Pure: no setting and no clock is read here.
 */
export function workingWeekdaysRule(value: unknown): FieldProblem[] {
  let list: unknown;
  try {
    list = typeof value === 'string' ? JSON.parse(value) : undefined;
  } catch {
    list = undefined;
  }
  if (!Array.isArray(list))
    return [
      {
        path: 'value',
        code: 'FORMAT',
        message: 'Must be a list of weekdays, for example [1,2,3,4,5].',
      },
    ];
  if (list.length < 1 || list.length > 7)
    return [{ path: 'value', code: 'LENGTH', message: 'Must have 1 to 7 weekdays.' }];
  const problems: FieldProblem[] = [];
  const seen = new Set<number>();
  list.forEach((w: unknown, i) => {
    if (typeof w !== 'number' || !Number.isInteger(w) || w < 1 || w > 7)
      problems.push({
        path: `value.${String(i)}`,
        code: 'RANGE',
        message: 'A weekday must be a whole number from 1 (Monday) to 7 (Sunday).',
      });
    else if (seen.has(w))
      problems.push({
        path: `value.${String(i)}`,
        code: 'REPEATED',
        message: 'A weekday must not be repeated.',
      });
    else seen.add(w);
  });
  return problems;
}

/**
 * The weekday list of a stored CFG-108 value, or null when the value breaks `workingWeekdaysRule`
 * (the caller reports it; nothing is guessed).
 */
export function parseWorkingWeekdays(value: unknown): number[] | null {
  if (workingWeekdaysRule(value).length > 0) return null;
  return JSON.parse(value as string) as number[];
}

/**
 * CFG-001, CFG-002 and CFG-003 (idle minutes, wrong passwords before pause, pause minutes): the stored
 * text is a whole number of 1 or more. The CFG-001 range 5 to 240 is "not approved" in CONFIGURATION,
 * so it is not enforced here (Leo, issue #103, decision 5). Returns the problems found.
 */
export function positiveIntegerRule(value: unknown): FieldProblem[] {
  if (typeof value !== 'string' || !/^[0-9]+$/.test(value) || Number(value) < 1)
    return [{ path: 'value', code: 'FORMAT', message: 'Must be a whole number of 1 or more.' }];
  return [];
}

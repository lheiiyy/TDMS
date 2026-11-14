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

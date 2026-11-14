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

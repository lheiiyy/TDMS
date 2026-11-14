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

// FS-40-SETTINGSEED: the edit and set-value form of the Settings screen. Pure helpers; no I/O.
import type { ApiError } from '../auth/client';
import type { SettingDetail, SettingRow } from './client';
import { REASON_MAX, type FormProblems } from './userForms';

export interface SettingFormValues {
  readonly value: string;
  readonly effective_from: string;
  readonly reason: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The day after a yyyy-mm-dd date. */
function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** The newest version, which may start in the future: the one a new version must supersede. History is newest first. */
export function settingHead(detail: SettingDetail): SettingRow | null {
  return detail.history[0] ?? null;
}

/** The newest version when it is saved but not in force yet, or null. */
export function pendingVersion(detail: SettingDetail): SettingRow | null {
  const head = settingHead(detail);
  return head === null || head.id === detail.in_force?.id ? null : head;
}

/** The entries the form opens with: the newest value and the first date the server accepts after it. */
export function initialSettingValues(detail: SettingDetail, today: string): SettingFormValues {
  const head = settingHead(detail);
  return {
    value: head?.value ?? '',
    effective_from: defaultEffectiveFrom(today, head?.effective_from ?? null),
    reason: '',
  };
}

/** Today, or the day after the newest version when that version starts today or later (a new version must be later). */
export function defaultEffectiveFrom(today: string, headDate: string | null): string {
  return headDate !== null && headDate >= today ? nextDay(headDate) : today;
}

export function checkSettingForm(values: SettingFormValues): FormProblems {
  const out: Record<string, string> = {};
  if (values.value.trim() === '') out.value = 'Enter a value.';
  if (!DATE.test(values.effective_from) || Number.isNaN(Date.parse(values.effective_from)))
    out.effective_from = 'Enter a date as yyyy-mm-dd.';
  if (values.reason.trim().length > REASON_MAX)
    out.reason = `Use at most ${REASON_MAX} characters.`;
  return out;
}

/** The request body of `PUT /settings/:key`: only the four fields the route reads. */
export function settingBody(
  values: SettingFormValues,
  supersedesId: string | null,
): Record<string, string | null> {
  const reason = values.reason.trim();
  return {
    value: values.value.trim(),
    effective_from: values.effective_from,
    supersedes_id: supersedesId,
    ...(reason === '' ? {} : { reason }),
  };
}

const FIELDS = ['value', 'effective_from', 'reason'] as const;

/** Field messages of a VALIDATION error, from the code only. */
export function settingServerProblems(error: ApiError): FormProblems {
  const out: Record<string, string> = {};
  for (const f of error.fields ?? []) {
    if (!(FIELDS as readonly string[]).includes(f.path)) continue;
    out[f.path] =
      f.path === 'effective_from'
        ? 'The date must be today or later, and later than the date of the latest saved value.'
        : f.path === 'value'
          ? 'This value is not valid for this setting.'
          : 'Check this entry.';
  }
  return out;
}

export const SETTING_CONFLICT_TEXT =
  'This setting was changed by someone else. Reload to see the latest value, then try again.';

/** The text of a failed save, from the code only. */
export function settingFailureText(error: ApiError): string {
  switch (error.code) {
    case 'CONFLICT':
      return SETTING_CONFLICT_TEXT;
    case 'FORBIDDEN':
      return 'You are not allowed to change settings. Ask a System Admin if you think you should be.';
    case 'VALIDATION':
      return 'Check the highlighted entries and try again.';
    case 'NETWORK':
    case 'TIMEOUT':
    case 'BAD_RESPONSE':
      return 'The server could not be reached. Try again in a moment.';
    default:
      return 'Something went wrong. Try again.';
  }
}

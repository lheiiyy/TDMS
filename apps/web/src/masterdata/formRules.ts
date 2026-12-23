// FS-30: the form rules of the master data pattern. Pure: no I/O, no clock. The API (the shared
// rules) is the authority; these checks only save a round trip and place the message by the field.
import type { ApiError } from '../auth/client';
import type { BodyValue, EntityConfig, FieldDef, FormErrors, FormValues, MasterRow } from './types';

export const NOTHING_CHANGED = 'Change at least one entry before you save.';
export const REQUIRED_TEXT = 'Enter a value.';
const NO_CONTROL = /^[^\u0000-\u001f\u007f]*$/;

/** The text of a field problem, from the code only (never the server's own message). */
export function messageForField(code: string): string {
  switch (code) {
    case 'REQUIRED':
      return REQUIRED_TEXT;
    case 'VALUE':
      return 'This value is already in use.';
    case 'LENGTH':
      return 'This entry is too long or too short.';
    case 'FORMAT':
      return 'This entry is not in the expected format.';
    default:
      return 'This entry is not valid.';
  }
}

/** The editable fields for a mode: on edit a permanent field (a code) is left out. */
export function fieldsFor(config: EntityConfig, mode: 'create' | 'edit'): readonly FieldDef[] {
  return config.fields.filter((field) => mode === 'create' || field.createOnly !== true);
}

/** The form values of an existing record (edit), or empty values (create). */
export function initialValues(config: EntityConfig, row?: MasterRow): FormValues {
  const out: Record<string, string> = {};
  for (const field of config.fields) {
    out[field.name] = row === undefined ? defaultText(field) : rowText(field, row[field.name]);
  }
  return out;
}

/** A new record starts with a yes/no field on "No" and every other field empty. */
function defaultText(field: FieldDef): string {
  return field.kind === 'bool' ? 'false' : '';
}

/** The text of a stored value as the form shows it: a number, a yes/no or text; none is empty. */
export function rowText(field: FieldDef, value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return defaultText(field);
}

function clean(field: FieldDef, raw: string | undefined): string {
  const text = (raw ?? '').trim();
  return field.upper === true ? text.toUpperCase() : text;
}

/** Checks the typed values of the fields a mode shows. Returns the messages by field name. */
export function checkValues(
  config: EntityConfig,
  mode: 'create' | 'edit',
  values: FormValues,
): FormErrors {
  const out: Record<string, string> = {};
  for (const field of fieldsFor(config, mode)) {
    const text = clean(field, values[field.name]);
    if (text === '') {
      if (field.required) out[field.name] = REQUIRED_TEXT;
      continue;
    }
    const problem = fieldProblem(field, text);
    if (problem !== undefined) out[field.name] = problem;
  }
  if (Object.keys(out).length === 0 && config.crossCheck) {
    const shown = new Set(fieldsFor(config, mode).map((f) => f.name));
    for (const [name, message] of Object.entries(config.crossCheck(values)))
      if (shown.has(name) || name === '$') out[name] = message;
  }
  return out;
}

function fieldProblem(field: FieldDef, text: string): string | undefined {
  if (field.kind === 'int') {
    const min = field.min ?? 0;
    const max = field.maxValue ?? Number.MAX_SAFE_INTEGER;
    if (!/^[0-9]{1,6}$/.test(text) || Number(text) < min || Number(text) > max)
      return `Enter a whole number from ${String(min)} to ${String(max)}.`;
    return undefined;
  }
  if (field.kind === 'date') {
    return DATE_TEXT.test(text) && validDate(text)
      ? undefined
      : 'Enter a date as year-month-day, for example 2026-12-31.';
  }
  if (field.kind === 'bool')
    return text === 'true' || text === 'false' ? undefined : 'Choose Yes or No.';
  if (field.kind === 'select') return undefined; // the choices are the list; the API checks the value
  if (text.length > field.max) return `Use at most ${String(field.max)} characters.`;
  if (!NO_CONTROL.test(text)) return 'Remove the special characters.';
  if (field.pattern && !field.pattern.test(text))
    return field.patternMessage ?? 'This entry is not in the expected format.';
  return undefined;
}

const DATE_TEXT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
function validDate(text: string): boolean {
  const [y, m, d] = text.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** The typed value of an entry for the API body: a number, a yes/no, or text. Empty text is the caller's case. */
function toApi(field: FieldDef, text: string): BodyValue {
  if (field.kind === 'int') return Number(text);
  if (field.kind === 'bool') return text === 'true';
  return text;
}

/** The body of a create: every field, trimmed; an empty optional field is left out. */
export function createBody(config: EntityConfig, values: FormValues): Record<string, BodyValue> {
  const body: Record<string, BodyValue> = {};
  for (const field of fieldsFor(config, 'create')) {
    const text = clean(field, values[field.name]);
    if (text !== '') body[field.name] = toApi(field, text);
    else if (field.required) body[field.name] = text;
  }
  return body;
}

/**
 * The body of an edit: `row_version` and only the fields that changed. A cleared optional field is
 * sent as null when the field is nullable, otherwise as an empty text (the API reads it as "none"). Returns undefined when nothing changed.
 */
export function editBody(
  config: EntityConfig,
  row: MasterRow,
  values: FormValues,
): Record<string, BodyValue> | undefined {
  const body: Record<string, BodyValue> = { row_version: row.row_version };
  let changed = false;
  for (const field of fieldsFor(config, 'edit')) {
    const text = clean(field, values[field.name]);
    const before = rowText(field, row[field.name]);
    if (text !== before) {
      body[field.name] = text === '' && field.nullable === true ? null : toApi(field, text);
      changed = true;
    }
  }
  return changed ? body : undefined;
}

/**
 * Places the field problems of a VALIDATION error by the field. A problem whose path is not a form
 * field goes to the form message (key `$`). Pure.
 */
export function serverFieldErrors(config: EntityConfig, error: ApiError): FormErrors {
  const names = new Set(config.fields.map((field) => field.name));
  if (config.deactivateReason === true) names.add('reason');
  const out: Record<string, string> = {};
  for (const problem of error.fields ?? []) {
    const key = names.has(problem.path) ? problem.path : '$';
    out[key] ??= messageForField(problem.code);
  }
  return out;
}

/** The reason of a deactivation (WF-011): required, trimmed, at most 500 characters. Returns a message or undefined. */
export function reasonProblem(reason: string): string | undefined {
  const text = reason.trim();
  if (text === '') return 'Enter the reason.';
  if (text.length > 500) return 'Use at most 500 characters.';
  if (!NO_CONTROL.test(text)) return 'Remove the special characters.';
  return undefined;
}

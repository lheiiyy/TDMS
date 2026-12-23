// FS-30: the form rules of the master data pattern. Pure: no I/O, no clock. The API (the shared
// rules) is the authority; these checks only save a round trip and place the message by the field.
import type { ApiError } from '../auth/client';
import type { EntityConfig, FieldDef, FormErrors, FormValues, MasterRow } from './types';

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
    const value = row?.[field.name];
    out[field.name] = typeof value === 'string' ? value : '';
  }
  return out;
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
    if (text.length > field.max) out[field.name] = `Use at most ${String(field.max)} characters.`;
    else if (!NO_CONTROL.test(text)) out[field.name] = 'Remove the special characters.';
    else if (field.pattern && !field.pattern.test(text))
      out[field.name] = field.patternMessage ?? 'This entry is not in the expected format.';
  }
  return out;
}

/** The body of a create: every field, trimmed; an empty optional field is left out. */
export function createBody(config: EntityConfig, values: FormValues): Record<string, string> {
  const body: Record<string, string> = {};
  for (const field of fieldsFor(config, 'create')) {
    const text = clean(field, values[field.name]);
    if (text !== '' || field.required) body[field.name] = text;
  }
  return body;
}

/**
 * The body of an edit: `row_version` and only the fields that changed. A cleared optional field is
 * sent as an empty text (the API reads it as "none"). Returns undefined when nothing changed.
 */
export function editBody(
  config: EntityConfig,
  row: MasterRow,
  values: FormValues,
): Record<string, string | number> | undefined {
  const body: Record<string, string | number> = { row_version: row.row_version };
  let changed = false;
  for (const field of fieldsFor(config, 'edit')) {
    const text = clean(field, values[field.name]);
    const before = typeof row[field.name] === 'string' ? (row[field.name] as string) : '';
    if (text !== before) {
      body[field.name] = text;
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
  const out: Record<string, string> = {};
  for (const problem of error.fields ?? []) {
    const key = names.has(problem.path) ? problem.path : '$';
    out[key] ??= messageForField(problem.code);
  }
  return out;
}

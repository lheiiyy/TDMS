import type { ApiError } from '../auth/client';
import { messageForError } from '../auth/errors';
import { DENIED_TEXT } from '../admin/ScreenFrame';

export const BLOCKED_TEXT =
  'You uploaded or submitted this import, so another person must verify, commit or reject it.';

/** The text of a failed action: a conflict asks for a reload, a blocked rule is named, a denial uses the fixed denied text. */
export function actionErrorText(error: ApiError): string {
  if (error.status === 403 || error.code === 'FORBIDDEN') return DENIED_TEXT;
  if (error.code === 'BLOCKED_BY_RULE') return BLOCKED_TEXT;
  if (error.code === 'VALIDATION' || error.status === 422) {
    const columns = (error.fields ?? [])
      .filter((f) => f.path.startsWith('csv.'))
      .map((f) => f.path.slice('csv.'.length));
    if (error.fields?.some((f) => f.path === 'kind'))
      return 'No importer is installed for this kind. Choose another kind.';
    if (error.fields?.some((f) => f.path === 'csv' && f.code === 'LENGTH'))
      return 'The file has too many rows or is too long. Split it into smaller files and choose a file again.';
    if (error.fields?.some((f) => f.path === 'csv'))
      return 'The file could not be read as CSV. Check the file and choose it again.';
    if (columns.length > 0)
      return `The file is missing ${columns.length === 1 ? 'this column' : 'these columns'}: ${columns.join(', ')}. Add ${columns.length === 1 ? 'it' : 'them'} and choose the file again.`;
  }
  if (error.status === 409 || error.code === 'CONFLICT')
    return 'This import changed while you were working. Reload it and try again.';
  return messageForError(error);
}

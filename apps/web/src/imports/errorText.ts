import type { ApiError } from '../auth/client';
import { messageForError } from '../auth/errors';
import { DENIED_TEXT } from '../admin/ScreenFrame';

/** The text of a failed action: a conflict asks for a reload, a denial uses the fixed denied text. */
export function actionErrorText(error: ApiError): string {
  if (error.status === 403 || error.code === 'FORBIDDEN') return DENIED_TEXT;
  if (error.status === 409 || error.code === 'CONFLICT')
    return 'This import changed while you were working. Reload it and try again.';
  return messageForError(error);
}

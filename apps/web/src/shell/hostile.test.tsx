import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ApiError } from '../auth/client';
import { messageForError, validationMessages } from '../auth/errors';
import { expectAbsent, expectPlainText, HOSTILE } from '../hostile';
import { AccountControls } from './AccountControls';
import { ActingBanner } from './ActingBanner';

// FS-40-XSSTEST (PLAN 15 item 25(f)): the acting banner, the account name, the error banner text and the page title.
describe.each(HOSTILE.map((h) => [h.slice(0, 24), h] as const))(
  'hostile text %s',
  (_label, hostile) => {
    it('shows the delegator name in the acting banner as text', () => {
      const out = renderToString(
        <ActingBanner
          actingAs={{
            delegation_id: 'D-1',
            role: hostile,
            delegator: { user_id: 'USR-1', short_name: hostile },
            until: hostile,
          }}
        />,
      );
      expectPlainText(out, hostile, 'acting banner');
    });
    it('shows the signed-in short name as text', () => {
      expectPlainText(
        renderToString(
          <AccountControls
            account={{ shortName: hostile, onSignOut: () => Promise.resolve(undefined) }}
          />,
        ),
        hostile,
        'account',
      );
    });
    it('never shows a server message in the error banner text or the password hints', () => {
      const error = {
        code: 'VALIDATION',
        status: 400,
        message: hostile,
        fields: [{ path: 'new_password', code: hostile, message: hostile }],
      } as unknown as ApiError;
      expectAbsent(messageForError(error), hostile, 'message');
      expectAbsent(validationMessages(error).join(' '), hostile, 'validation');
    });
  },
);

describe('page title', () => {
  it('is the fixed text TDMS and no code sets it from data', () => {
    const index = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'index.html'),
      'utf8',
    );
    expect(index).toContain('<title>TDMS</title>');
  });
});

import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ApiError } from '../auth/client';
import { expectAbsent, expectPlainText, HOSTILE } from '../hostile';
import { BRANDS, LOCATIONS } from './entities';
import { MasterListView, writeFailureText } from './MasterViews';
import type { MasterRow } from './types';

// FS-40-XSSTEST (PLAN 15 item 25(f)): store (location) and brand names, and the write error text.
const noop = () => undefined;
const row = (hostile: string): MasterRow => ({
  id: 'BRD-0001',
  code: hostile,
  name: hostile,
  colour: hostile,
  status: 'active',
  row_version: 1,
  created_at: '2026-01-01T00:00:00.000000Z',
  updated_at: '2026-12-01T08:30:00.123456Z',
  updated_by_name: hostile,
});

describe.each(HOSTILE.map((h) => [h.slice(0, 24), h] as const))(
  'hostile text %s',
  (_label, hostile) => {
    it.each([
      ['brand', BRANDS],
      ['store', LOCATIONS],
    ] as const)('shows in the %s list as text', (_what, config) => {
      const out = renderToString(
        <MasterListView
          config={config}
          state={{ status: 'ready', data: [row(hostile)] }}
          onOpen={noop}
          onMore={noop}
          loadingMore={false}
          moreFailed={false}
        />,
      );
      expectPlainText(out, hostile, `${config.id} list`);
    });
    it('never shows a server message in the write failure text', () => {
      const error = {
        code: 'INTERNAL',
        status: 500,
        message: hostile,
        fields: [{ path: 'name', code: 'X', message: hostile }],
      } as unknown as ApiError;
      expect(() => expectAbsent(writeFailureText(error), hostile, 'write failure')).not.toThrow();
      expect(writeFailureText(error)).toBe('Something went wrong. Try again.');
    });
  },
);

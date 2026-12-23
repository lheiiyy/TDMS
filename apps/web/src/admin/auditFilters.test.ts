import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkAuditListQuery } from '../../../../packages/shared/src/admin-edit-rules';
import { ORG_UTC_OFFSET_MINUTES as SHARED_OFFSET } from '../../../../packages/shared/src/jobs';
import {
  auditErrorsFromApi,
  auditQuery,
  orgDayBounds,
  ORG_UTC_OFFSET_MINUTES,
  RANGE_TEXT,
} from './auditFilters';
import { adminApi, type AuditFilters } from './client';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** The query `GET /audit` really receives for these typed filters. */
async function sentQuery(typed: AuditFilters): Promise<Record<string, string>> {
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000');
  let url = '';
  vi.stubGlobal('fetch', (input: string) => {
    url = input;
    return Promise.resolve(new Response(JSON.stringify({ ok: true, data: [], meta: {} })));
  });
  await adminApi.audit(auditQuery(typed).query);
  return Object.fromEntries(new URL(url).searchParams);
}

describe('audit filter dates', () => {
  it('uses the shared organisation offset', () => {
    expect(ORG_UTC_OFFSET_MINUTES).toBe(SHARED_OFFSET);
  });

  it('turns a day into its first and last millisecond in UTC', () => {
    expect(orgDayBounds('2026-12-01')).toEqual({
      start: '2026-11-30T16:00:00.000Z',
      end: '2026-12-01T15:59:59.999Z',
    });
  });

  it('refuses text that is not a real date', () => {
    for (const bad of ['2026-02-30', '2026-13-01', '1/12/2026', '2026-12-1', '0001-01-01', 'x']) {
      expect(orgDayBounds(bad)).toBeUndefined();
    }
  });

  it('sends a query the shared rule checkAuditListQuery accepts', async () => {
    const sent = await sentQuery({
      user_id: ' USR-0001 ',
      entity: 'user',
      record_id: 'USR-0001',
      action: 'AUTH.SIGNED_IN',
      from: '2026-12-01',
      to: '2026-12-01',
    });
    const checked = checkAuditListQuery(sent);
    expect(checked).toEqual({
      ok: true,
      value: {
        limit: 25,
        after: null,
        filters: {
          userId: 'USR-0001',
          entity: 'user',
          recordId: 'USR-0001',
          action: 'AUTH.SIGNED_IN',
          from: '2026-11-30T16:00:00.000Z',
          to: '2026-12-01T15:59:59.999Z',
        },
      },
    });
  });
});

describe('audit filter errors', () => {
  // Each entry goes through the web check and, as it would be sent, through the shared rule.
  const TEXT: { name: 'user_id' | 'record_id' | 'entity' | 'action'; values: string[] }[] = [
    { name: 'user_id', values: ['USR-1', 'x'.repeat(64), 'x'.repeat(65), 'a\u0007b'] },
    { name: 'record_id', values: ['any text', 'x'.repeat(65)] },
    { name: 'entity', values: ['user', 'User', '1a', 'a-b', 'a'.repeat(60), 'a'.repeat(61)] },
    { name: 'action', values: ['AUTH.X_1', 'auth', '.A', 'A'.repeat(60), 'A'.repeat(61)] },
  ];
  it.each(TEXT)('$name is refused exactly when the shared rule refuses it', ({ name, values }) => {
    for (const value of values) {
      const refused = auditQuery({ [name]: value }).errors[name] !== undefined;
      expect({ value, refused }).toEqual({
        value,
        refused: !checkAuditListQuery({ [name]: value }).ok,
      });
    }
  });

  it('gives one message per wrong field and leaves empty fields alone', () => {
    const { errors } = auditQuery({ entity: 'Bad', from: '2026-02-30', to: 'x', user_id: ' ' });
    expect(Object.keys(errors).sort()).toEqual(['entity', 'from', 'to']);
    expect(auditQuery({}).errors).toEqual({});
  });

  it('refuses a To date before the From date', () => {
    expect(auditQuery({ from: '2026-12-02', to: '2026-12-01' }).errors).toEqual({ to: RANGE_TEXT });
  });

  it('maps the fields the API refused, without the server text', () => {
    const field = (path: string, code: string) => ({ path, code, message: 'server text' });
    const errors = auditErrorsFromApi({
      code: 'VALIDATION',
      status: 400,
      fields: [field('entity', 'FORMAT'), field('to', 'RANGE'), field('cursor', 'FORMAT')],
    });
    expect(Object.keys(errors).sort()).toEqual(['entity', 'to']);
    expect(errors.to).toBe(RANGE_TEXT);
    expect(JSON.stringify(errors)).not.toContain('server text');
    expect(auditErrorsFromApi({ code: 'INTERNAL', status: 500 })).toEqual({});
  });
});

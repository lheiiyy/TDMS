import { isSafeRequestId, resolveRequestId } from './request-id.middleware.js';
import { currentRequestId, runWithRequestId } from './request-context.js';

describe('request id', () => {
  it('keeps a safe incoming id', () => {
    expect(resolveRequestId('abc-12345_X.9')).toBe('abc-12345_X.9');
  });

  it.each(['short', 'a'.repeat(65), 'has space in it', 'new\nline-12345', 'semi;colon-1234', ''])(
    'replaces an unsafe incoming id (%j)',
    (bad) => {
      const id = resolveRequestId(bad);
      expect(id).not.toBe(bad);
      expect(isSafeRequestId(id)).toBe(true);
    },
  );

  it('generates an id when the header is missing or repeated', () => {
    expect(isSafeRequestId(resolveRequestId(undefined))).toBe(true);
    expect(isSafeRequestId(resolveRequestId(['abcdefgh1', 'abcdefgh2']))).toBe(true);
  });

  it('exposes the id inside the context and nowhere else', async () => {
    expect(currentRequestId()).toBeUndefined();
    const seen = await runWithRequestId('req-00000001', async () => {
      await Promise.resolve();
      return currentRequestId();
    });
    expect(seen).toBe('req-00000001');
  });
});

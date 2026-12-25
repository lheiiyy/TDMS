import { authRules } from '@tdms/shared';
import { generateTemporaryPassword, TEMP_PASSWORD_LENGTH } from './temporary-password.js';

// FS-21 T2: the temporary password always passes FX-002 and does not repeat. Synthetic only.
describe('generateTemporaryPassword', () => {
  it('passes the FX-002 check every time', () => {
    for (let i = 0; i < 500; i++) {
      const p = generateTemporaryPassword();
      expect(p).toHaveLength(TEMP_PASSWORD_LENGTH);
      expect(authRules.checkPassword(p, false)).toEqual([]);
    }
  });
  it('uses no ambiguous characters and does not repeat', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const p = generateTemporaryPassword();
      expect(p).not.toMatch(/[01OIl]/);
      seen.add(p);
    }
    expect(seen.size).toBe(500);
  });
});

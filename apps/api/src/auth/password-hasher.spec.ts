import { Argon2idHasher, ARGON2ID_OPTIONS } from './password-hasher.js';
import { hashToken, newSessionToken } from './tokens.js';

describe('Argon2idHasher', () => {
  const hasher = new Argon2idHasher();

  it('makes an argon2id PHC string with the approved parameters and a random salt', async () => {
    const a = await hasher.hash('Synthetic-pass-1');
    const b = await hasher.hash('Synthetic-pass-1');
    expect(ARGON2ID_OPTIONS).toMatchObject({ memoryCost: 19456, timeCost: 2, parallelism: 1 });
    expect(a).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain('Synthetic-pass-1');
  });

  it('verifies the right value, refuses a wrong one, and never throws on a bad stored value', async () => {
    const h = await hasher.hash('Synthetic-pass-1');
    expect(await hasher.verify(h, 'Synthetic-pass-1')).toBe(true);
    expect(await hasher.verify(h, 'Synthetic-pass-2')).toBe(false);
    expect(await hasher.verify('not-a-hash', 'Synthetic-pass-1')).toBe(false);
    expect(await hasher.verify('', '')).toBe(false);
  });
});

describe('session tokens', () => {
  it('are 32 random bytes in base64url, and only their SHA-256 is derived', () => {
    const t = newSessionToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newSessionToken()).not.toBe(t);
    const h = hashToken(t);
    expect(h).toHaveLength(32);
    expect(hashToken(t).equals(h)).toBe(true);
    expect(hashToken(t + 'x').equals(h)).toBe(false);
  });
});

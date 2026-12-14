import { FixedClock } from '../settings/clock.port.js';
import { clientAddress, proxyHopsFromEnv, ResetRateLimiter } from './reset-rate-limiter.js';

// FS-17 decision 3: 10 calls per address per minute on the reset routes, in memory only.
describe('ResetRateLimiter (FS-17)', () => {
  const T0 = new Date('2026-12-14T01:00:00Z');
  const at = (s: number): Date => new Date(T0.getTime() + s * 1000);

  it('allows 10 calls a minute per address, refuses the 11th with the wait, then lets in again', () => {
    const clock = new FixedClock('2026-12-14');
    const limiter = new ResetRateLimiter(clock);
    for (let i = 0; i < 10; i += 1) {
      clock.at(at(i));
      expect(limiter.hit('192.0.2.1')).toEqual({ allowed: true });
    }
    clock.at(at(30));
    expect(limiter.hit('192.0.2.1')).toEqual({ allowed: false, retryAfterSeconds: 30 });
    expect(limiter.hit('192.0.2.2')).toEqual({ allowed: true });
    clock.at(at(60));
    expect(limiter.hit('192.0.2.1')).toEqual({ allowed: true });
  });

  it('keeps at most 10,000 addresses (the least recently used goes first)', () => {
    const clock = new FixedClock('2026-12-14');
    clock.at(T0);
    const limiter = new ResetRateLimiter(clock);
    for (let i = 0; i < 10_005; i += 1) limiter.hit(`198.51.${Math.floor(i / 256)}.${i % 256}`);
    expect(limiter.size).toBe(10_000);
  });
});

// FS-17 PR 2: the limiter keys on the client, not on the proxy in front of the API.
describe('clientAddress and proxyHopsFromEnv (FS-17 PR 2)', () => {
  it('0 hops uses the socket address and ignores X-Forwarded-For', () => {
    expect(clientAddress('203.0.113.9', '10.0.0.1', 0)).toBe('10.0.0.1');
    expect(clientAddress(undefined, undefined, 0)).toBe('unknown');
  });

  it('n hops uses the nth entry from the right, so a forged left entry changes nothing', () => {
    expect(clientAddress('198.51.100.7, 203.0.113.9', '10.0.0.1', 1)).toBe('203.0.113.9');
    expect(clientAddress('1.1.1.1, 198.51.100.7, 203.0.113.9', '10.0.0.1', 2)).toBe('198.51.100.7');
    expect(clientAddress(['198.51.100.7', '203.0.113.9'], '10.0.0.1', 1)).toBe('203.0.113.9');
  });

  it('falls back to the socket address when the header is missing, short or oversized', () => {
    expect(clientAddress(undefined, '10.0.0.1', 1)).toBe('10.0.0.1');
    expect(clientAddress('203.0.113.9', '10.0.0.1', 2)).toBe('10.0.0.1');
    expect(clientAddress('x'.repeat(65), '10.0.0.1', 1)).toBe('10.0.0.1');
  });

  it('reads TRUSTED_PROXY_HOPS as 0 to 2 and 0 for anything else', () => {
    expect(proxyHopsFromEnv({})).toBe(0);
    expect(proxyHopsFromEnv({ TRUSTED_PROXY_HOPS: '1' })).toBe(1);
    expect(proxyHopsFromEnv({ TRUSTED_PROXY_HOPS: '2' })).toBe(2);
    expect(proxyHopsFromEnv({ TRUSTED_PROXY_HOPS: '9' })).toBe(0);
  });
});

import { FixedClock } from '../settings/clock.port.js';
import { ResetRateLimiter } from './reset-rate-limiter.js';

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

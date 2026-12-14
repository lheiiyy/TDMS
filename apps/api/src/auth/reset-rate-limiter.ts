import { Injectable } from '@nestjs/common';
import { authRules } from '@tdms/shared';
import { Clock } from '../settings/clock.port.js';

/** The most client addresses held at once; the oldest entry is dropped first, so memory stays bounded. */
const MAX_ADDRESSES = 10_000;

/**
 * The per-address limit of the two reset routes (FS-17, decision 3): at most RESET_ADDRESS_LIMIT calls in
 * RESET_ADDRESS_WINDOW_SECONDS per client address, both routes counted together. In process and in
 * memory only: the address is never stored, logged or returned, and a restart forgets every window.
 */
@Injectable()
export class ResetRateLimiter {
  private readonly windows = new Map<string, number[]>();

  constructor(private readonly clock: Clock) {}

  /** Counts one call from `address`; returns the wait in whole seconds when it is refused. */
  hit(address: string): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
    const now = this.clock.now().getTime();
    const r = authRules.slidingWindow(
      this.windows.get(address) ?? [],
      now,
      authRules.RESET_ADDRESS_WINDOW_SECONDS * 1000,
      authRules.RESET_ADDRESS_LIMIT,
    );
    // Re-insert so the Map's order is the order of last use; drop the least recently used beyond the cap.
    this.windows.delete(address);
    this.windows.set(address, r.hits);
    while (this.windows.size > MAX_ADDRESSES) {
      const oldest = this.windows.keys().next().value as string;
      this.windows.delete(oldest);
    }
    return r.allowed
      ? { allowed: true }
      : { allowed: false, retryAfterSeconds: r.retryAfterSeconds };
  }

  /** How many addresses are held (tests). */
  get size(): number {
    return this.windows.size;
  }
}

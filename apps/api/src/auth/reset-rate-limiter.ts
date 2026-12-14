import { Injectable } from '@nestjs/common';
import { authRules } from '@tdms/shared';
import { Clock } from '../settings/clock.port.js';

/** The most client addresses held at once; the oldest entry is dropped first, so memory stays bounded. */
const MAX_ADDRESSES = 10_000;

/** Injection token: how many reverse proxies sit in front of the API (TRUSTED_PROXY_HOPS, 0 to 2). */
export const TRUSTED_PROXY_HOPS = Symbol('TRUSTED_PROXY_HOPS');

/** TRUSTED_PROXY_HOPS from the environment; the startup check already refused any value but 0, 1 or 2. */
export function proxyHopsFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number {
  const raw = env['TRUSTED_PROXY_HOPS']?.trim() ?? '';
  return /^[0-2]$/.test(raw) ? Number(raw) : 0;
}

/**
 * The client address the limiter keys on (FS-17). With `hops` = 0 it is the socket address. With
 * `hops` = n it is the nth entry from the right of X-Forwarded-For, the one the nth trusted proxy
 * appended: entries further left come from the caller and can be forged, so they are never used. When
 * the header has fewer than n entries (the proxy is missing), it falls back to the socket address.
 */
export function clientAddress(
  forwardedFor: string | string[] | undefined,
  socketAddress: string | undefined,
  hops: number,
): string {
  const fallback = socketAddress ?? 'unknown';
  if (hops < 1) return fallback;
  const header = Array.isArray(forwardedFor) ? forwardedFor.join(',') : (forwardedFor ?? '');
  const parts = header
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x !== '');
  const picked = parts[parts.length - hops];
  return picked !== undefined && picked.length <= 64 ? picked : fallback;
}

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

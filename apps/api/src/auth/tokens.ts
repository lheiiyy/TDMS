import { createHash, randomBytes } from 'node:crypto';

/** A new opaque session token: 32 random bytes as base64url (43 characters). Sent only in the cookie. */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** The SHA-256 of a token (32 bytes): the only form that is stored. */
export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

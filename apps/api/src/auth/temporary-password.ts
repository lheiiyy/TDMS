import { randomInt } from 'node:crypto';

/** 16 characters from an alphabet without 0, 1, O, I and l (FS-21: easy to read aloud and to type). */
export const TEMP_PASSWORD_LENGTH = 16;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const ALPHABET = LETTERS + DIGITS;

const pick = (set: string): string => set[randomInt(set.length)]!;

/**
 * A server-generated temporary password (FS-21). Always has a letter and a digit, so it passes FX-002. It is
 * returned once to the Admin and only its argon2id hash is stored; never log it or put it in an audit row.
 */
export function generateTemporaryPassword(): string {
  const chars = [pick(LETTERS), pick(DIGITS)];
  while (chars.length < TEMP_PASSWORD_LENGTH) chars.push(pick(ALPHABET));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}

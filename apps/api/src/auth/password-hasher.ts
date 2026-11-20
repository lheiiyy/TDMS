import { hash, verify } from '@node-rs/argon2';

/**
 * Password hashing port (FS-14, PLAN section 4). The service depends on this class, not on the package,
 * so a test can replace it and a later change of algorithm touches one file.
 */
export abstract class PasswordHasher {
  /** A PHC string that carries its own parameters and a random salt. */
  abstract hash(password: string): Promise<string>;
  /** False for a wrong password and for a stored value that cannot be parsed; never throws on those. */
  abstract verify(phc: string, password: string): Promise<boolean>;
}

/**
 * argon2id, 19 MiB memory, 2 passes, 1 lane, 32-byte output, 16-byte random salt (the OWASP minimum
 * profile; Leo's OK on issue #103). Constants, not a CFG key. Each hash stores its own parameters.
 */
export const ARGON2ID_OPTIONS = {
  algorithm: 2, // Algorithm.Argon2id (a const enum, which isolatedModules cannot import)
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

export class Argon2idHasher extends PasswordHasher {
  hash(password: string): Promise<string> {
    return hash(password, ARGON2ID_OPTIONS);
  }

  async verify(phc: string, password: string): Promise<boolean> {
    try {
      return await verify(phc, password);
    } catch {
      return false;
    }
  }
}

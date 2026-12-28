import { errors } from '@tdms/shared';

/** The private storage key of one file: `files/` and the stable file id (DATA-MODEL files.drive_file_id). */
export const STORAGE_KEY_PATTERN = /^files\/FIL-[0-9]{6}$/;

/**
 * FS-26 (plan L3): the second fixed key form, for database backups: `backups/BKP-yyyymmddThhmmssZ-<trigger>` plus
 * `.data.gz` or `.manifest.json`. The key is made from the clock and the trigger only (backupKey in packages/shared).
 */
export const BACKUP_KEY_PATTERN =
  /^backups\/BKP-[0-9]{8}T[0-9]{6}Z-(?:nightly|on_demand)\.(?:data\.gz|manifest\.json)$/;

/** The key prefixes a store lists: uploaded files, or backups. */
export type KeyPrefix = 'files/' | 'backups/';

/** The key of a file id. The key is made from the id only, never from a client name or path. */
export function storageKeyOf(fileId: string): string {
  return `files/${fileId}`;
}

/** Refuses any key that is not `files/FIL-nnnnnn` or a backup key (so a traversal key such as `../x` never reaches a store). */
export function assertStorageKey(key: string): void {
  if (typeof key !== 'string' || !(STORAGE_KEY_PATTERN.test(key) || BACKUP_KEY_PATTERN.test(key)))
    throw new Error('Invalid storage key.');
}

/** The safe failure of a store that is not configured or cannot be reached; nothing about the store leaks. */
export function storeUnavailable(): errors.AppError {
  return errors.make('EXTERNAL', 'File storage is not available.');
}

/**
 * The FileStore port (FS-25; ARCHITECTURE adapters). Callers depend on this class, not on a store. Objects are
 * private: nothing here returns a URL or a path. `put` never overwrites. The provider is chosen once at startup
 * by FILE_STORE_PROVIDER (FilesModule): `off` (default; every call is refused), `fake` (memory), `local`
 * (a folder on disk, for development) or `r2` (Cloudflare R2, a private object store; see ObjectFileStore).
 */
export abstract class FileStore {
  abstract readonly provider: 'off' | 'fake' | 'local' | 'object';
  /** Stores the bytes under a new key; an existing key is an error (never an overwrite). */
  abstract put(key: string, bytes: Uint8Array): Promise<void>;
  /** The bytes, or null when the key holds nothing. */
  abstract get(key: string): Promise<Uint8Array | null>;
  abstract exists(key: string): Promise<boolean>;
  /** Removes the object; a missing key is not an error. */
  abstract remove(key: string): Promise<void>;
  /**
   * Every stored key with the prefix, sorted: `files/` by default (the read-only orphan report lists only these),
   * or `backups/` (FS-26).
   */
  abstract list(prefix?: KeyPrefix): Promise<string[]>;
}

/** FILE_STORE_PROVIDER=off (the default): every call is refused; nothing is stored. */
export class OffFileStore extends FileStore {
  readonly provider = 'off' as const;
  put(): Promise<void> {
    return Promise.reject(storeUnavailable());
  }
  get(): Promise<Uint8Array | null> {
    return Promise.reject(storeUnavailable());
  }
  exists(): Promise<boolean> {
    return Promise.reject(storeUnavailable());
  }
  remove(): Promise<void> {
    return Promise.reject(storeUnavailable());
  }
  list(): Promise<string[]> {
    return Promise.reject(storeUnavailable());
  }
}

import { errors } from '@tdms/shared';

/** The private storage key of one file: `files/` and the stable file id (DATA-MODEL files.drive_file_id). */
export const STORAGE_KEY_PATTERN = /^files\/FIL-[0-9]{6}$/;

/** The key of a file id. The key is made from the id only, never from a client name or path. */
export function storageKeyOf(fileId: string): string {
  return `files/${fileId}`;
}

/** Refuses any key that is not `files/FIL-nnnnnn` (so a traversal key such as `../x` never reaches a store). */
export function assertStorageKey(key: string): void {
  if (typeof key !== 'string' || !STORAGE_KEY_PATTERN.test(key))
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
 * (a folder on disk, for development), and later an object store (see ObjectFileStore).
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
  /** Every stored key (for the read-only orphan report). */
  abstract list(): Promise<string[]>;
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

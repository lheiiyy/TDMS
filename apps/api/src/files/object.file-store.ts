import {
  assertStorageKey,
  BACKUP_KEY_PATTERN,
  FileStore,
  STORAGE_KEY_PATTERN,
  type KeyPrefix,
} from './file-store.port.js';

/**
 * The smallest client an object store needs to offer (FS-25). R2ObjectClient (FS-40-FILESTORE) implements it.
 * Objects are private: the client must not create public or signed-public URLs.
 */
export interface ObjectClient {
  putIfAbsent(key: string, bytes: Uint8Array): Promise<boolean>;
  get(key: string): Promise<Uint8Array | null>;
  /** Says whether the key holds an object, without reading it. */
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
  listKeys(prefix: string): Promise<string[]>;
}

/**
 * FILE_STORE_PROVIDER=r2: the FileStore port over a private object store, with the same key forms as the other
 * adapters. A key is checked here, before the client builds an address from it.
 */
export class ObjectFileStore extends FileStore {
  readonly provider = 'object' as const;

  constructor(private readonly client: ObjectClient) {
    super();
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    assertStorageKey(key);
    if (!(await this.client.putIfAbsent(key, bytes)))
      throw new Error('Storage key already exists.');
  }
  get(key: string): Promise<Uint8Array | null> {
    return Promise.resolve().then(() => {
      assertStorageKey(key);
      return this.client.get(key);
    });
  }
  async exists(key: string): Promise<boolean> {
    assertStorageKey(key);
    return this.client.exists(key);
  }
  remove(key: string): Promise<void> {
    return Promise.resolve().then(() => {
      assertStorageKey(key);
      return this.client.delete(key);
    });
  }
  async list(prefix: KeyPrefix = 'files/'): Promise<string[]> {
    const pattern = prefix === 'backups/' ? BACKUP_KEY_PATTERN : STORAGE_KEY_PATTERN;
    return (await this.client.listKeys(prefix)).filter((k) => pattern.test(k)).sort();
  }
}

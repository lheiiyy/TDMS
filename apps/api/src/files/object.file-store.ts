import { assertStorageKey, FileStore, type KeyPrefix } from './file-store.port.js';

/**
 * The smallest client an object store needs to offer (FS-25). A production client is written against this
 * interface in the slice that chooses the provider; this build has none, no account, no bucket and no key.
 * Objects are private: the client must not create public or signed-public URLs.
 */
export interface ObjectClient {
  putIfAbsent(key: string, bytes: Uint8Array): Promise<boolean>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
  listKeys(prefix: string): Promise<string[]>;
}

/**
 * The planned production adapter (shape only, never selected by FILE_STORE_PROVIDER in this build): the same
 * FileStore port over a private object store, with the same key format `files/FIL-nnnnnn`.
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
    return (await this.client.get(key)) !== null;
  }
  remove(key: string): Promise<void> {
    return Promise.resolve().then(() => {
      assertStorageKey(key);
      return this.client.delete(key);
    });
  }
  async list(prefix: KeyPrefix = 'files/'): Promise<string[]> {
    return (await this.client.listKeys(prefix)).sort();
  }
}

import { assertStorageKey, FileStore, type KeyPrefix } from './file-store.port.js';

/** FILE_STORE_PROVIDER=fake: keeps the objects in memory. For tests and local runs only. */
export class FakeFileStore extends FileStore {
  readonly provider = 'fake' as const;
  private readonly objects = new Map<string, Uint8Array>();

  put(key: string, bytes: Uint8Array): Promise<void> {
    return Promise.resolve().then(() => {
      assertStorageKey(key);
      if (this.objects.has(key)) throw new Error('Storage key already exists.');
      this.objects.set(key, Uint8Array.from(bytes));
    });
  }
  get(key: string): Promise<Uint8Array | null> {
    return Promise.resolve().then(() => {
      assertStorageKey(key);
      const b = this.objects.get(key);
      return b ? Uint8Array.from(b) : null;
    });
  }
  exists(key: string): Promise<boolean> {
    return Promise.resolve().then(() => {
      assertStorageKey(key);
      return this.objects.has(key);
    });
  }
  remove(key: string): Promise<void> {
    return Promise.resolve().then(() => {
      assertStorageKey(key);
      this.objects.delete(key);
    });
  }
  list(prefix: KeyPrefix = 'files/'): Promise<string[]> {
    return Promise.resolve([...this.objects.keys()].filter((k) => k.startsWith(prefix)).sort());
  }
}

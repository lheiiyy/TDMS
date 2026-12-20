import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { assertStorageKey, FileStore } from './file-store.port.js';

const PREFIX = 'files/';
const OBJECT_FILE = /^FIL-[0-9]{6}$/;

/**
 * FILE_STORE_PROVIDER=local: one file per object under FILE_STORE_ROOT, for development and tests. The only
 * code that touches the file system for stored files. The name on disk is the file id (the key without
 * `files/`), so the key pattern is the only path rule needed; a key that does not match it is refused before
 * any path is built. A write goes to a temporary name and is renamed, so a reader never sees half a file.
 */
export class LocalFileStore extends FileStore {
  readonly provider = 'local' as const;

  constructor(private readonly root: string) {
    super();
    if (!isAbsolute(root)) throw new Error('FILE_STORE_ROOT must be an absolute path.');
  }

  private path(key: string): string {
    assertStorageKey(key);
    return join(this.root, key.slice(PREFIX.length));
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const target = this.path(key);
    await mkdir(this.root, { recursive: true });
    const temp = join(this.root, `.tmp-${randomBytes(8).toString('hex')}`);
    try {
      await writeFile(temp, bytes, { flag: 'wx', mode: 0o600 });
      if (await this.exists(key)) throw new Error('Storage key already exists.');
      await rename(temp, target);
    } catch (e) {
      await rm(temp, { force: true });
      throw e;
    }
  }

  async get(key: string): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(this.path(key)));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      return (await stat(this.path(key))).isFile();
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw e;
    }
  }

  async remove(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }

  async list(): Promise<string[]> {
    let names: string[];
    try {
      names = await readdir(this.root);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
    return names
      .filter((n) => OBJECT_FILE.test(n))
      .sort()
      .map((n) => `${PREFIX}${n}`);
  }
}

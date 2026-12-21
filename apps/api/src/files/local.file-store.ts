import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { assertStorageKey, FileStore, type KeyPrefix } from './file-store.port.js';

const PREFIX = 'files/';
const BACKUP_PREFIX = 'backups/';
const OBJECT_FILE = /^FIL-[0-9]{6}$/;
const BACKUP_FILE = /^BKP-[0-9]{8}T[0-9]{6}Z-(?:nightly|on_demand)\.(?:data\.gz|manifest\.json)$/;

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
    // Uploaded files sit directly in the root; backups (FS-26) sit in the `backups` folder of the root.
    return key.startsWith(BACKUP_PREFIX)
      ? join(this.root, key)
      : join(this.root, key.slice(PREFIX.length));
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const target = this.path(key);
    await mkdir(dirname(target), { recursive: true });
    const temp = join(dirname(target), `.tmp-${randomBytes(8).toString('hex')}`);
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

  async list(prefix: KeyPrefix = 'files/'): Promise<string[]> {
    const folder = prefix === BACKUP_PREFIX ? join(this.root, 'backups') : this.root;
    const pattern = prefix === BACKUP_PREFIX ? BACKUP_FILE : OBJECT_FILE;
    let names: string[];
    try {
      names = await readdir(folder);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
    return names
      .filter((n) => pattern.test(n))
      .sort()
      .map((n) => `${prefix}${n}`);
  }
}

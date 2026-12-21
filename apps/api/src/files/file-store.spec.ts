import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeFileStore } from './fake.file-store.js';
import { filesConfigFromEnv } from './files.config.js';
import { FileStore, OffFileStore, storageKeyOf } from './file-store.port.js';
import { LocalFileStore } from './local.file-store.js';
import { ObjectFileStore, type ObjectClient } from './object.file-store.js';

const K1 = 'files/FIL-000001';
const K2 = 'files/FIL-000002';
const bytes = (...v: number[]): Uint8Array => Uint8Array.from(v);

function memoryClient(): ObjectClient {
  const m = new Map<string, Uint8Array>();
  return {
    putIfAbsent: (k, b) => {
      if (m.has(k)) return Promise.resolve(false);
      m.set(k, b);
      return Promise.resolve(true);
    },
    get: (k) => Promise.resolve(m.get(k) ?? null),
    delete: (k) => {
      m.delete(k);
      return Promise.resolve();
    },
    listKeys: (p) => Promise.resolve([...m.keys()].filter((k) => k.startsWith(p))),
  };
}

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tdms-files-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const stores: [string, () => FileStore][] = [
  ['fake', () => new FakeFileStore()],
  ['local', () => new LocalFileStore(join(dir, 'a'))],
  ['object (shape, in-memory client)', () => new ObjectFileStore(memoryClient())],
];

describe.each(stores)('FileStore %s', (_name, make) => {
  it('puts, gets, checks, lists and removes; never overwrites', async () => {
    const s = make();
    expect(await s.list()).toEqual([]);
    expect(await s.exists(K1)).toBe(false);
    expect(await s.get(K1)).toBeNull();
    await s.put(K2, bytes(2, 2));
    await s.put(K1, bytes(1, 2, 3));
    expect(await s.exists(K1)).toBe(true);
    expect(Array.from((await s.get(K1))!)).toEqual([1, 2, 3]);
    expect(await s.list()).toEqual([K1, K2]);
    await expect(s.put(K1, bytes(9))).rejects.toThrow('already exists');
    expect(Array.from((await s.get(K1))!)).toEqual([1, 2, 3]);
    await s.remove(K1);
    await s.remove(K1); // a missing key is not an error
    expect(await s.exists(K1)).toBe(false);
    expect(await s.list()).toEqual([K2]);
  });

  it('FS-26: stores the backup key form, lists it only under backups/, and keeps the files/ list unchanged', async () => {
    const s = make();
    const D = 'backups/BKP-20261221T010203Z-nightly.data.gz';
    const M = 'backups/BKP-20261221T010203Z-nightly.manifest.json';
    await s.put(K1, bytes(1));
    await s.put(M, bytes(7));
    await s.put(D, bytes(8, 9));
    expect(await s.list('backups/')).toEqual([D, M]);
    const files = await s.list();
    expect(files).toContain(K1);
    expect(files.every((k) => k.startsWith('files/'))).toBe(true);
    expect(Array.from((await s.get(D))!)).toEqual([8, 9]);
    await expect(s.put(D, bytes(1))).rejects.toThrow('already exists');
    await s.remove(D);
    expect(await s.exists(D)).toBe(false);
    expect(await s.list('backups/')).toEqual([M]);
  });

  it.each([
    'backups/../x',
    'backups/BKP-20261221T010203Z-weekly.data.gz',
    'backups/BKP-20261221T010203Z-nightly.sql',
    'backups/x/BKP-20261221T010203Z-nightly.data.gz',
  ])('refuses the backup-like key %j', async (key) => {
    await expect(make().put(key, bytes(1))).rejects.toThrow('Invalid storage key');
  });

  it.each([
    '../x',
    'files/../x',
    'files/FIL-1',
    '/etc/passwd',
    'files/FIL-000001/../x',
    '',
    'FIL-000001',
  ])('refuses the key %j on every call', async (key) => {
    const s = make();
    await expect(s.put(key, bytes(1))).rejects.toThrow('Invalid storage key');
    await expect(s.get(key)).rejects.toThrow('Invalid storage key');
    await expect(s.exists(key)).rejects.toThrow('Invalid storage key');
    await expect(s.remove(key)).rejects.toThrow('Invalid storage key');
  });
});

describe('LocalFileStore', () => {
  it('writes only files named by the id inside its root, leaves no temporary file, ignores strays', async () => {
    const root = join(dir, 'b');
    const s = new LocalFileStore(root);
    await s.put(K1, bytes(1));
    await writeFile(join(root, 'notes.txt'), 'x');
    expect((await readdir(root)).sort()).toEqual(['FIL-000001', 'notes.txt']);
    expect(await s.list()).toEqual([K1]);
  });

  it('needs an absolute root', () => {
    expect(() => new LocalFileStore('relative/dir')).toThrow('absolute');
  });
});

describe('OffFileStore and storageKeyOf', () => {
  it('refuses every call with the safe EXTERNAL error', async () => {
    const s = new OffFileStore();
    for (const call of [
      () => s.put(),
      () => s.get(),
      () => s.exists(),
      () => s.remove(),
      () => s.list(),
    ] as (() => Promise<unknown>)[])
      await expect(call()).rejects.toMatchObject({ code: 'EXTERNAL' });
  });
  it('the key is made from the id', () => {
    expect(storageKeyOf('FIL-000007')).toBe('files/FIL-000007');
  });
});

describe('filesConfigFromEnv', () => {
  it('defaults to off', () => {
    expect(filesConfigFromEnv({})).toEqual({ provider: 'off', root: null });
  });
  it('accepts fake', () => {
    expect(filesConfigFromEnv({ FILE_STORE_PROVIDER: 'fake' }).provider).toBe('fake');
  });
  it('local needs development or test and an absolute root', () => {
    expect(
      filesConfigFromEnv({
        FILE_STORE_PROVIDER: 'local',
        APP_ENV: 'test',
        FILE_STORE_ROOT: '/data/x',
      }),
    ).toEqual({ provider: 'local', root: '/data/x' });
    expect(() =>
      filesConfigFromEnv({
        FILE_STORE_PROVIDER: 'local',
        APP_ENV: 'staging',
        FILE_STORE_ROOT: '/x',
      }),
    ).toThrow('APP_ENV');
    expect(() => filesConfigFromEnv({ FILE_STORE_PROVIDER: 'local', APP_ENV: 'test' })).toThrow(
      'FILE_STORE_ROOT',
    );
    expect(() =>
      filesConfigFromEnv({ FILE_STORE_PROVIDER: 'local', APP_ENV: 'test', FILE_STORE_ROOT: 'rel' }),
    ).toThrow('FILE_STORE_ROOT');
  });
  it('refuses an unknown provider without echoing it', () => {
    expect(() => filesConfigFromEnv({ FILE_STORE_PROVIDER: 'secret-xyz' })).toThrow(
      'FILE_STORE_PROVIDER',
    );
    try {
      filesConfigFromEnv({ FILE_STORE_PROVIDER: 'secret-xyz' });
    } catch (e) {
      expect((e as Error).message).not.toContain('secret-xyz');
    }
  });
});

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
    exists: (k) => Promise.resolve(m.has(k)),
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

  describe('r2 (FS-40-FILESTORE)', () => {
    // Made-up values on a reserved name (RFC 2606): no real endpoint, account or key.
    const R2 = {
      FILE_STORE_PROVIDER: 'r2',
      APP_ENV: 'staging',
      FILE_STORE_R2_ENDPOINT: 'https://store.example.invalid',
      FILE_STORE_R2_BUCKET: 'planted-bucket',
      FILE_STORE_R2_ACCESS_KEY_ID: 'planted-access-key',
      FILE_STORE_R2_SECRET_ACCESS_KEY: 'planted-secret-key',
    };
    const refusal = (over: Record<string, string | undefined>): string => {
      try {
        filesConfigFromEnv({ ...R2, ...over });
      } catch (e) {
        return (e as Error).message;
      }
      return 'accepted';
    };

    it.each(['development', 'test', 'staging'])('is accepted when APP_ENV is %s', (appEnv) => {
      expect(filesConfigFromEnv({ ...R2, APP_ENV: appEnv })).toEqual({
        provider: 'r2',
        root: null,
        r2: {
          endpoint: 'https://store.example.invalid',
          bucket: 'planted-bucket',
          accessKeyId: 'planted-access-key',
          secretAccessKey: 'planted-secret-key',
        },
      });
    });

    it.each(['production', '', undefined, 'Staging', 'other'])(
      'is refused when APP_ENV is %j',
      (appEnv) => {
        expect(refusal({ APP_ENV: appEnv })).toBe(
          'File store settings refused: FILE_STORE_PROVIDER APP_ENV.',
        );
      },
    );

    it.each([
      'FILE_STORE_R2_ENDPOINT',
      'FILE_STORE_R2_BUCKET',
      'FILE_STORE_R2_ACCESS_KEY_ID',
      'FILE_STORE_R2_SECRET_ACCESS_KEY',
    ])('needs %s', (name) => {
      for (const value of [undefined, '', '  '])
        expect(refusal({ [name]: value })).toBe(`File store settings refused: ${name} REQUIRED.`);
    });

    it.each([
      'planted-not-a-url',
      'ftp://planted.example.invalid',
      'https://user:planted@store.example.invalid',
      'https://store.example.invalid/planted-bucket',
      'https://store.example.invalid/',
      'https://store.example.invalid?planted=1',
      'https://store.example.invalid?',
      'https://store.example.invalid#planted',
    ])('refuses the endpoint %j: an origin only', (value) => {
      expect(refusal({ FILE_STORE_R2_ENDPOINT: value })).toBe(
        'File store settings refused: FILE_STORE_R2_ENDPOINT FORMAT.',
      );
    });

    it('takes an http endpoint in development and test only', () => {
      const http = { FILE_STORE_R2_ENDPOINT: 'http://127.0.0.1:9000' };
      expect(refusal({ ...http, APP_ENV: 'development' })).toBe('accepted');
      expect(refusal({ ...http, APP_ENV: 'test' })).toBe('accepted');
      expect(refusal(http)).toBe('File store settings refused: FILE_STORE_R2_ENDPOINT NOT_HTTPS.');
    });

    it.each([
      'ab',
      'a'.repeat(64),
      'Planted',
      'planted_bucket',
      'planted.bucket',
      '-planted',
      'planted-',
      'planted/x',
    ])('refuses the bucket name %j', (value) => {
      expect(refusal({ FILE_STORE_R2_BUCKET: value })).toBe(
        'File store settings refused: FILE_STORE_R2_BUCKET FORMAT.',
      );
    });

    it('never puts a value in a message', () => {
      const messages = [
        refusal({ APP_ENV: 'planted' }),
        refusal({ FILE_STORE_PROVIDER: 'planted' }),
        refusal({ FILE_STORE_R2_ENDPOINT: 'http://planted.example.invalid' }),
        refusal({ FILE_STORE_R2_BUCKET: 'Planted' }),
        refusal({ FILE_STORE_R2_SECRET_ACCESS_KEY: '' }),
      ];
      for (const m of messages) {
        expect(m).toMatch(/^File store settings refused: [A-Z0-9_]+ [A-Z_]+\.$/);
        expect(m).not.toMatch(/planted|example/i);
      }
    });
  });
});

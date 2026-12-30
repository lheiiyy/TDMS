/* eslint-disable @typescript-eslint/no-explicit-any -- response bodies of the HTTP checks are untyped JSON */
import 'reflect-metadata';
import { jest } from '@jest/globals';
import { createHash } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { Argon2idHasher } from '../auth/password-hasher.js';
import { permissionMatrixSeed } from '../authz/permission-matrix.seed.js';
import { AuditWriter } from '../database/audit.writer.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { SeedRunner } from '../database/seed/seed-runner.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { configureApp } from '../observability/configure-app.js';
import { Clock, FixedClock } from '../settings/clock.port.js';
import { configureBodyParsers } from '../startup/upload-body-limit.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { FileOwnerRegistry, type FileActor } from './file-owner.registry.js';
import { FileStore } from './file-store.port.js';

const GOOD = 'Synthetic-pass-1';
const ROLES = ['officer', 'supervisor', 'manager', 'senior', 'admin'] as const;
type Role = (typeof ROLES)[number];
const PDF_HEAD = [0x25, 0x50, 0x44, 0x46, 0x2d];
const JPEG_HEAD = [0xff, 0xd8, 0xff];
const MB = 1024 * 1024;

const pdf = (size = 64): Buffer => {
  const b = Buffer.alloc(size, 1);
  Buffer.from(PDF_HEAD).copy(b);
  return b;
};
const jpeg = (size = 64): Buffer => {
  const b = Buffer.alloc(size, 2);
  Buffer.from(JPEG_HEAD).copy(b);
  return b;
};

/** A synthetic owning record type: REC-1 exists and REC-2 exists; nothing else does. */
const records = new Set(['REC-1', 'REC-2']);
const ATTACH: readonly string[] = ['manager', 'admin'];
const VIEW: readonly string[] = ['manager', 'admin', 'supervisor'];

describe('file service over HTTP (FS-25; PERM-130, PERM-114)', () => {
  let db: TestDatabase;
  let app: NestExpressApplication;
  let base: string;
  let store: FileStore;
  let auditWriter: AuditWriter;
  const cookies = {} as Record<Role, string>;
  const saved = {
    env: process.env.APP_ENV,
    web: process.env.WEB_ORIGIN,
    provider: process.env.FILE_STORE_PROVIDER,
  };

  async function call(
    method: string,
    path: string,
    opts: { body?: unknown; role?: Role } = {},
  ): Promise<{ status: number; body: any; text: string }> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (method !== 'GET') headers['x-tdms-csrf'] = '1';
    if (opts.role) headers.cookie = cookies[opts.role];
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const text = await res.text();
    let body: any = null;
    try {
      body = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: res.status, body, text };
  }

  const upload = (role: Role, over: Record<string, unknown> = {}, bytes = pdf()) =>
    call('POST', '/api/v1/files', {
      role,
      body: {
        kind: 'document',
        owner_ref: { type: 'test_record', id: 'REC-1' },
        name: 'report.pdf',
        mime: 'application/pdf',
        size: bytes.length,
        content_base64: bytes.toString('base64'),
        client_ref: 'c-1',
        ...over,
      },
    });
  const photo = (role: Role, id = 'REC-1') =>
    upload(
      role,
      { kind: 'photo', mime: 'image/jpeg', owner_ref: { type: 'test_record', id } },
      jpeg(),
    );
  const count = async (table: string, where = 'true'): Promise<number> =>
    (
      await db.prisma.$queryRawUnsafe<{ n: number }[]>(
        `select count(*)::int as n from ${table} where ${where}`,
      )
    )[0]!.n;

  beforeAll(async () => {
    process.env.APP_ENV = 'test';
    process.env.WEB_ORIGIN = 'https://web.example.test';
    process.env.FILE_STORE_PROVIDER = 'fake';
    db = await setUpTestDatabase();
    // FS-40-SETTINGSEED: migration 0027 loads the documented defaults; this spec starts from an empty settings table (guard lifted for this delete only).
    await db.prisma.$transaction([
      db.prisma.$executeRawUnsafe(`alter table settings disable trigger settings_no_update_delete`),
      db.prisma.$executeRawUnsafe(`delete from settings`),
      db.prisma.$executeRawUnsafe(`alter table settings enable trigger settings_no_update_delete`),
    ]);
    let n = 0;
    for (const [key, value, type, group] of [
      ['CFG-001', '30', 'integer', 'security'],
      ['CFG-002', '3', 'integer', 'security'],
      ['CFG-003', '10', 'integer', 'security'],
      ['CFG-062.photos_per_finding', '5', 'integer', 'files'],
      ['CFG-062.max_file_size_mb', '10', 'integer', 'files'],
    ] as const) {
      n += 1;
      await db.prisma.$executeRaw`
        insert into settings (id, setting_key, value, value_type, "group", effective_from, supersedes_id)
        values (${'SET-90000' + n}, ${key}, ${value}, ${type}, ${group}, '2026-01-01', null)`;
    }
    const hash = await new Argon2idHasher().hash(GOOD);
    const users = {} as Record<Role, string>;
    n = 0;
    for (const role of ROLES) {
      n += 1;
      const id = `USR-${String(n).padStart(4, '0')}`;
      users[role] = `93${String(n).padStart(4, '0')}`;
      await db.prisma.$executeRaw`
        insert into users (id, hr_employee_no, short_name, role_code, password_hash)
        values (${id}, ${users[role]}, ${'Synthetic ' + role}, ${role}, ${hash})`;
    }
    const uow = new UnitOfWork(db.prisma);
    const ids = new IdService(new IdCounterRepository());
    await new SeedRunner('test', (fn) => uow.run(fn)).run([permissionMatrixSeed(ids)]);
    // The PERM-130 cells are blank in the matrix (every role denied). A later matrix row, as Admin would save
    // through PERM-118, opens the file routes to manager, supervisor, senior and admin; officer stays denied.
    await uow.run(async (tx) => {
      for (const role of ['supervisor', 'manager', 'senior', 'admin'])
        await tx.$executeRaw`
          insert into role_permissions (id, role_code, permission_code, scope_kind, decision, effective_from)
          values (${await ids.allocate('RPM', undefined, tx)}, ${role}, 'PERM-130', 'all', 'allow',
            '2026-12-13T00:00:00Z')`;
    });

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(db.prisma)
      .overrideProvider(Clock)
      .useValue(new FixedClock('2026-12-20'))
      .compile();
    moduleRef.get(FileOwnerRegistry, { strict: false }).register({
      ownerType: 'test_record',
      exists: (_tx: Transaction, id: string) => Promise.resolve(records.has(id)),
      canAttach: (_tx: Transaction, a: FileActor) => Promise.resolve(ATTACH.includes(a.roleCode)),
      canView: (_tx: Transaction, a: FileActor, id: string) =>
        Promise.resolve(
          VIEW.includes(a.roleCode) && (a.roleCode !== 'supervisor' || id === 'REC-2'),
        ),
    });
    store = moduleRef.get(FileStore, { strict: false });
    auditWriter = moduleRef.get(AuditWriter, { strict: false });
    app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
    configureBodyParsers(app);
    configureApp(app);
    await app.listen(0);
    base = await app.getUrl();
    for (const role of ROLES) {
      const res = await fetch(`${base}/api/v1/auth/sign-in`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-tdms-csrf': '1' },
        body: JSON.stringify({ hr_employee_no: users[role], password: GOOD }),
      });
      cookies[role] = res.headers.get('set-cookie')!.split(';')[0]!;
    }
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
    for (const [k, v] of [
      ['APP_ENV', saved.env],
      ['WEB_ORIGIN', saved.web],
      ['FILE_STORE_PROVIDER', saved.provider],
    ] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  describe('upload', () => {
    it('stores the file: row, audit row, object and sha256 agree; the response names no path or URL', async () => {
      const bytes = pdf(200);
      const r = await upload('manager', {}, bytes);
      expect(r.status).toBe(201);
      expect(Object.keys(r.body.data).sort()).toEqual(['file_id', 'name', 'sha256', 'size']);
      const d = r.body.data;
      expect(d.file_id).toMatch(/^FIL-[0-9]{6}$/);
      expect(d.size).toBe(200);
      expect(d.name).toBe('report.pdf');
      expect(d.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
      const row = (
        await db.prisma.$queryRawUnsafe<Record<string, unknown>[]>(
          `select * from files where id = '${d.file_id}'`,
        )
      )[0]!;
      expect(row).toMatchObject({
        drive_file_id: `files/${d.file_id}`,
        owner_record_type: 'test_record',
        owner_record_id: 'REC-1',
        kind: 'document',
        mime: 'application/pdf',
        sha256: d.sha256,
        uploaded_by: 'USR-0003',
      });
      expect(Number(row.size)).toBe(200);
      expect(Buffer.from((await store.get(`files/${d.file_id}`))!).equals(bytes)).toBe(true);
      const audit = await db.prisma.$queryRawUnsafe<Record<string, any>[]>(
        `select * from audit_log where action = 'FILE.UPLOADED' and record_id = '${d.file_id}'`,
      );
      expect(audit).toHaveLength(1);
      expect(audit[0]!.user_id).toBe('USR-0003');
      expect(audit[0]!.new_value).toMatchObject({
        sha256: d.sha256,
        owner_id: 'REC-1',
        kind: 'document',
      });
      expect(r.text).not.toMatch(/files\/|drive_file_id|https?:/);
    });

    it('sanitises a hostile client name and keeps it out of the storage key', async () => {
      const r = await upload('manager', { name: '../../etc/passwd' });
      expect(r.body.data.name).toBe('passwd');
      expect((await store.list()).every((k) => /^files\/FIL-[0-9]{6}$/.test(k))).toBe(true);
    });

    it('refuses an officer (PERM-130 gate), an unknown role path and a missing session', async () => {
      const before = await count('files');
      expect((await upload('officer')).status).toBe(403);
      expect((await call('POST', '/api/v1/files', { body: {} })).status).toBe(401);
      expect(await count('files')).toBe(before);
    });

    it('refuses a role the owning record does not let attach (supervisor): FORBIDDEN, nothing stored', async () => {
      const files = await count('files');
      const objects = (await store.list()).length;
      const r = await upload('supervisor');
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('FORBIDDEN');
      expect(await count('files')).toBe(files);
      expect((await store.list()).length).toBe(objects);
    });

    it.each([
      ['a type that is not allowed', { mime: 'text/html' }, pdf(), 'mime'],
      ['a declared size that is wrong', { size: 5 }, pdf(), 'size'],
      ['magic bytes that do not match the type', { mime: 'image/png' }, pdf(), 'content_base64'],
      ['a text that is not base64', { content_base64: 'not base64!!' }, pdf(), 'content_base64'],
      ['an unknown field', { extra: 1 }, pdf(), 'extra'],
      [
        'an owner type nobody registered',
        { owner_ref: { type: 'nope', id: 'X' } },
        pdf(),
        'owner_ref.type',
      ],
    ])('refuses %s with VALIDATION and stores nothing', async (_n, over, bytes, path) => {
      const files = await count('files');
      const audits = await count('audit_log', "action = 'FILE.UPLOADED'");
      const objects = (await store.list()).length;
      const r = await upload('manager', over, bytes);
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('VALIDATION');
      expect(r.body.error.fields.map((f: { path: string }) => f.path)).toContain(path);
      expect(await count('files')).toBe(files);
      expect(await count('audit_log', "action = 'FILE.UPLOADED'")).toBe(audits);
      expect((await store.list()).length).toBe(objects);
    });

    it('size boundary: 10 MB is stored, 10 MB plus 1 byte is refused with nothing left behind', async () => {
      const ok = await upload('manager', {}, pdf(10 * MB));
      expect(ok.status).toBe(201);
      const objects = (await store.list()).length;
      const files = await count('files');
      const big = await upload('manager', {}, pdf(10 * MB + 1));
      expect(big.status).toBe(400);
      expect(
        big.body.error.fields.map((f: { path: string; code: string }) => `${f.path}:${f.code}`),
      ).toEqual(['size:RANGE']);
      expect((await store.list()).length).toBe(objects);
      expect(await count('files')).toBe(files);
    });

    it('a record that does not exist is NOT_FOUND', async () => {
      const r = await upload('manager', { owner_ref: { type: 'test_record', id: 'REC-404' } });
      expect(r.status).toBe(404);
    });

    it('rolls everything back when the store fails: no row, no audit row, no object', async () => {
      const files = await count('files');
      const audits = await count('audit_log', "action = 'FILE.UPLOADED'");
      const objects = (await store.list()).length;
      const spy = jest.spyOn(store, 'put').mockRejectedValueOnce(new Error('disk full'));
      const r = await upload('manager');
      spy.mockRestore();
      expect(r.status).toBe(500);
      expect(await count('files')).toBe(files);
      expect(await count('audit_log', "action = 'FILE.UPLOADED'")).toBe(audits);
      expect((await store.list()).length).toBe(objects);
    });

    it('a failure after the object was written leaves a stray object but the next upload still succeeds', async () => {
      const spy = jest
        .spyOn(auditWriter, 'write')
        .mockRejectedValueOnce(new Error('commit failed'));
      const before = await store.list();
      const objects = before.length;
      const failed = await upload('manager');
      spy.mockRestore();
      expect(failed.status).toBe(500);
      const stray = (await store.list()).find((k) => !before.includes(k))!;
      expect((await store.list()).length).toBe(objects + 1);
      const again = await upload('manager');
      expect(again.status).toBe(201);
      expect((await store.list()).length).toBe(objects + 2);
      await store.remove(stray); // the orphan report test below counts stray objects
    });

    it('photo limit: 5 per record are stored, the 6th is refused; a deactivated photo frees a place', async () => {
      const ok: string[] = [];
      for (let i = 0; i < 5; i++) {
        const r = await photo('manager', 'REC-2');
        expect(r.status).toBe(201);
        ok.push(r.body.data.file_id);
      }
      const sixth = await photo('manager', 'REC-2');
      expect(sixth.status).toBe(400);
      expect(sixth.body.error.fields[0]).toMatchObject({ path: 'kind', code: 'RANGE' });
      // Another record and a non-photo kind have their own count.
      expect((await photo('manager', 'REC-1')).status).toBe(201);
      expect(
        (await upload('manager', { owner_ref: { type: 'test_record', id: 'REC-2' } })).status,
      ).toBe(201);
      await db.prisma.$executeRawUnsafe(`update files set is_active = false where id = '${ok[0]}'`);
      expect((await photo('manager', 'REC-2')).status).toBe(201);
    });

    it('uploads at the same time cannot pass the limit together', async () => {
      records.add('REC-3');
      const all = await Promise.all(Array.from({ length: 8 }, () => photo('admin', 'REC-3')));
      expect(all.filter((r) => r.status === 201)).toHaveLength(5);
      expect(all.filter((r) => r.status === 400)).toHaveLength(3);
      expect(await count('files', "owner_record_id = 'REC-3'")).toBe(5);
    });

    it('fails closed with CONFIG_MISSING when a CFG-062 value has no approved row', async () => {
      await db.prisma.$executeRaw`alter table settings disable trigger settings_no_update_delete`;
      await db.prisma
        .$executeRaw`update settings set effective_from = '2099-01-01' where setting_key = 'CFG-062.max_file_size_mb'`;
      const r = await upload('manager');
      await db.prisma
        .$executeRaw`update settings set effective_from = '2026-01-01' where setting_key = 'CFG-062.max_file_size_mb'`;
      await db.prisma.$executeRaw`alter table settings enable trigger settings_no_update_delete`;
      expect(r.status).toBe(503);
      expect(r.body.error.code).toBe('CONFIG_MISSING');
    });
  });

  describe('info and download', () => {
    let id: string;
    let bytes: Buffer;
    beforeAll(async () => {
      bytes = pdf(300);
      id = (await upload('manager', { owner_ref: { type: 'test_record', id: 'REC-2' } }, bytes))
        .body.data.file_id;
    });

    it('an allowed role gets the bytes and the metadata; no response carries a key, path or URL', async () => {
      const content = await call('GET', `/api/v1/files/${id}/content`, { role: 'manager' });
      expect(content.status).toBe(200);
      expect(Object.keys(content.body.data).sort()).toEqual([
        'content_base64',
        'file_id',
        'mime',
        'name',
        'size',
      ]);
      expect(Buffer.from(content.body.data.content_base64, 'base64').equals(bytes)).toBe(true);
      expect(content.body.data.name).toBe(`${id}.pdf`);
      const info = await call('GET', `/api/v1/files/${id}`, { role: 'manager' });
      expect(info.status).toBe(200);
      expect(info.body.data).toMatchObject({
        file_id: id,
        kind: 'document',
        owner_ref: { type: 'test_record', id: 'REC-2' },
        mime: 'application/pdf',
        size: 300,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      });
      for (const r of [content, info])
        expect(r.text.replace(content.body.data.content_base64, '')).not.toMatch(
          /files\/FIL|drive_file_id|https?:|\/tmp|\.\.\//,
        );
    });

    it('the owning record scope applies: supervisor sees REC-2 files only', async () => {
      expect(
        (await call('GET', `/api/v1/files/${id}/content`, { role: 'supervisor' })).status,
      ).toBe(200);
      const other = (await upload('manager', {}, pdf())).body.data.file_id;
      const r = await call('GET', `/api/v1/files/${other}/content`, { role: 'supervisor' });
      expect(r.status).toBe(404);
      expect((await call('GET', `/api/v1/files/${other}`, { role: 'supervisor' })).status).toBe(
        404,
      );
    });

    it('a role the matrix denies (officer) and a missing session are refused', async () => {
      expect((await call('GET', `/api/v1/files/${id}/content`, { role: 'officer' })).status).toBe(
        403,
      );
      expect((await call('GET', `/api/v1/files/${id}/content`)).status).toBe(401);
    });

    it('a deactivated file, an unknown id and a malformed id answer NOT_FOUND', async () => {
      const gone = (await upload('manager', {}, pdf())).body.data.file_id;
      await db.prisma.$executeRawUnsafe(`update files set is_active = false where id = '${gone}'`);
      for (const p of [gone, 'FIL-999999', 'FIL-1', '..%2F..%2Fetc%2Fpasswd'])
        expect((await call('GET', `/api/v1/files/${p}/content`, { role: 'admin' })).status).toBe(
          404,
        );
    });

    it('a file of an owner type nobody registered is opened by Admin only', async () => {
      const k = 'files/FIL-000777';
      await store.put(k, pdf());
      await db.prisma.$executeRaw`
        insert into files (id, drive_file_id, owner_record_type, owner_record_id, kind, mime, size)
        values ('FIL-000777', ${k}, 'unregistered_type', 'X-1', 'document', 'application/pdf', 64)`;
      expect(
        (await call('GET', '/api/v1/files/FIL-000777/content', { role: 'manager' })).status,
      ).toBe(404);
      expect(
        (await call('GET', '/api/v1/files/FIL-000777/content', { role: 'admin' })).status,
      ).toBe(200);
    });

    it('a stored object that no longer matches its sha256 is not served', async () => {
      const t = (await upload('manager', {}, pdf())).body.data.file_id;
      const key = `files/${t}`;
      await store.remove(key);
      await store.put(key, pdf(65));
      const r = await call('GET', `/api/v1/files/${t}/content`, { role: 'manager' });
      // EXTERNAL has no failure-envelope mapping yet (a global change, not made here): the default 500, no detail.
      expect(r.status).toBe(500);
      expect(r.text).not.toContain('sha');
    });
  });

  describe('orphan report (PERM-114, read-only)', () => {
    it('lists a file whose record is gone, a file without object, a stray object and unchecked owner types; deletes nothing', async () => {
      records.add('REC-GONE');
      const orphan = (await upload('admin', { owner_ref: { type: 'test_record', id: 'REC-GONE' } }))
        .body.data.file_id;
      records.delete('REC-GONE');
      const noObject = (await upload('admin')).body.data.file_id;
      await store.remove(`files/${noObject}`);
      await store.put('files/FIL-000900', pdf());
      const filesBefore = await count('files');
      const objectsBefore = await store.list();

      const r = await call('GET', '/api/v1/admin/files/orphans', { role: 'admin' });
      expect(r.status).toBe(200);
      const d = r.body.data;
      expect(d.files_without_owner.map((f: { file_id: string }) => f.file_id)).toEqual([orphan]);
      expect(d.files_without_owner[0].owner_ref).toEqual({ type: 'test_record', id: 'REC-GONE' });
      expect(d.files_without_object).toContain(noObject);
      expect(d.objects_without_row).toEqual(['FIL-000900']);
      expect(d.owner_types_unchecked).toEqual(['unregistered_type']);
      expect(d.truncated).toBe(false);
      expect(r.text).not.toMatch(/files\/|drive_file_id|https?:/);
      expect(await count('files')).toBe(filesBefore);
      expect(await store.list()).toEqual(objectsBefore);
    });

    it('is refused for every role but Admin, and without a session', async () => {
      for (const role of ['officer', 'supervisor', 'manager', 'senior'] as const)
        expect((await call('GET', '/api/v1/admin/files/orphans', { role })).status).toBe(403);
      expect((await call('GET', '/api/v1/admin/files/orphans')).status).toBe(401);
    });
  });
});

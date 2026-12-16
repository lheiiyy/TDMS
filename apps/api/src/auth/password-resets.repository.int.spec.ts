import 'reflect-metadata';
import { UnitOfWork } from '../database/unit-of-work.js';
import { setUpTestDatabase, type TestDatabase } from '../test-support/test-database.js';
import { PasswordResetsRepository } from './password-resets.repository.js';
import { SessionsRepository } from './sessions.repository.js';
import { hashToken, newSessionToken } from './tokens.js';
import { UsersRepository } from './users.repository.js';

// FS-17 PR 1, task 4: the only SQL on password_resets, and the users and sessions additions, against
// a real PostgreSQL. Synthetic values only.
describe('PasswordResetsRepository, UsersRepository and SessionsRepository for resets (integration)', () => {
  let db: TestDatabase;
  let uow: UnitOfWork;
  const resets = new PasswordResetsRepository();
  const users = new UsersRepository();
  const sessions = new SessionsRepository();
  let seq = 0;

  const one = async <T>(sql: string, ...args: unknown[]): Promise<T> =>
    (await db.prisma.$queryRawUnsafe<T[]>(sql, ...args))[0]!;

  async function addUser(over: { email?: string | null; status?: string } = {}): Promise<string> {
    seq += 1;
    const id = `USR-${String(seq).padStart(4, '0')}`;
    await db.prisma.$executeRaw`
      insert into users (id, hr_employee_no, short_name, role_code, password_hash, email, status)
      values (${id}, ${`93${String(seq).padStart(4, '0')}`}, ${'Synthetic ' + id}, 'officer',
              'not-a-real-hash', ${over.email === undefined ? null : over.email},
              ${over.status ?? 'active'})`;
    return id;
  }

  let rst = 0;
  const nextId = (): string => `RST-${String(++rst).padStart(6, '0')}`;

  beforeAll(async () => {
    db = await setUpTestDatabase();
    uow = new UnitOfWork(db.prisma);
  });
  afterAll(async () => {
    await db.drop();
  });

  it('create stores only the hash; expires 30 minutes after creation (database clock)', async () => {
    const u = await addUser();
    const token = newSessionToken();
    const id = nextId();
    await uow.run((tx) => resets.create(tx, { id, userId: u, tokenHash: hashToken(token) }));
    const row = await one<{ minutes: number; token_hash: Uint8Array; used_at: Date | null }>(
      `select extract(epoch from expires_at - created_at)::int / 60 as minutes, token_hash, used_at
       from password_resets where id = $1`,
      id,
    );
    expect(row.minutes).toBe(30);
    expect(Buffer.from(row.token_hash).equals(hashToken(token))).toBe(true);
    expect(row.used_at).toBeNull();
  });

  it('lockByTokenHash returns the row with the database time; unknown hash returns null', async () => {
    const u = await addUser();
    const hash = hashToken(newSessionToken());
    const id = nextId();
    await uow.run((tx) => resets.create(tx, { id, userId: u, tokenHash: hash }));
    const found = await uow.run((tx) => resets.lockByTokenHash(tx, hash));
    expect(found).toMatchObject({ id, userId: u, usedAt: null });
    expect(found!.expiresAt.getTime()).toBeGreaterThan(found!.now.getTime());
    expect(await uow.run((tx) => resets.lockByTokenHash(tx, hashToken('unknown')))).toBeNull();
  });

  it('consume wins once; a second consume of the same row returns false', async () => {
    const u = await addUser();
    const hash = hashToken(newSessionToken());
    const id = nextId();
    await uow.run((tx) => resets.create(tx, { id, userId: u, tokenHash: hash }));
    expect(await uow.run((tx) => resets.consume(tx, id))).toBe(true);
    expect(await uow.run((tx) => resets.consume(tx, id))).toBe(false);
  });

  it('two parallel consumes of the same row: exactly one wins', async () => {
    const u = await addUser();
    const id = nextId();
    await uow.run((tx) => resets.create(tx, { id, userId: u, tokenHash: hashToken(id) }));
    const both = await Promise.all([
      uow.run((tx) => resets.consume(tx, id)),
      new UnitOfWork(db.prisma).run((tx) => resets.consume(tx, id)),
    ]);
    expect(both.filter(Boolean)).toHaveLength(1);
  });

  it('an expired row cannot be consumed', async () => {
    const u = await addUser();
    const id = nextId();
    await uow.run((tx) => resets.create(tx, { id, userId: u, tokenHash: hashToken(id) }));
    await db.prisma.$executeRawUnsafe(
      `update password_resets set created_at = now() - interval '31 minutes',
         expires_at = now() - interval '1 minute' where id = $1`,
      id,
    );
    expect(await uow.run((tx) => resets.consume(tx, id))).toBe(false);
  });

  it("endEarlierUnused marks only that user's unused rows used; countRecent counts the last hour", async () => {
    const u = await addUser();
    const other = await addUser();
    const a = nextId();
    const b = nextId();
    const c = nextId();
    await uow.run(async (tx) => {
      await resets.create(tx, { id: a, userId: u, tokenHash: hashToken(a) });
      await resets.create(tx, { id: b, userId: u, tokenHash: hashToken(b) });
      await resets.create(tx, { id: c, userId: other, tokenHash: hashToken(c) });
    });
    await db.prisma.$executeRawUnsafe(
      `update password_resets set created_at = now() - interval '61 minutes',
         expires_at = now() - interval '31 minutes' where id = $1`,
      a,
    );
    expect(await uow.run((tx) => resets.countRecent(tx, u))).toBe(1);
    expect(await uow.run((tx) => resets.endEarlierUnused(tx, u))).toBe(2);
    const rows = await db.prisma.$queryRawUnsafe<{ id: string; used: boolean }[]>(
      `select id, used_at is not null as used from password_resets where id = any($1) order by id`,
      [a, b, c],
    );
    expect(rows).toEqual([
      { id: a, used: true },
      { id: b, used: true },
      { id: c, used: false },
    ]);
  });

  it('users: findActiveByEmail ignores case, skips deactivated users and users without email', async () => {
    const u = await addUser({ email: 'Mixed.Case@example.test' });
    await addUser({ email: 'gone@example.test', status: 'deactivated' });
    const found = await uow.run((tx) => users.findActiveByEmail(tx, 'mixed.case@example.test'));
    expect(found).toMatchObject({ id: u, email: 'Mixed.Case@example.test', status: 'active' });
    expect(await uow.run((tx) => users.findActiveByEmail(tx, 'gone@example.test'))).toBeNull();
    expect(await uow.run((tx) => users.findActiveByEmail(tx, 'none@example.test'))).toBeNull();
  });

  it('users: findMailRecipient returns the address and status at send time', async () => {
    const u = await addUser({ email: 'recipient@example.test' });
    expect(await uow.run((tx) => users.findMailRecipient(tx, u))).toEqual({
      email: 'recipient@example.test',
      status: 'active',
    });
    expect(await uow.run((tx) => users.findMailRecipient(tx, 'USR-9999'))).toBeNull();
  });

  it('sessions: endAllForUser ends every open session of that user and of no one else', async () => {
    const u = await addUser();
    const other = await addUser();
    const now = new Date();
    await uow.run(async (tx) => {
      await sessions.create(tx, hashToken(newSessionToken()), u, now);
      await sessions.create(tx, hashToken(newSessionToken()), u, now);
      await sessions.create(tx, hashToken(newSessionToken()), other, now);
    });
    expect(await uow.run((tx) => sessions.endAllForUser(tx, u, 'password_changed', now))).toBe(2);
    const open = await db.prisma.$queryRawUnsafe<{ user_id: string; n: number }[]>(
      `select user_id, count(*)::int as n from sessions where ended_at is null
       and user_id = any($1) group by user_id`,
      [u, other],
    );
    expect(open).toEqual([{ user_id: other, n: 1 }]);
    const reasons = await db.prisma.$queryRawUnsafe<{ ended_reason: string }[]>(
      `select distinct ended_reason from sessions where user_id = $1`,
      u,
    );
    expect(reasons).toEqual([{ ended_reason: 'password_changed' }]);
  });

  it('AUTH-HARDENING: findByTokenHash reads without a lock; unknown hash gives null', async () => {
    const u = await addUser();
    const hash = hashToken(newSessionToken());
    const id = nextId();
    await uow.run((tx) => resets.create(tx, { id, userId: u, tokenHash: hash }));
    expect(await uow.run((tx) => resets.findByTokenHash(tx, hash))).toEqual({ id, userId: u });
    expect(await uow.run((tx) => resets.findByTokenHash(tx, hashToken('nope')))).toBeNull();
  });

  it('AUTH-HARDENING: a reset that expires while the row lock is waited for is refused', async () => {
    const u = await addUser();
    const hash = hashToken(newSessionToken());
    const id = nextId();
    await uow.run((tx) => resets.create(tx, { id, userId: u, tokenHash: hash }));
    await db.prisma.$executeRawUnsafe(
      `update password_resets set expires_at = now() + interval '1 second' where id = $1`,
      id,
    );
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const lockedP = new Promise<void>((r) => (locked = r));
    // Transaction A holds the row lock; B starts (its now() is fixed) and waits for the lock.
    const a = db.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`select id from password_resets where id = ${id} for update`;
      locked();
      await hold;
    });
    await lockedP;
    const b = uow.run(async (tx) => {
      const row = await resets.lockByTokenHash(tx, hash);
      return { row, consumed: row ? await resets.consume(tx, id) : null };
    });
    await new Promise((r) => setTimeout(r, 1500));
    release();
    await a;
    const result = await b;
    // The real time after the wait is past expires_at: the lock read shows it and consume refuses.
    expect(result.row!.now.getTime()).toBeGreaterThanOrEqual(result.row!.expiresAt.getTime());
    expect(result.consumed).toBe(false);
  });
});

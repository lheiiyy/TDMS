import { AuditWriter } from '../database/audit.writer.js';
import { IdCounterRepository } from '../database/id-counter.repository.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { BackupRepository } from './backup.repository.js';
import { BackupService } from './backup.service.js';
import type { FileStore } from '../files/file-store.port.js';
import { FixedClock } from '../settings/clock.port.js';
import { SETTING_DEFINITIONS, SettingRegistry } from '../settings/setting-registry.js';
import { SettingsRepository } from '../settings/settings.repository.js';
import { SettingsService } from '../settings/settings.service.js';

/** What the kit needs of a test database (the shape of test-support's KitDatabase, without importing it). */
export interface KitDatabase {
  url: string;
  prisma: ConstructorParameters<typeof UnitOfWork>[0];
}

/** The services of the FS-26 backup over one test database (the way the Nest module wires them). */
export function backupKit(db: KitDatabase, store: FileStore) {
  const uow = new UnitOfWork(db.prisma);
  const audit = new AuditWriter();
  const ids = new IdService(new IdCounterRepository());
  const clock = new FixedClock('2026-12-21');
  const settings = new SettingsService(
    uow,
    new SettingsRepository(),
    new SettingRegistry(SETTING_DEFINITIONS, []),
    clock,
    audit,
    ids,
  );
  const repo = new BackupRepository(db.url);
  const service = new BackupService(repo, store, settings, clock, uow, audit, ids);
  return { uow, audit, ids, clock, settings, repo, service };
}

/**
 * Sets CFG-093 (how many backups are kept) in a test database: a new version that supersedes the current one, dated
 * the day after it (or today when there is none). Moves the fixed clock to that date and returns it (yyyy-mm-dd).
 */
export async function setRetention(
  db: KitDatabase,
  kit: ReturnType<typeof backupKit>,
  value: string,
): Promise<string> {
  const head = (
    await db.prisma.$queryRawUnsafe<{ id: string; day: string }[]>(
      `select id, to_char(effective_from, 'YYYY-MM-DD') as day from settings where setting_key = 'CFG-093'
        order by effective_from desc, id desc limit 1`,
    )
  )[0];
  let day = kit.clock.today();
  if (head) {
    const next = new Date(`${head.day}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    day = next.toISOString().slice(0, 10);
  }
  kit.clock.set(day);
  await kit.settings.save({
    key: 'CFG-093',
    value,
    effectiveFrom: day,
    supersedesId: head?.id ?? null,
    userId: null,
  });
  return day;
}

/** A few rows in tables that have no other prerequisite, so every table type is restored. */
export async function seedRows(db: KitDatabase): Promise<void> {
  await db.prisma.$executeRawUnsafe(
    `insert into regions (id, name) values ('REG-0001','North'),('REG-0002','South')`,
  );
  await db.prisma.$executeRawUnsafe(
    `insert into brands (id, code, name, colour) values ('BRD-0001','AB','Alpha','#112233'),('BRD-0002','CD','Beta',null)`,
  );
  await db.prisma.$executeRawUnsafe(
    `insert into error_log (environment, error_class, message, payload) values ('test','Error','boom','{"a":[1,2]}'::jsonb)`,
  );
}

import { Injectable } from '@nestjs/common';
import { errors } from '@tdms/shared';
import { assertTransaction, type Transaction } from '../database/transaction.js';

export interface BundleRow {
  id: string;
  bundle_key: string;
  version_no: number;
  effective_from: string;
  set_by: string | null;
  reason: string | null;
  supersedes_id: string | null;
}

export interface BundleMemberRow {
  id: string;
  bundle_version_id: string;
  setting_key: string;
  setting_version_id: string;
}

/** A member with the value exactly as it was saved (from the pinned settings version). */
export interface BundleMemberValue {
  setting_key: string;
  setting_version_id: string;
  value: string;
  value_type: string;
  effective_from: string;
}

const COLUMNS = `id, bundle_key, version_no, to_char(effective_from, 'YYYY-MM-DD') as effective_from,
  set_by, reason, supersedes_id`;

/** The only place with SQL on `settings_bundles` and `settings_bundle_members` (layers). */
@Injectable()
export class BundlesRepository {
  async headOf(tx: Transaction, bundleKey: string): Promise<BundleRow | null> {
    assertTransaction(tx, 'BundlesRepository.headOf');
    const rows = await tx.$queryRawUnsafe<BundleRow[]>(
      `select ${COLUMNS} from settings_bundles where bundle_key = $1 order by version_no desc limit 1`,
      bundleKey,
    );
    return rows[0] ?? null;
  }

  async effectiveOn(tx: Transaction, bundleKey: string, date: string): Promise<BundleRow | null> {
    assertTransaction(tx, 'BundlesRepository.effectiveOn');
    const rows = await tx.$queryRawUnsafe<BundleRow[]>(
      `select ${COLUMNS} from settings_bundles where bundle_key = $1 and effective_from <= $2::date
       order by effective_from desc, version_no desc limit 1`,
      bundleKey,
      date,
    );
    return rows[0] ?? null;
  }

  async byId(tx: Transaction, id: string): Promise<BundleRow | null> {
    assertTransaction(tx, 'BundlesRepository.byId');
    const rows = await tx.$queryRawUnsafe<BundleRow[]>(
      `select ${COLUMNS} from settings_bundles where id = $1`,
      id,
    );
    return rows[0] ?? null;
  }

  /** Members of one bundle version, with the stored value of each pinned settings version. */
  async membersOf(tx: Transaction, bundleVersionId: string): Promise<BundleMemberValue[]> {
    assertTransaction(tx, 'BundlesRepository.membersOf');
    return tx.$queryRawUnsafe<BundleMemberValue[]>(
      `select m.setting_key, m.setting_version_id, s.value, s.value_type,
              to_char(s.effective_from, 'YYYY-MM-DD') as effective_from
       from settings_bundle_members m
       join settings s on s.id = m.setting_version_id and s.setting_key = m.setting_key
       where m.bundle_version_id = $1 order by m.setting_key`,
      bundleVersionId,
    );
  }

  /** Serialises savers of one bundle key until the transaction ends. */
  async lockKey(tx: Transaction, bundleKey: string): Promise<void> {
    assertTransaction(tx, 'BundlesRepository.lockKey');
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${'bundles:' + bundleKey}))`;
  }

  /** Inserts one bundle version. A unique key taken by a concurrent saver gives CONFLICT. */
  async insertVersion(tx: Transaction, row: BundleRow): Promise<BundleRow> {
    assertTransaction(tx, 'BundlesRepository.insertVersion');
    const saved = await tx.$queryRawUnsafe<BundleRow[]>(
      `insert into settings_bundles (id, bundle_key, version_no, effective_from, set_by, reason, supersedes_id)
       values ($1, $2, $3, $4::date, $5, $6, $7)
       on conflict do nothing
       returning ${COLUMNS}`,
      row.id,
      row.bundle_key,
      row.version_no,
      row.effective_from,
      row.set_by,
      row.reason,
      row.supersedes_id,
    );
    if (saved[0]) return saved[0];
    throw errors.conflict(await this.headOf(tx, row.bundle_key));
  }

  async insertMember(tx: Transaction, row: BundleMemberRow): Promise<void> {
    assertTransaction(tx, 'BundlesRepository.insertMember');
    await tx.$executeRaw`insert into settings_bundle_members (id, bundle_version_id, setting_key, setting_version_id)
      values (${row.id}, ${row.bundle_version_id}, ${row.setting_key}, ${row.setting_version_id})`;
  }
}

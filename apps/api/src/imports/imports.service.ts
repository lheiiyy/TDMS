import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { errors, hrMasterlistRules, importRules as rules, masterImportRules } from '@tdms/shared';
import { BackupService } from '../backup/backup.service.js';
import { AuditWriter } from '../database/audit.writer.js';
import { HistoryWriter } from '../database/history.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { FileStore, storageKeyOf } from '../files/file-store.port.js';
import { FilesRepository } from '../files/files.repository.js';
import { Clock } from '../settings/clock.port.js';
import { ImporterRegistry, type ImportActor, type ImporterPort } from './importer.port.js';
import { ImportsRepository, type BatchRow, type ImportRowRow } from './imports.repository.js';

const ENTITY = 'import_batch';

/** One imported account's one-time password (FS-37): only in the commit response of the call that created it. */
export interface TemporaryPassword {
  legacy_ref: string;
  user_id: string;
  temporary_password: string;
}
export type CommitResult = BatchDetail & { temporary_passwords?: TemporaryPassword[] };
const SEE_ALL = 'Only the uploader, an Admin or a FLAG-001 holder can open this import.';
const ADMIN_KIND = 'Only an Admin can run a TDD team or HR masterlist import.';

export interface BatchView {
  id: string;
  kind: rules.ImportKind;
  status: rules.BatchStatus;
  file_name: string | null;
  row_count: number;
  uploaded_by: string;
  submitted_by: string | null;
  verified_by: string | null;
  reject_reason: string | null;
  backup_id: string | null;
  row_version: number;
  created_at: string;
  updated_at: string;
}

/** The review report: counts per row status and the rejected rows (row number and codes, never cell values). */
export interface ReportView {
  counts: rules.RowCounts;
  rejected: { row_no: number; errors: rules.RowError[] }[];
  can_submit: boolean;
  /** FS-32: counts per outcome and the checksum of the source rows; null for a kind with no master contract. */
  summary: ImportSummary | null;
  /** FS-38: the signed reconciliation of an `hr_employee` batch; null for any other kind. */
  reconciliation: hrMasterlistRules.Reconciliation | null;
}

/**
 * FS-32 (S4 A): `new` rows would be (or were) created, `unchanged` rows already have their record (`legacy_ref`),
 * `rejected` rows are invalid, `skipped` rows were set aside. `checksum` is the SHA-256 of the canonical rows
 * (`masterImportRules.canonicalRowsText`), equal in the dry run and in the commit result.
 */
export interface ImportSummary {
  new: number;
  unchanged: number;
  rejected: number;
  skipped: number;
  checksum: string;
}

export interface BatchDetail extends BatchView {
  report: ReportView;
}

export interface RowView {
  id: string;
  row_no: number;
  values: Record<string, string>;
  row_status: rules.RowStatus;
  errors: rules.RowError[];
  decision: rules.Decision | null;
  legacy_ref: string | null;
  created_record_type: string | null;
  created_record_id: string | null;
  row_version: number;
}

export interface CursorPage {
  mode: 'cursor';
  page: null;
  page_size: number;
  total: null;
  has_more: boolean;
  next_cursor: string | null;
}

const batchView = (b: BatchRow): BatchView => ({
  id: b.id,
  kind: b.kind,
  status: b.status,
  file_name: b.file_name,
  row_count: b.row_count,
  uploaded_by: b.uploaded_by,
  submitted_by: b.submitted_by,
  verified_by: b.verified_by,
  reject_reason: b.reject_reason,
  backup_id: b.backup_id,
  row_version: b.row_version,
  created_at: b.created_at,
  updated_at: b.updated_at,
});

const rowView = (r: ImportRowRow): RowView => ({
  id: r.id,
  row_no: r.row_no,
  values: r.raw,
  row_status: r.row_status,
  errors: r.errors,
  decision: r.decision,
  legacy_ref: r.legacy_ref,
  created_record_type: r.created_record_type,
  created_record_id: r.created_record_id,
  row_version: r.row_version,
});

interface Checked {
  rowStatus: rules.RowStatus;
  errors: rules.RowError[];
  legacyKey: string | null;
}

/**
 * The import owner (FS-31; ENT-047; WF-009). A batch is started, a CSV is uploaded into rows, the dry run validates
 * each row through the kind's importer and writes only `import_rows`, the owner fixes or skips rows, submits, a
 * decider verifies, and the commit writes the records through the importer in one transaction after a backup
 * (AD-14). Re-running a file creates nothing: a row whose `legacy_ref` key already has a record is reported as
 * already imported. Every change has its audit row (ids and counts only, never cell values) in the same transaction.
 */
/** An explicit transaction timeout for the 5,000-row cap (the default of 5 s is too short for a full batch). */
const BULK = { timeoutMs: 120_000 } as const;

@Injectable()
export class ImportsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: ImportsRepository,
    private readonly importers: ImporterRegistry,
    private readonly backups: BackupService,
    private readonly audit: AuditWriter,
    private readonly history: HistoryWriter,
    private readonly ids: IdService,
    private readonly clock: Clock,
    private readonly files: FilesRepository,
    private readonly store: FileStore,
  ) {}

  // ------------------------------------------------------------------------------------------ helpers

  private importerFor(kind: rules.ImportKind): ImporterPort {
    const importer = this.importers.get(kind);
    if (!importer)
      throw errors.validation([
        { path: 'kind', code: 'VALUE', message: 'No importer is installed for this kind.' },
      ]);
    return importer;
  }

  private async decider(tx: Transaction, actor: ImportActor): Promise<rules.Decider> {
    const u = await this.repo.getUser(tx, actor.userId);
    if (!u || u.status !== 'active')
      throw errors.forbidden('You do not have permission to do this.');
    return { userId: u.id, roleCode: u.role_code, execomOfficer: u.execom_officer };
  }

  private canSee(b: BatchRow, who: rules.Decider): boolean {
    // FLAG-001 confers no view right beyond the trainee import it decides (PERMISSIONS §6).
    return (
      who.roleCode === 'admin' ||
      b.uploaded_by === who.userId ||
      (who.execomOfficer && b.kind === 'trainee')
    );
  }

  /** FS-37: a `tdd_team` import is for an Admin only (FORBIDDEN), because its dry run reveals who already exists. */
  private assertKindAllowed(kind: rules.ImportKind, who: rules.Decider): void {
    if (!rules.mayUseKind(kind, who.roleCode)) throw errors.forbidden(ADMIN_KIND);
  }

  /**
   * Loads (and locks) a batch the caller may see; anyone else gets NOT_FOUND (no hint that it exists). An uploader who
   * is no longer an Admin is refused on an Admin-only kind, so every action and read of one batch is covered here.
   */
  private async load(
    tx: Transaction,
    id: string,
    who: rules.Decider,
    lock: boolean,
  ): Promise<BatchRow> {
    if (!rules.IMPORT_ID_PATTERN.test(id)) throw errors.notFound();
    const b = await this.repo.getBatch(tx, id, lock);
    if (!b || !this.canSee(b, who)) throw errors.notFound();
    this.assertKindAllowed(b.kind, who);
    return b;
  }

  /** The uploader or an Admin may change a batch before it is submitted (WORKFLOWS: submitter before submit). */
  private assertOwner(b: BatchRow, who: rules.Decider): void {
    if (who.roleCode !== 'admin' && b.uploaded_by !== who.userId) throw errors.forbidden(SEE_ALL);
  }

  private assertVersion(b: BatchRow, rowVersion: number): void {
    if (b.row_version !== rowVersion) throw errors.conflict(batchView(b));
  }

  private assertMove(b: BatchRow, to: rules.BatchStatus): void {
    if (!rules.canTransition(b.status, to))
      throw errors.conflict(batchView(b), `The import is ${b.status}; it cannot move to ${to}.`);
  }

  private async note(
    tx: Transaction,
    b: BatchRow,
    actor: ImportActor,
    a: { action: string; to?: rules.BatchStatus; value?: Record<string, unknown>; reason?: string },
  ): Promise<void> {
    if (a.to !== undefined)
      await this.history.writeStatus(tx, {
        id: await this.ids.allocate('HIS', undefined, tx),
        entity: ENTITY,
        recordId: b.id,
        fromStatus: b.status,
        toStatus: a.to,
        effectiveDate: this.clock.today(),
        remark: a.reason ?? null,
        userId: actor.userId,
      });
    await this.audit.write(tx, {
      id: await this.ids.allocate('AUD', undefined, tx),
      action: a.action,
      entity: ENTITY,
      recordId: b.id,
      newValue: { kind: b.kind, ...(a.to ? { status: a.to } : {}), ...a.value },
      userId: actor.userId,
      hrEmployeeNo: actor.hrEmployeeNo,
      reason: a.reason ?? null,
    });
  }

  /** Runs the importer on one row's raw values. Reads only. */
  private async check(
    tx: Transaction,
    importer: ImporterPort,
    raw: Record<string, string>,
  ): Promise<Checked> {
    const res = await importer.validate(raw, tx);
    if (!res.errors.every(rules.isRowError))
      throw errors.server('An importer returned a malformed row problem.');
    const found = [...res.errors];
    let legacyKey: string | null = null;
    if (res.legacyRef === null) found.push({ field: 'legacy_ref', code: 'REQUIRED' });
    else {
      legacyKey = rules.legacyRefKey(importer.kind, res.legacyRef);
      if (legacyKey === null) found.push({ field: 'legacy_ref', code: 'FORMAT' });
    }
    const existing =
      found.length === 0 && legacyKey !== null ? await importer.findExisting(legacyKey, tx) : null;
    return {
      rowStatus: rules.rowStatusAfterValidation({
        errors: found,
        alreadyImported: existing !== null,
      }),
      errors: found,
      legacyKey,
    };
  }

  private async report(tx: Transaction, b: BatchRow): Promise<ReportView> {
    const counts = await this.repo.counts(tx, b.id);
    return {
      counts,
      rejected: await this.repo.rejectedRows(tx, b.id),
      can_submit: rules.canTransition(b.status, 'submitted') && rules.canSubmit(counts),
      summary: await this.summary(tx, b, counts),
      reconciliation: await this.reconciliation(tx, b, counts),
    };
  }

  /**
   * FS-38: source rows against created, matched, unchanged, review, rejected, skipped and pending, with the SHA-256 of
   * the uploaded copy. Counts and codes only (no cell value). Leo signs the report outside the system (plan L(e)).
   */
  private async reconciliation(
    tx: Transaction,
    b: BatchRow,
    counts: rules.RowCounts,
  ): Promise<hrMasterlistRules.Reconciliation | null> {
    if (b.kind !== 'hr_employee') return null;
    const importer = this.importerFor(b.kind);
    const rows = await this.repo.allRows(tx, b.id);
    const tally = (await importer.tally?.(rows, tx)) ?? { created: 0, matched: 0 };
    // A skipped row keeps the problems it had when it was set aside, so it is counted by cause: an ambiguous match
    // is `review`, any other problem is `rejected`, and only a row set aside with no problem is `skipped`.
    const open = rows.filter((r) => r.row_status === 'invalid' || r.row_status === 'skipped');
    const review = open.filter((r) => r.errors.some(hrMasterlistRules.isReviewError)).length;
    const rejected = open.filter(
      (r) => r.errors.length > 0 && !r.errors.some(hrMasterlistRules.isReviewError),
    ).length;
    return hrMasterlistRules.reconcile({
      sourceRows: b.row_count,
      created: tally.created,
      matched: tally.matched,
      unchanged: counts.already_imported,
      review,
      rejected,
      skipped:
        counts.skipped -
        open.filter((r) => r.row_status === 'skipped' && r.errors.length > 0).length,
      pending: counts.pending,
      sha256: b.file_sha256,
    });
  }

  private async summary(
    tx: Transaction,
    b: BatchRow,
    counts: rules.RowCounts,
  ): Promise<ImportSummary | null> {
    if (!masterImportRules.isMasterKind(b.kind) || b.row_count === 0) return null;
    const rows = await this.repo.allRows(tx, b.id);
    const text = masterImportRules.canonicalRowsText(
      b.kind,
      rows.map((r) => r.raw),
    );
    return {
      new: counts.valid + counts.committed,
      unchanged: counts.already_imported,
      rejected: counts.invalid,
      skipped: counts.skipped,
      checksum: createHash('sha256').update(text, 'utf8').digest('hex'),
    };
  }

  private async detail(tx: Transaction, b: BatchRow): Promise<BatchDetail> {
    return { ...batchView(b), report: await this.report(tx, b) };
  }

  // ------------------------------------------------------------------------------------------- actions

  /** `import.start`: creates an empty batch for a kind that has an importer and the caller may use. Audit `IMPORT.STARTED`. */
  async start(body: unknown, actor: ImportActor): Promise<BatchDetail> {
    const checked = rules.checkStartBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    this.importerFor(checked.value.kind);
    return this.uow.run(async (tx) => {
      this.assertKindAllowed(checked.value.kind, await this.decider(tx, actor));
      const id = await this.ids.allocate('IMP', undefined, tx);
      await this.repo.insertBatch(tx, { id, kind: checked.value.kind, userId: actor.userId });
      const b = (await this.repo.getBatch(tx, id, true))!;
      await this.history.writeStatus(tx, {
        id: await this.ids.allocate('HIS', undefined, tx),
        entity: ENTITY,
        recordId: id,
        fromStatus: null,
        toStatus: 'uploaded',
        effectiveDate: this.clock.today(),
        userId: actor.userId,
      });
      await this.note(tx, { ...b, status: 'uploaded' }, actor, { action: 'IMPORT.STARTED' });
      return this.detail(tx, b);
    });
  }

  /**
   * `import.upload`: `{file_name, csv}`. Parses the text (L3 A: CSV only), checks the importer's columns and stores
   * the rows as raw text with status `pending`. One file per batch. Audit `IMPORT.UPLOADED` (counts only).
   */
  async upload(id: string, body: unknown, actor: ImportActor): Promise<BatchDetail> {
    const checked = rules.checkUploadBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const parsed = rules.parseCsv(checked.value.csv);
    if (!parsed.ok)
      throw errors.validation([
        {
          path: 'csv',
          code: parsed.code === 'TOO_MANY_ROWS' || parsed.code === 'TOO_LONG' ? 'LENGTH' : 'FORMAT',
          message: `The file cannot be read (${parsed.code.toLowerCase()}${parsed.line ? `, line ${parsed.line}` : ''}).`,
        },
      ]);
    const csv = parsed.value;
    // The FIL id comes from its own short transaction (as in FilesService.upload), so a stray object is never
    // overwritten by a later upload if this transaction fails after the object was written.
    const fileId = await this.uow.run((tx) => this.ids.allocate('FIL', undefined, tx));
    return this.uow.run(async (tx) => {
      const who = await this.decider(tx, actor);
      const b = await this.load(tx, id, who, true);
      this.assertOwner(b, who);
      if (b.status !== 'uploaded' || b.file_sha256 !== null)
        throw errors.conflict(batchView(b), 'This import already has a file.');
      const importer = this.importerFor(b.kind);
      const missing = importer.columns.filter((c) => !csv.header.includes(c));
      if (missing.length > 0)
        throw errors.validation(
          missing.map((c) => ({
            path: `csv.${c}`,
            code: 'REQUIRED',
            message: 'Column is missing.',
          })),
        );
      const flat = (h: string): string => h.toLowerCase().replace(/[^a-z0-9]/g, '');
      const refusedFlat = new Set((importer.refusedColumns ?? []).map(flat));
      const allowed = new Set([...importer.columns, ...(importer.optionalColumns ?? [])]);
      const refused = csv.header.filter(
        (h) => refusedFlat.has(flat(h)) || (importer.strictColumns === true && !allowed.has(h)),
      );
      if (refused.length > 0)
        throw errors.validation(
          refused.map((c) => ({
            path: `csv.${c}`,
            code: 'NOT_ALLOWED',
            message: 'This column is not allowed for this kind of import.',
          })),
        );
      const csvBytes = new TextEncoder().encode(checked.value.csv);
      const sha256 = createHash('sha256').update(csvBytes).digest('hex');
      const rowIds = await this.ids.allocateMany('IMR', undefined, csv.rows.length, tx);
      const rowNo = csv.rows.length;
      await this.repo.insertRows(
        tx,
        b.id,
        csv.rows.map((raw, i) => ({ id: rowIds[i]!, rowNo: i + 1, raw })),
      );
      // The original CSV is kept through the FileStore (plan L3 A / T2). The batch link is the `files` row
      // (owner_record_type 'import_batch', owner_record_id = the batch id); a row fix never touches it.
      const storageKey = storageKeyOf(fileId);
      await this.files.insert(tx, {
        id: fileId,
        storageKey,
        ownerType: ENTITY,
        ownerId: b.id,
        kind: 'import_csv',
        mime: 'text/csv',
        size: csvBytes.length,
        sha256,
        userId: actor.userId,
      });
      await this.store.put(storageKey, csvBytes);
      await this.repo.setUpload(tx, b.id, {
        fileName: checked.value.fileName,
        sha256,
        rowCount: rowNo,
        userId: actor.userId,
      });
      await this.note(tx, b, actor, {
        action: 'IMPORT.UPLOADED',
        value: { rows: rowNo, columns: csv.header.length, file_sha256: sha256 },
      });
      return this.detail(tx, (await this.repo.getBatch(tx, b.id, false))!);
    }, BULK);
  }

  /**
   * `import.validate` (the dry run): checks every row that is not skipped through the importer and records the result
   * on `import_rows` only. No target table is written. May be run again after fixes. Audit `IMPORT.VALIDATED`.
   */
  async validate(id: string, actor: ImportActor): Promise<BatchDetail> {
    return this.uow.run(async (tx) => {
      const who = await this.decider(tx, actor);
      const b = await this.load(tx, id, who, true);
      this.assertOwner(b, who);
      this.assertMove(b, 'validated');
      if (b.row_count === 0)
        throw errors.validation([
          { path: 'file', code: 'REQUIRED', message: 'Upload a file first.' },
        ]);
      const importer = this.importerFor(b.kind);
      const seen = new Set<string>();
      const seenNatural = new Set<string>();
      const results: Parameters<ImportsRepository['updateRowChecks']>[1] = [];
      for (const row of await this.repo.allRows(tx, b.id)) {
        if (row.row_status === 'skipped') continue;
        const c = await this.check(tx, importer, row.raw);
        if (c.legacyKey !== null) {
          if (seen.has(c.legacyKey) && c.errors.length === 0) {
            c.errors.push({ field: 'legacy_ref', code: 'DUPLICATE' });
            c.rowStatus = 'invalid';
          }
          seen.add(c.legacyKey);
        }
        // FS-32: two rows of one file that would take the same code or name (flagged on the later row).
        // A row that is already imported writes nothing, so it reserves no natural key.
        if (c.errors.length === 0 && c.rowStatus !== 'already_imported')
          for (const nk of importer.naturalKeys?.(row.raw) ?? []) {
            if (seenNatural.has(nk.key)) {
              c.errors.push({ field: nk.field, code: nk.code ?? 'DUPLICATE' });
              c.rowStatus = 'invalid';
            } else seenNatural.add(nk.key);
          }
        results.push({
          id: row.id,
          rowStatus: c.rowStatus,
          errors: c.errors,
          legacyRef: c.legacyKey,
        });
      }
      await this.repo.updateRowChecks(tx, results);
      await this.repo.setStatus(tx, b.id, { status: 'validated', userId: actor.userId });
      const counts = await this.repo.counts(tx, b.id);
      await this.note(tx, b, actor, {
        action: 'IMPORT.VALIDATED',
        to: 'validated',
        value: { counts },
      });
      return this.detail(tx, (await this.repo.getBatch(tx, b.id, false))!);
    }, BULK);
  }

  /** `import.rows.fix` / `skip` / `accept`: `{row_version, decision, values?}` on one row, before submit. */
  async patchRow(id: string, rowId: string, body: unknown, actor: ImportActor): Promise<RowView> {
    const checked = rules.checkRowPatchBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const patch = checked.value;
    if (!rules.ROW_ID_PATTERN.test(rowId)) throw errors.notFound();
    return this.uow.run(async (tx) => {
      const who = await this.decider(tx, actor);
      const b = await this.load(tx, id, who, true);
      this.assertOwner(b, who);
      if (!rules.isEditable(b.status))
        throw errors.conflict(batchView(b), 'The rows of a submitted import cannot change.');
      const row = await this.repo.getRow(tx, b.id, rowId, true);
      if (!row) throw errors.notFound();
      if (row.row_version !== patch.rowVersion) throw errors.conflict(rowView(row));
      let next: { rowStatus: rules.RowStatus; errors: rules.RowError[]; legacyRef: string | null };
      let raw: Record<string, string> | undefined;
      if (patch.decision === 'skip') {
        next = { rowStatus: 'skipped', errors: row.errors, legacyRef: row.legacy_ref };
      } else {
        if (patch.decision === 'fix') {
          const unknown = Object.keys(patch.values).filter((k) => !Object.hasOwn(row.raw, k));
          if (unknown.length > 0)
            throw errors.validation(
              unknown.map((k) => ({
                path: `values.${k.slice(0, 40)}`,
                code: 'VALUE',
                message: 'Not a column of this file.',
              })),
            );
          raw = { ...row.raw, ...patch.values };
        }
        const c = await this.check(tx, this.importerFor(b.kind), raw ?? row.raw);
        if (
          c.legacyKey !== null &&
          c.errors.length === 0 &&
          (await this.repo.keyTaken(tx, b.id, c.legacyKey, row.id))
        ) {
          c.errors.push({ field: 'legacy_ref', code: 'DUPLICATE' });
          c.rowStatus = 'invalid';
        }
        const importer = this.importerFor(b.kind);
        if (c.errors.length === 0 && c.rowStatus !== 'already_imported' && importer.naturalKeys) {
          // FS-32: the same natural key as another row of this file (rows that are skipped, invalid or already imported do not count).
          const mine = new Set(importer.naturalKeys(raw ?? row.raw).map((k) => k.key));
          for (const other of await this.repo.allRows(tx, b.id)) {
            if (
              other.id === row.id ||
              other.row_status === 'skipped' ||
              other.row_status === 'invalid' ||
              other.row_status === 'already_imported'
            )
              continue;
            const hit = importer.naturalKeys(other.raw).find((k) => mine.has(k.key));
            if (hit) {
              c.errors.push({ field: hit.field, code: hit.code ?? 'DUPLICATE' });
              c.rowStatus = 'invalid';
              break;
            }
          }
        }
        next = { rowStatus: c.rowStatus, errors: c.errors, legacyRef: c.legacyKey };
      }
      await this.repo.updateRow(tx, row.id, { ...next, raw, decision: patch.decision });
      await this.repo.bumpBatch(tx, b.id, actor.userId);
      await this.note(tx, b, actor, {
        action: patch.decision === 'skip' ? 'IMPORT.ROW_SKIPPED' : 'IMPORT.ROW_FIXED',
        value: {
          row_no: row.row_no,
          row_id: row.id,
          decision: patch.decision,
          ...(patch.decision === 'fix' ? { columns: Object.keys(patch.values) } : {}),
        },
      });
      return rowView((await this.repo.getRow(tx, b.id, row.id, false))!);
    });
  }

  /** `import.submit`: RULE-091, every row valid, already imported or skipped. Audit `IMPORT.SUBMITTED`. */
  async submit(id: string, body: unknown, actor: ImportActor): Promise<BatchDetail> {
    const checked = rules.checkVersionBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    return this.uow.run(async (tx) => {
      const who = await this.decider(tx, actor);
      const b = await this.load(tx, id, who, true);
      this.assertOwner(b, who);
      this.assertVersion(b, checked.value.rowVersion);
      this.assertMove(b, 'submitted');
      const counts = await this.repo.counts(tx, b.id);
      if (!rules.canSubmit(counts))
        throw errors.blockedByRule(
          rules.RULE_REVIEW_FIRST,
          'Every row must be valid, already imported or skipped before the import is submitted.',
        );
      await this.repo.setStatus(tx, b.id, {
        status: 'submitted',
        userId: actor.userId,
        submittedBy: actor.userId,
      });
      await this.note(tx, b, actor, {
        action: 'IMPORT.SUBMITTED',
        to: 'submitted',
        value: { counts },
      });
      return this.detail(tx, (await this.repo.getBatch(tx, b.id, false))!);
    }, BULK);
  }

  private assertMayDecide(b: BatchRow, who: rules.Decider): void {
    const v = rules.mayDecide(b.kind, who, b.submitted_by, b.uploaded_by);
    if (v.allowed) return;
    throw v.ruleId === null
      ? errors.forbidden(v.message)
      : errors.blockedByRule(v.ruleId, v.message);
  }

  /** `import.verify`: a trainee import by a FLAG-001 holder who did not submit it; any other kind by an Admin. */
  async verify(id: string, body: unknown, actor: ImportActor): Promise<BatchDetail> {
    const checked = rules.checkVersionBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    return this.uow.run(async (tx) => {
      const who = await this.decider(tx, actor);
      const b = await this.load(tx, id, who, true);
      this.assertMayDecide(b, who);
      this.assertVersion(b, checked.value.rowVersion);
      this.assertMove(b, 'verified');
      await this.repo.setStatus(tx, b.id, {
        status: 'verified',
        userId: actor.userId,
        verifiedBy: actor.userId,
      });
      await this.note(tx, b, actor, { action: 'IMPORT.VERIFIED', to: 'verified' });
      return this.detail(tx, (await this.repo.getBatch(tx, b.id, false))!);
    }, BULK);
  }

  /** `import.reject`: `{row_version, reason}`; a rejected batch is closed and writes nothing. Audit `IMPORT.REJECTED`. */
  async reject(id: string, body: unknown, actor: ImportActor): Promise<BatchDetail> {
    const checked = rules.checkRejectBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    return this.uow.run(async (tx) => {
      const who = await this.decider(tx, actor);
      const b = await this.load(tx, id, who, true);
      this.assertMayDecide(b, who);
      this.assertVersion(b, checked.value.rowVersion);
      this.assertMove(b, 'rejected');
      await this.repo.setStatus(tx, b.id, {
        status: 'rejected',
        userId: actor.userId,
        rejectReason: checked.value.reason,
      });
      await this.note(tx, b, actor, {
        action: 'IMPORT.REJECTED',
        to: 'rejected',
        reason: checked.value.reason,
      });
      return this.detail(tx, (await this.repo.getBatch(tx, b.id, false))!);
    });
  }

  /**
   * `import.commit`: AD-14, a backup first (no backup, no commit), then one transaction: every `valid` row is created
   * through the importer with the acting user, a row whose key already has a record is left alone, the batch becomes
   * `recorded`. Any failure rolls the whole batch back. Audit `IMPORT.COMMITTED` (counts and the backup id).
   */
  async commit(id: string, body: unknown, actor: ImportActor): Promise<CommitResult> {
    const checked = rules.checkVersionBody(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    // First look (no lock): refuse early, before a backup is taken for a commit that cannot happen.
    await this.uow.run(async (tx) => {
      const who = await this.decider(tx, actor);
      const b = await this.load(tx, id, who, false);
      this.assertMayDecide(b, who);
      this.assertVersion(b, checked.value.rowVersion);
      this.assertMove(b, 'recorded');
      if (b.status !== 'verified')
        throw errors.conflict(batchView(b), 'The import is not verified.');
    });
    // plan L7 B (Leo, issue #203): the existing `on_demand` trigger; a failure here stops the commit.
    const backup = await this.backups.take('on_demand', {
      userId: actor.userId,
      hrEmployeeNo: actor.hrEmployeeNo,
    });
    return this.uow.run(async (tx) => {
      const who = await this.decider(tx, actor);
      const b = await this.load(tx, id, who, true);
      this.assertMayDecide(b, who);
      this.assertVersion(b, checked.value.rowVersion);
      if (b.status !== 'verified')
        throw errors.conflict(batchView(b), 'The import is not verified.');
      const importer = this.importerFor(b.kind);
      // One commit at a time per kind: two batches with the same legacy_ref cannot both create a record.
      await this.repo.lockKind(tx, b.kind);
      let created = 0;
      let existing = 0;
      const passwords: TemporaryPassword[] = [];
      const committed: { id: string; rec: { type: string; id: string }; note?: rules.RowError }[] =
        [];
      for (const row of await this.repo.allRows(tx, b.id)) {
        if (row.row_status === 'already_imported') {
          existing++;
          continue;
        }
        if (row.row_status !== 'valid') continue;
        if (row.legacy_ref === null) throw errors.server('A valid import row has no legacy_ref.');
        const found = await importer.findExisting(row.legacy_ref, tx);
        if (found) {
          await this.repo.updateRow(tx, row.id, {
            rowStatus: 'already_imported',
            errors: [],
            decision: row.decision,
            legacyRef: row.legacy_ref,
          });
          existing++;
          continue;
        }
        const rec = await importer.create(row.raw, { legacyKey: row.legacy_ref, actor }, tx);
        // Only the type and id are kept for the row; a one-time secret goes to the response alone (FS-37 L(d)).
        committed.push({
          id: row.id,
          rec: { type: rec.type, id: rec.id },
          ...(rec.note ? { note: rec.note } : {}),
        });
        if (rec.secret)
          passwords.push({
            legacy_ref: row.legacy_ref.slice(importer.kind.length + 1),
            user_id: rec.secret.userId,
            temporary_password: rec.secret.temporaryPassword,
          });
        created++;
      }
      await this.repo.markManyCommitted(tx, committed);
      const summary = await this.summary(tx, b, await this.repo.counts(tx, b.id));
      await this.repo.setStatus(tx, b.id, {
        status: 'recorded',
        userId: actor.userId,
        backupId: backup.backup_id,
      });
      await this.note(tx, b, actor, {
        action: 'IMPORT.COMMITTED',
        to: 'recorded',
        value: {
          created,
          already_imported: existing,
          backup_id: backup.backup_id,
          ...(summary ? { checksum: summary.checksum } : {}),
        },
      });
      const detail = await this.detail(tx, (await this.repo.getBatch(tx, b.id, false))!);
      return passwords.length > 0 ? { ...detail, temporary_passwords: passwords } : detail;
    }, BULK);
  }

  // ---------------------------------------------------------------------------------------------- reads

  async list(
    query: unknown,
    actor: ImportActor,
  ): Promise<{ items: BatchView[]; page: CursorPage }> {
    const checked = rules.checkListQuery(query);
    if (!checked.ok) throw errors.validation(checked.fields);
    const { limit, after } = checked.value;
    return this.uow.run(async (tx) => {
      const who = await this.decider(tx, actor);
      const rows = await this.repo.listBatches(tx, {
        userId: who.roleCode === 'admin' ? null : who.userId,
        traineeToo: who.execomOfficer,
        limit: limit + 1,
        after,
      });
      const more = rows.length > limit;
      const items = rows.slice(0, limit);
      const last = items[items.length - 1];
      return {
        items: items.map(batchView),
        page: {
          mode: 'cursor' as const,
          page: null,
          page_size: limit,
          total: null,
          has_more: more,
          next_cursor:
            more && last ? rules.encodeCursor({ at: last.created_at, id: last.id }) : null,
        },
      };
    });
  }

  async get(id: string, actor: ImportActor): Promise<BatchDetail> {
    return this.uow.run(async (tx) => {
      const who = await this.decider(tx, actor);
      return this.detail(tx, await this.load(tx, id, who, false));
    });
  }

  async rows(
    id: string,
    query: unknown,
    actor: ImportActor,
  ): Promise<{ items: RowView[]; page: CursorPage }> {
    const checked = rules.checkRowListQuery(query);
    if (!checked.ok) throw errors.validation(checked.fields);
    const q = checked.value;
    return this.uow.run(async (tx) => {
      const who = await this.decider(tx, actor);
      const b = await this.load(tx, id, who, false);
      const rows = await this.repo.listRows(tx, b.id, { ...q, limit: q.limit + 1 });
      const more = rows.length > q.limit;
      const items = rows.slice(0, q.limit);
      const last = items[items.length - 1];
      return {
        items: items.map(rowView),
        page: {
          mode: 'cursor' as const,
          page: null,
          page_size: q.limit,
          total: null,
          has_more: more,
          next_cursor: more && last ? String(last.row_no) : null,
        },
      };
    });
  }
}

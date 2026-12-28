import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { errors, fileRules } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import type { Transaction } from '../database/transaction.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { SettingsService } from '../settings/settings.service.js';
import { FileOwnerRegistry, type FileActor } from './file-owner.registry.js';
import { FileStore, storageKeyOf, storeUnavailable } from './file-store.port.js';
import { FilesRepository, type FileRow } from './files.repository.js';

/** The two CFG-062 values (CD-17), read from settings on every upload; a missing value is CONFIG_MISSING. */
export const KEY_PHOTOS = 'CFG-062.photos_per_finding';
export const KEY_MAX_MB = 'CFG-062.max_file_size_mb';

/**
 * The largest upload body the transport accepts (see `startup/upload-body-limit.ts`). A CFG-062 size above
 * this still cannot be uploaded; the service never accepts more than the transport can carry.
 */
export const UPLOAD_CEILING_MB = 11;

/**
 * The time limit of the upload transaction, which calls the store twice (exists, write). It is longer than two
 * store time limits (FILE_TIMEOUT_MS in r2.object-client.ts), so a slow store fails first, with its safe error.
 */
export const UPLOAD_TRANSACTION_MS = 30_000;

export interface UploadResult {
  file_id: string;
  name: string;
  size: number;
  sha256: string;
}

export interface FileInfo {
  file_id: string;
  kind: string;
  owner_ref: { type: string; id: string };
  mime: string;
  size: number;
  sha256: string | null;
  created_at: string;
}

export interface FileContent {
  file_id: string;
  name: string;
  mime: string;
  size: number;
  content_base64: string;
}

const MB_PROBLEM = (path: string, code: 'RANGE' | 'VALUE' | 'FORMAT' | 'REQUIRED') => ({
  path,
  code,
  message: {
    RANGE: 'Out of range.',
    VALUE: 'Not an allowed value.',
    FORMAT: 'Invalid format.',
    REQUIRED: 'Required.',
  }[code],
});

const toInfo = (r: FileRow): FileInfo => ({
  file_id: r.id,
  kind: r.kind,
  owner_ref: { type: r.owner_record_type, id: r.owner_record_id },
  mime: r.mime,
  size: r.size,
  sha256: r.sha256,
  created_at: r.created_at.toISOString(),
});

/**
 * The file service (FS-25; API-CONTRACT 6.9 `files.upload`, `files.open`, `files.info`; PERM-130). The route's
 * PERM-130 check is the role gate; this service applies the owning record's own rule (the FileOwnerRegistry),
 * the CFG-062 limits, the type, size and magic-byte checks, and writes the object, the `files` row and the audit
 * row. A response never carries a storage key, a path or a URL.
 */
@Injectable()
export class FilesService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: FilesRepository,
    private readonly store: FileStore,
    private readonly owners: FileOwnerRegistry,
    private readonly settings: SettingsService,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
  ) {}

  /** `files.upload`. Audit `FILE.UPLOADED`. */
  async upload(body: unknown, actor: FileActor): Promise<UploadResult> {
    const checked = fileRules.checkUploadRequest(body);
    if (!checked.ok) throw errors.validation(checked.fields);
    const req = checked.value;
    const rule = this.owners.get(req.ownerType);
    if (!rule)
      throw errors.validation([
        { path: 'owner_ref.type', code: 'VALUE', message: 'Not an allowed value.' },
      ]);

    const maxMb = Math.min(await this.intSetting(KEY_MAX_MB), UPLOAD_CEILING_MB);
    const photos = await this.intSetting(KEY_PHOTOS);
    // Refuse an oversize text before it is decoded.
    if (req.contentBase64.length > fileRules.maxBase64Length(maxMb))
      throw errors.validation([MB_PROBLEM('size', 'RANGE')]);
    if (fileRules.base64DecodedLength(req.contentBase64) < 0)
      throw errors.validation([MB_PROBLEM('content_base64', 'FORMAT')]);
    const bytes = new Uint8Array(Buffer.from(req.contentBase64, 'base64'));
    const problems = [
      ...fileRules.checkSize(req.size, bytes.length, maxMb),
      ...fileRules.checkMagic(req.mime, bytes),
    ];
    if (problems.length > 0) throw errors.validation(problems);
    const sha256 = createHash('sha256').update(bytes).digest('hex');

    // The FIL id comes from its own short transaction that commits at once. If the main transaction later
    // fails after the object was written, the id is not reused (a gap is fine), so a stray object can never
    // collide with the next upload, and the FIL counter row is not locked while the object is written.
    const id = await this.uow.run((tx) => this.ids.allocate('FIL', undefined, tx));
    return this.uow.run(
      async (tx) => {
        await this.repo.lockOwner(tx, req.ownerType, req.ownerId);
        if (!(await rule.exists(tx, req.ownerId))) throw errors.notFound();
        if (!(await rule.canAttach(tx, actor, req.ownerId)))
          throw errors.forbidden('You do not have permission to do this.');
        const existing = await this.repo.countActive(tx, req.ownerType, req.ownerId, req.kind);
        const count = fileRules.checkPhotoCount(req.kind, existing, photos);
        if (count.length > 0) throw errors.validation(count);

        const key = storageKeyOf(id);
        await this.repo.insert(tx, {
          id,
          storageKey: key,
          ownerType: req.ownerType,
          ownerId: req.ownerId,
          kind: req.kind,
          mime: req.mime,
          size: bytes.length,
          sha256,
          userId: actor.userId,
        });
        // The object is written before the audit id is taken, so the AUD counter lock is held only briefly. If a
        // later step or the commit fails, the object has no row (its id is never reused) and the orphan report
        // lists it; it is never deleted from here.
        await this.store.put(key, bytes);
        await this.audit.write(tx, {
          id: await this.ids.allocate('AUD', undefined, tx),
          action: 'FILE.UPLOADED',
          entity: 'files',
          recordId: id,
          newValue: {
            owner_type: req.ownerType,
            owner_id: req.ownerId,
            kind: req.kind,
            mime: req.mime,
            size: bytes.length,
            sha256,
            name: req.name,
            client_ref: req.clientRef,
          },
          userId: actor.userId,
          hrEmployeeNo: actor.hrEmployeeNo,
        });
        return { file_id: id, name: req.name, size: bytes.length, sha256 };
      },
      { timeoutMs: UPLOAD_TRANSACTION_MS },
    );
  }

  /** `files.info`: metadata only, after the owner rule. */
  async info(id: string, actor: FileActor): Promise<FileInfo> {
    return this.uow.run(async (tx) => toInfo(await this.visible(tx, id, actor)));
  }

  /** `files.open`: the bytes, after the owner rule, with the stored `sha256` re-checked. */
  async open(id: string, actor: FileActor): Promise<FileContent> {
    const row = await this.uow.run((tx) => this.visible(tx, id, actor));
    const bytes = await this.store.get(storageKeyOf(row.id));
    if (!bytes) throw storeUnavailable();
    if (row.sha256 && createHash('sha256').update(bytes).digest('hex') !== row.sha256)
      throw storeUnavailable();
    return {
      file_id: row.id,
      name: fileRules.downloadName(row.id, row.mime),
      mime: row.mime,
      size: row.size,
      content_base64: Buffer.from(bytes).toString('base64'),
    };
  }

  /**
   * The row when the actor may see it. A malformed id, a missing or deactivated file, and a file the owner rule
   * refuses all answer NOT_FOUND (the record's existence is not revealed). A file of an owner type that nobody
   * registered is opened by Admin only.
   */
  private async visible(tx: Transaction, id: string, actor: FileActor): Promise<FileRow> {
    if (!fileRules.FILE_ID_PATTERN.test(id)) throw errors.notFound();
    const row = await this.repo.findActive(tx, id);
    if (!row) throw errors.notFound();
    const rule = this.owners.get(row.owner_record_type);
    if (!rule) {
      if (actor.roleCode !== 'admin') throw errors.notFound();
      return row;
    }
    if (!(await rule.canView(tx, actor, row.owner_record_id))) throw errors.notFound();
    return row;
  }

  private async intSetting(key: string): Promise<number> {
    const row = await this.settings.getEffective(key);
    const n = Number(row.value);
    if (!Number.isInteger(n) || n < 1)
      throw errors.configMissing(`No usable value for setting ${key}.`);
    return n;
  }
}

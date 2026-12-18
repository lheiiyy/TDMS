import { Injectable } from '@nestjs/common';
import { adminEditRules, errors } from '@tdms/shared';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { AuditRepository, type AuditRow } from './audit.repository.js';

/** The signed-in user who reads (from the session only; AR-02). */
export interface Viewer {
  userId: string;
  hrEmployeeNo: string;
}

/** meta.page of a cursor list (API-CONTRACT section 6.1). */
export interface AuditPage {
  mode: 'cursor';
  page: null;
  page_size: number;
  total: null;
  has_more: boolean;
  next_cursor: string | null;
}

/**
 * `audit.list` (API-CONTRACT section 8.15, PERM-113). Reads one page and, in the same transaction, writes the
 * `AUDIT.VIEWED` row (API-CONTRACT section 6.11): the filters used and the number of rows returned, never the
 * contents of the rows. If the audit row cannot be written, the read fails too, so no unaudited read exists.
 */
@Injectable()
export class AuditViewService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: AuditRepository,
    private readonly audit: AuditWriter,
    private readonly ids: IdService,
  ) {}

  async list(query: unknown, viewer: Viewer): Promise<{ items: AuditRow[]; page: AuditPage }> {
    const checked = adminEditRules.checkAuditListQuery(query);
    if (!checked.ok) throw errors.validation(checked.fields);
    const q = checked.value;
    return this.uow.run(async (tx) => {
      const rows = await this.repo.page(tx, q, q.limit + 1);
      const hasMore = rows.length > q.limit;
      const items = hasMore ? rows.slice(0, q.limit) : rows;
      const last = items[items.length - 1];
      await this.audit.write(tx, {
        id: await this.ids.allocate('AUD', undefined, tx),
        action: 'AUDIT.VIEWED',
        entity: 'audit_log',
        newValue: { filters: describe(q), count: items.length },
        userId: viewer.userId,
        hrEmployeeNo: viewer.hrEmployeeNo,
      });
      return {
        items,
        page: {
          mode: 'cursor',
          page: null,
          page_size: q.limit,
          total: null,
          has_more: hasMore,
          next_cursor:
            hasMore && last
              ? adminEditRules.encodeCursor({ at: last.created_at, id: last.id })
              : null,
        },
      };
    });
  }
}

/** The filters as they are written to the audit row (the cursor is paging, not a filter). */
function describe(q: adminEditRules.AuditListQuery): Record<string, unknown> {
  const f = q.filters;
  return {
    ...(f.userId !== undefined && { user_id: f.userId }),
    ...(f.entity !== undefined && { entity: f.entity }),
    ...(f.recordId !== undefined && { record_id: f.recordId }),
    ...(f.action !== undefined && { action: f.action }),
    ...(f.from !== undefined && { from: f.from }),
    ...(f.to !== undefined && { to: f.to }),
    limit: q.limit,
    paged: q.after !== null,
  };
}

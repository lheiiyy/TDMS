import { Injectable } from '@nestjs/common';
import { errors, usersReadRules } from '@tdms/shared';
import { UnitOfWork } from '../database/unit-of-work.js';
import { UsersReadRepository, type UserRow } from './users-read.repository.js';

/** meta.page of a cursor list (API-CONTRACT section 6.1). */
export interface CursorPage {
  mode: 'cursor';
  page: null;
  page_size: number;
  total: null;
  has_more: boolean;
  next_cursor: string | null;
}

/** Admin users reads (FS-27a, PERM-110). Writes nothing and no audit row. */
@Injectable()
export class UsersReadService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly repo: UsersReadRepository,
  ) {}

  async list(query: unknown): Promise<{ items: UserRow[]; page: CursorPage }> {
    const checked = usersReadRules.checkListQuery(query);
    if (!checked.ok) throw errors.validation(checked.fields);
    const q = checked.value;
    const rows = await this.uow.run((tx) => this.repo.page(tx, q));
    const hasMore = rows.length > q.limit;
    const shown = hasMore ? rows.slice(0, q.limit) : rows;
    const last = shown[shown.length - 1];
    return {
      items: shown,
      page: {
        mode: 'cursor',
        page: null,
        page_size: q.limit,
        total: null,
        has_more: hasMore,
        next_cursor:
          hasMore && last
            ? usersReadRules.encodeCursor({ at: last.created_at, id: last.id })
            : null,
      },
    };
  }

  /** An id that is malformed or unknown answers NOT_FOUND. */
  async get(id: string): Promise<UserRow> {
    if (!usersReadRules.isUserId(id)) throw errors.notFound();
    const row = await this.uow.run((tx) => this.repo.get(tx, id));
    if (!row) throw errors.notFound();
    return row;
  }
}

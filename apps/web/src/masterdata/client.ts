// FS-30: typed calls of the master data pattern. Existing `/api/v1` routes only (FS-28, FS-29). Every
// call goes through the FS-16 client, so errors are the failure envelope and no value is logged.
import { request, type ApiResult } from '../auth/client';
import { queryString } from '../admin/client';
import type { BodyValue, MasterRow, Option, OptionSource, StatusFilter } from './types';

export const PAGE_SIZE = '25';

export interface MasterApi {
  readonly list: (status: StatusFilter, cursor?: string) => Promise<ApiResult<MasterRow[]>>;
  readonly create: (body: Record<string, BodyValue>) => Promise<ApiResult<MasterRow>>;
  readonly update: (id: string, body: Record<string, BodyValue>) => Promise<ApiResult<MasterRow>>;
  /** `reason` is sent only when given (locations require one to deactivate, WF-011). */
  readonly transition: (
    id: string,
    action: 'deactivate' | 'reactivate',
    rowVersion: number,
    reason?: string,
  ) => Promise<ApiResult<MasterRow>>;
}

/** The calls of one entity: `path` is its route under `/api/v1`, for example `/brands`. */
export function masterApi(path: string): MasterApi {
  return {
    list: (status, cursor) =>
      request('GET', `${path}${queryString({ page_size: PAGE_SIZE, status, cursor })}`),
    create: (body) => request('POST', path, { body }),
    update: (id, body) => request('PATCH', `${path}/${encodeURIComponent(id)}`, { body }),
    transition: (id, action, rowVersion, reason) =>
      request('POST', `${path}/${encodeURIComponent(id)}/${action}`, {
        body:
          reason === undefined ? { row_version: rowVersion } : { row_version: rowVersion, reason },
      }),
  };
}

const OPTION_PAGE_LIMIT = 4;

/**
 * The choices of a select field from the existing read routes: a lookup category (`/lookups/<category>`,
 * active values only) or the active records of a master data list (`/brands`, `/regions`, up to four
 * pages of 50, named by their `name`). A fixed list needs no call.
 */
export async function loadOptions(source: OptionSource): Promise<ApiResult<Option[]>> {
  if (source.kind === 'fixed') return { ok: true, data: [...source.options] };
  if (source.kind === 'lookup') {
    const result = await request<{ value: string; label: string; is_active: boolean }[]>(
      'GET',
      `/lookups/${encodeURIComponent(source.category)}`,
    );
    if (!result.ok) return result;
    return {
      ...result,
      data: result.data
        .filter((row) => row.is_active)
        .map((row) => ({ value: row.value, label: row.label })),
    };
  }
  const out: Option[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < OPTION_PAGE_LIMIT; page += 1) {
    const result = await request<{ id: string; name: string }[]>(
      'GET',
      `${source.path}${queryString({ page_size: '50', status: 'active', cursor })}`,
    );
    if (!result.ok) return result;
    out.push(...result.data.map((row) => ({ value: row.id, label: row.name })));
    cursor = result.nextCursor;
    if (cursor === undefined) break;
  }
  return { ok: true, data: out };
}

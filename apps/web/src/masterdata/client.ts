// FS-30: typed calls of the master data pattern. Existing `/api/v1` routes only (FS-28, FS-29). Every
// call goes through the FS-16 client, so errors are the failure envelope and no value is logged.
import { request, type ApiResult } from '../auth/client';
import { queryString } from '../admin/client';
import type { MasterRow, StatusFilter } from './types';

export const PAGE_SIZE = '25';

export interface MasterApi {
  readonly list: (status: StatusFilter, cursor?: string) => Promise<ApiResult<MasterRow[]>>;
  readonly create: (body: Record<string, string>) => Promise<ApiResult<MasterRow>>;
  readonly update: (
    id: string,
    body: Record<string, string | number>,
  ) => Promise<ApiResult<MasterRow>>;
  readonly transition: (
    id: string,
    action: 'deactivate' | 'reactivate',
    rowVersion: number,
  ) => Promise<ApiResult<MasterRow>>;
}

/** The calls of one entity: `path` is its route under `/api/v1`, for example `/brands`. */
export function masterApi(path: string): MasterApi {
  return {
    list: (status, cursor) =>
      request('GET', `${path}${queryString({ page_size: PAGE_SIZE, status, cursor })}`),
    create: (body) => request('POST', path, { body }),
    update: (id, body) => request('PATCH', `${path}/${encodeURIComponent(id)}`, { body }),
    transition: (id, action, rowVersion) =>
      request('POST', `${path}/${encodeURIComponent(id)}/${action}`, {
        body: { row_version: rowVersion },
      }),
  };
}

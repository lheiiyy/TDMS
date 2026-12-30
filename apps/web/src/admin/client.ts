// The Admin calls (FS-27b reads; FS-21 Users writes). Existing `/api/v1` routes only (FS-27a, FS-22, FS-23, FS-21). Every call goes through the FS-16 client, so errors are the
// failure envelope and no value is logged.
import { request, type ApiResult } from '../auth/client';

export interface UserRow {
  readonly id: string;
  readonly hr_employee_no: string;
  readonly short_name: string;
  readonly role_code: string;
  readonly status: string;
  readonly execom_officer: boolean;
  readonly must_change_password: boolean;
  readonly last_login_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly row_version: number;
}

/** FS-21: the create reply is the user view plus the temporary password, sent once. */
export interface CreatedUser {
  readonly id: string;
  readonly hr_employee_no: string;
  readonly short_name: string;
  readonly role_code: string;
  readonly status: string;
  readonly must_change_password: boolean;
  readonly row_version: number;
  readonly temporary_password: string;
}

export interface AuditRow {
  readonly id: string;
  readonly action: string;
  readonly entity: string | null;
  readonly record_id: string | null;
  readonly user_id: string | null;
  readonly hr_employee_no: string | null;
  readonly reason: string | null;
  readonly created_at: string;
}

export interface AuditFilters {
  readonly user_id?: string;
  readonly entity?: string;
  readonly record_id?: string;
  readonly action?: string;
  readonly from?: string;
  readonly to?: string;
}

export interface SettingRow {
  readonly id: string;
  readonly setting_key: string;
  readonly value: string;
  readonly value_type: string;
  readonly group: string;
  readonly effective_from: string;
  readonly reason: string | null;
}

export interface SettingView {
  readonly key: string;
  readonly value_type: string;
  readonly group: string;
  readonly in_force: SettingRow | null;
}

export interface SettingDetail extends SettingView {
  readonly history: readonly SettingRow[];
}

export interface LookupCategory {
  readonly category: string;
  readonly items: number;
}

export interface LookupRow {
  readonly id: string;
  readonly category: string;
  readonly value: string;
  readonly label: string;
  readonly sort_order: number;
  readonly is_system: boolean;
  readonly is_active: boolean;
}

export interface HolidayRow {
  readonly id: string;
  readonly date: string;
  readonly name: string;
  readonly scope: string | null;
  readonly is_active: boolean;
}

export interface MatrixCell {
  readonly permission_code: string;
  readonly role_code: string;
  readonly decision: 'allow' | 'deny';
  readonly scope_kind: string;
  readonly effective_from: string | null;
}

/** FS-40-BACKUPUI: the manifest summary the backup routes return (PERM-114). No store detail is in it. */
export interface BackupSummary {
  readonly backup_id: string;
  readonly created_at: string;
  readonly trigger: string;
  readonly schema_version: number | string;
  readonly tables: number;
  readonly rows: number;
  readonly data_bytes: number;
  readonly data_sha256: string;
}

export interface BackupEntry {
  readonly backup_id: string;
  readonly valid: boolean;
  readonly summary: BackupSummary | null;
}

/** A query string from the filled filters only; empty values are left out. Pure. */
export function queryString(params: Readonly<Record<string, string | undefined>>): string {
  const parts = Object.entries(params)
    .filter(([, value]) => value !== undefined && value.trim() !== '')
    .map(
      ([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent((value ?? '').trim())}`,
    );
  return parts.length === 0 ? '' : `?${parts.join('&')}`;
}

export const adminApi = {
  users: (cursor?: string): Promise<ApiResult<UserRow[]>> =>
    request('GET', `/admin/users${queryString({ limit: '25', cursor })}`),
  createUser: (body: unknown): Promise<ApiResult<CreatedUser>> =>
    request('POST', '/admin/users', { body }),
  changeRole: (id: string, body: unknown): Promise<ApiResult<unknown>> =>
    request('PUT', `/admin/users/${encodeURIComponent(id)}/role`, { body }),
  setStatus: (id: string, body: unknown): Promise<ApiResult<unknown>> =>
    request('PUT', `/admin/users/${encodeURIComponent(id)}/status`, { body }),
  user: (id: string): Promise<ApiResult<UserRow>> =>
    request('GET', `/admin/users/${encodeURIComponent(id)}`),
  audit: (filters: AuditFilters, cursor?: string): Promise<ApiResult<AuditRow[]>> =>
    request('GET', `/audit${queryString({ limit: '25', ...filters, cursor })}`),
  settings: (): Promise<ApiResult<SettingView[]>> => request('GET', '/settings'),
  setting: (key: string): Promise<ApiResult<SettingDetail>> =>
    request('GET', `/settings/${encodeURIComponent(key)}`),
  /** `settings.set` (FS-40-SETTINGSEED, PERM-112): one new version of a registered setting. */
  setSetting: (key: string, body: unknown): Promise<ApiResult<SettingRow>> =>
    request('PUT', `/settings/${encodeURIComponent(key)}`, { body }),
  lookupCategories: (): Promise<ApiResult<LookupCategory[]>> => request('GET', '/lookups'),
  lookupGroup: (category: string): Promise<ApiResult<LookupRow[]>> =>
    request('GET', `/lookups/${encodeURIComponent(category)}`),
  holidays: (): Promise<ApiResult<HolidayRow[]>> => request('GET', '/holidays'),
  backups: (): Promise<ApiResult<{ backups: BackupEntry[] }>> => request('GET', '/admin/backups'),
  takeBackup: (): Promise<ApiResult<BackupSummary>> =>
    request('POST', '/admin/backups', { timeoutMs: 120_000 }),
  matrix: (): Promise<ApiResult<{ cells: MatrixCell[] }>> =>
    request('GET', '/admin/permission-matrix'),
};

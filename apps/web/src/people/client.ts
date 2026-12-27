// FS-39 PR 1: typed read calls of the People screens. Existing `/api/v1` routes only (FS-34, FS-35,
// FS-29). Every call goes through the FS-16 client, so errors are the failure envelope and no value
// is logged. The list routes take only `include_inactive`, `page_size` and `cursor`.
import { request, type ApiResult } from '../auth/client';
import { queryString } from '../admin/client';

export const PEOPLE_PAGE_SIZE = '50';

/** The person as the API returns it. Mobile and birth date are shown as returned (plan L(c)). */
export interface PersonRow {
  readonly id: string;
  readonly first_name: string;
  readonly middle_name: string | null;
  readonly last_name: string;
  readonly suffix: string | null;
  readonly mobile: string;
  readonly birth_date: string | null;
  readonly is_active: boolean;
  readonly merged_into_id: string | null;
  readonly row_version: number;
}

export interface AssignmentRow {
  readonly id: string;
  readonly location_id: string;
  readonly position_id: string;
  readonly effective_from: string;
  readonly effective_to: string | null;
  readonly reason: string | null;
}

export interface EmployeeRow {
  readonly id: string;
  readonly person_id: string;
  readonly hr_employee_no: string;
  readonly location_id: string;
  readonly position_id: string;
  readonly employment_type: string | null;
  readonly agency_name: string | null;
  readonly status: 'active' | 'deactivated';
  readonly date_hired: string | null;
  readonly regularization_date: string | null;
  readonly date_separated: string | null;
  readonly row_version: number;
}

export type EmployeeDetail = EmployeeRow & { readonly assignments: readonly AssignmentRow[] };

export interface NamedRow {
  readonly id: string;
  readonly name: string;
}

export const peopleApi = {
  employees: (cursor?: string): Promise<ApiResult<EmployeeRow[]>> =>
    request(
      'GET',
      `/employees${queryString({ include_inactive: 'true', page_size: PEOPLE_PAGE_SIZE, cursor })}`,
    ),
  persons: (cursor?: string): Promise<ApiResult<PersonRow[]>> =>
    request(
      'GET',
      `/persons${queryString({ include_inactive: 'true', page_size: PEOPLE_PAGE_SIZE, cursor })}`,
    ),
  employee: (id: string): Promise<ApiResult<EmployeeDetail>> =>
    request('GET', `/employees/${encodeURIComponent(id)}`),
  person: (id: string): Promise<ApiResult<PersonRow>> =>
    request('GET', `/persons/${encodeURIComponent(id)}`),
  locations: (): Promise<ApiResult<NamedRow[]>> =>
    request('GET', `/locations${queryString({ page_size: '50' })}`),
  positions: (): Promise<ApiResult<NamedRow[]>> =>
    request('GET', `/positions${queryString({ page_size: '50' })}`),
};

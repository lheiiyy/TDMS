/** Body of GET /health. The endpoint is public and returns nothing else. */
export interface HealthResponse {
  status: 'ok';
}

/** True only for the exact health body: one key, `status`, with the value "ok". */
export function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== 'object' || value === null) return false;
  const keys = Object.keys(value);
  return (
    keys.length === 1 && keys[0] === 'status' && (value as { status: unknown }).status === 'ok'
  );
}

export * as dates from './dates.js';
export * as errors from './errors.js';
export * as validate from './validate.js';
export * as envelope from './envelope.js';
export * as ids from './ids.js';
export * as scope from './scope.js';
export * as settingsRules from './settings-rules.js';
export * as configRules from './config-rules.js';
export * as jobs from './jobs.js';
export * as authRules from './auth-rules.js';
export * as permissionMatrix from './permission-matrix.js';
export * as permissionRules from './permission-rules.js';
export * as masterData from './master-data.js';
export * as wf011 from './wf-011.js';
export * as adminEditRules from './admin-edit-rules.js';
export * as recycleRules from './recycle-rules.js';
export * as queueRules from './queue-rules.js';
export * as approvalRules from './approval-rules.js';
export * as delegationRules from './delegation-rules.js';
export * as importRules from './import-rules.js';
export * as masterImportRules from './master-import-rules.js';
export * as tddTeamRules from './tdd-team-rules.js';
export * as hrMasterlistRules from './hr-masterlist-rules.js';
export * as fileRules from './file-rules.js';
export * as backupRules from './backup-rules.js';
export * as integrityRules from './integrity-rules.js';
export * as matrixAdminRules from './matrix-admin-rules.js';
export * as userAdminRules from './user-admin-rules.js';
export * as capabilitiesRules from './capabilities-rules.js';
export * as usersReadRules from './users-read-rules.js';
export * as personRules from './person-rules.js';
export * as employeeRules from './employee-rules.js';
export * as deactivationRules from './deactivation-rules.js';

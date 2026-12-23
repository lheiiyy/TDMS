// Plain text helpers for the Admin screens. Pure; no Date, so no time zone can move a day.

/** "2026-12-23T10:05:00.123456Z" -> "2026-12-23 10:05 UTC"; anything else is returned as it is. */
export function formatStamp(value: string | null): string {
  if (value === null) return 'Never';
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value);
  return match ? `${match[1]} ${match[2]} UTC` : value;
}

/** A role code as the API sends it, shown capitalised ("senior" -> "Senior"). */
export function roleText(code: string): string {
  return code === '' ? code : code.charAt(0).toUpperCase() + code.slice(1).replace(/_/g, ' ');
}

/** "active" -> "Active". */
export function statusText(status: string): string {
  return roleText(status);
}

/** Yes or No. */
export function yesNo(value: boolean): string {
  return value ? 'Yes' : 'No';
}

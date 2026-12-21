import type { ActingAs } from '../auth/client';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "2026-12-30" -> "30 December 2026". Pure text work, no Date, so no time zone can move the day. */
export function formatDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const month = MONTHS[Number(match[2]) - 1];
  return month === undefined ? iso : `${Number(match[3])} ${month} ${match[1]}`;
}

/** "senior" -> "Senior"; the role code as the API sends it, never a decision of the web. */
function roleLabel(code: string): string {
  return code === '' ? code : code.charAt(0).toUpperCase() + code.slice(1);
}

/**
 * FS-27b: shown on every screen while the API reports a delegation in force (`acting_as`). The web
 * only renders what the server says; the rule itself lives in packages/shared (delegation-rules).
 */
export function ActingBanner({ actingAs }: { actingAs: ActingAs | undefined }) {
  if (actingAs === undefined) return null;
  return (
    <div
      role="status"
      data-acting-banner
      className="mb-3 rounded-lg border border-accent bg-surface px-3 py-2 text-sm text-ink"
    >
      <span className="font-bold">Acting as {roleLabel(actingAs.role)}</span> for{' '}
      {actingAs.delegator.short_name}, until {formatDate(actingAs.until)}.
    </div>
  );
}

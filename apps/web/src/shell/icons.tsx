// Inline SVG icons for the shell (no icon package). Decorative only: every icon is aria-hidden
// and sits next to a text label or an accessible name.

const PATHS: Record<string, string> = {
  dashboard: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  'store-visits': 'M4 10l8-6 8 6v10H4zM10 20v-6h4v6',
  'store-health': 'M3 12h4l2-5 4 10 2-5h6',
  capar: 'M9 4h6v3H9zM6 6h12v15H6zM9 12l2 2 4-4',
  boards: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v7h-4z',
  trainees: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  'team-leaders': 'M12 3l2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8z',
  proficiency: 'M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM8.5 14L7 21l5-3 5 3-1.5-7',
  'training-sessions': 'M3 5h18v11H3zM8 20h8M12 16v4',
  library: 'M4 4h5v16H4zM9 4h5v16H9zM15 5l4 1-3 14-4-1',
  'kpi-kra': 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  reports: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7',
  approvals: 'M5 12l5 5L20 7',
  'master-data':
    'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  people:
    'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3a4 4 0 0 1 0 8M18 14a6 6 0 0 1 4 7',
  users: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2',
  admin:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .3-1.4-1.4.3-2-3-1-1 2h-2l-1-2-3 1 .3 2L6.8 7.3 5 7 4 10l2 1v2l-2 1 1 3 2-.3 1.4 1.4-.3 2 3 1 1-2h2l1 2 3-1-.3-2 1.4-1.4 2 .3 1-3-2-1z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6L6 18',
};

export function Icon({ name, className = 'size-6' }: { name: string; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'more' ? 3 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      <path d={PATHS[name] ?? PATHS.dashboard} />
    </svg>
  );
}

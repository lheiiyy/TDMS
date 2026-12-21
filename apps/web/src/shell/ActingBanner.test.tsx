import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { ActingBanner, formatDate } from './ActingBanner';

// Server rendering puts <!-- --> between adjacent text parts; the browser shows them as one text.
const strip = (html: string): string => html.replace(/<!-- -->/g, '');

describe('ActingBanner', () => {
  it('renders nothing when no delegation is in force', () => {
    expect(renderToString(<ActingBanner actingAs={undefined} />)).toBe('');
  });

  it('states the role, the delegator and the end date in plain English', () => {
    const html = strip(
      renderToString(
        <ActingBanner
          actingAs={{
            delegation_id: 'DLG-0001',
            role: 'manager',
            delegator: { user_id: 'USR-0002', short_name: 'Ana' },
            until: '2026-12-30',
          }}
        />,
      ),
    );
    expect(html).toContain('Acting as Manager');
    expect(html).toContain('Ana');
    expect(html).toContain('30 December 2026');
    expect(html).toContain('role="status"');
  });

  it('formats a date without a time zone and leaves a bad value as it is', () => {
    expect(formatDate('2026-01-05')).toBe('5 January 2026');
    expect(formatDate('not a date')).toBe('not a date');
    expect(formatDate('2026-13-01')).toBe('2026-13-01');
  });
});

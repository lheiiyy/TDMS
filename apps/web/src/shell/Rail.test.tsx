import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { Rail } from './Rail';
import { findItem, NAV_GROUPS } from './nav';

describe('Rail', () => {
  const dashboard = findItem('#/dashboard');

  it('is the collapsed state only: icon links named by aria-label and title, toggle aria-expanded="false" that expands the sidebar', () => {
    const html = renderToString(
      <Rail active={dashboard} onExpand={() => undefined} groups={NAV_GROUPS} />,
    );
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*aria-controls="rail-items"/);
    expect(html).toContain('Show full navigation');
    expect(html).toMatch(/\bw-rail\b/);
    const links = html.match(/<a [^>]*>/g) ?? [];
    expect(links.length).toBe(23);
    for (const link of links) {
      const label = /aria-label="([^"]+)"/.exec(link)?.[1];
      expect(label, link).toBeTruthy();
      expect(link).toContain(`title="${label}"`);
    }
    expect(html).toMatch(
      /<a href="#\/store-visits"[^>]*aria-label="Store visits" title="Store visits"/,
    );
  });
});

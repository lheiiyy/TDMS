import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { Rail } from './Rail';
import { findItem } from './nav';

describe('Rail', () => {
  const dashboard = findItem('#/dashboard');

  it('is collapsed by default: icon links named by aria-label and title, toggle aria-expanded="false"', () => {
    const html = renderToString(<Rail active={dashboard} />);
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*aria-controls="rail-items"/);
    expect(html).toContain('Show navigation labels');
    expect(html).toMatch(/\bw-rail"/);
    const links = html.match(/<a [^>]*>/g) ?? [];
    expect(links.length).toBe(18);
    for (const link of links) {
      const label = /aria-label="([^"]+)"/.exec(link)?.[1];
      expect(label, link).toBeTruthy();
      expect(link).toContain(`title="${label}"`);
    }
    expect(html).toMatch(
      /<a href="#\/store-visits"[^>]*aria-label="Store visits" title="Store visits"/,
    );
  });

  it('shows the labels when expanded, toggle aria-expanded="true"', () => {
    const html = renderToString(<Rail active={dashboard} initialExpanded />);
    expect(html).toMatch(/<button[^>]*aria-expanded="true"/);
    expect(html).toContain('Hide navigation labels');
    expect(html).toContain('w-rail-open');
    expect(html).not.toContain('class="sr-only"');
    expect(html).not.toMatch(/<a [^>]*aria-label=/);
    expect(html).not.toMatch(/<a [^>]*title=/);
    expect(html).toContain('>Store visits</span>');
  });
});

import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { Rail } from './Rail';
import { findItem } from './nav';

describe('Rail', () => {
  const dashboard = findItem('#/dashboard');

  it('is collapsed by default: icons with screen-reader labels, toggle aria-expanded="false"', () => {
    const html = renderToString(<Rail active={dashboard} />);
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*aria-controls="rail-items"/);
    expect(html).toContain('Show navigation labels');
    expect(html).toMatch(/\bw-rail"/);
    expect(html).toContain('<span class="sr-only">Dashboard</span>');
  });

  it('shows the labels when expanded, toggle aria-expanded="true"', () => {
    const html = renderToString(<Rail active={dashboard} initialExpanded />);
    expect(html).toMatch(/<button[^>]*aria-expanded="true"/);
    expect(html).toContain('Hide navigation labels');
    expect(html).toContain('w-rail-open');
    expect(html).not.toContain('class="sr-only"');
  });
});

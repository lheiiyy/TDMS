import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { findItem, NAV_GROUPS } from './nav';
import { Sidebar } from './Sidebar';

describe('Sidebar (FS-15-EXACT2)', () => {
  const html = renderToString(
    <Sidebar active={findItem('#/dashboard')} onCollapse={() => undefined} groups={NAV_GROUPS} />,
  );

  it('is the full 236 px sidebar from 760 px, with group headings and a text label on every link', () => {
    expect(html).toMatch(/class="[^"]*\bhidden\b[^"]*\bw-sidebar\b[^"]*\bmd:flex\b/);
    expect(html).not.toContain('lg:flex');
    expect(html).toContain('>Store visits</span>');
    expect(html).toMatch(/<h2[^>]*>/);
    expect(html).not.toMatch(/<a [^>]*aria-label=/);
  });

  it('has a collapse button with aria-expanded="true" and the 44 px target class', () => {
    const button = html.match(/<button[^>]*>/)?.[0] ?? '';
    expect(button).toContain('aria-expanded="true"');
    expect(button).toContain('aria-controls="sidebar-items"');
    expect(button).toMatch(/\bmin-h-touch\b/);
    expect(html).toContain('Collapse navigation');
  });
});

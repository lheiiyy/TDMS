import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { BottomBar } from './BottomBar';
import { findItem, NAV_GROUPS, PRIMARY_ITEMS } from './nav';

describe('BottomBar', () => {
  it('lists the four primary items and a closed "More" button', () => {
    const html = renderToString(<BottomBar active={findItem('')} groups={NAV_GROUPS} />);
    const links = html.match(/<a href="#\/[^"]+"/g) ?? [];
    expect(links).toEqual(PRIMARY_ITEMS.map((item) => `<a href="${item.path}"`));
    expect(html).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*aria-expanded="false"/);
    expect(html).toContain('<span>More</span>');
    expect(html).not.toContain('role="dialog"');
  });

  it('opens the More sheet: a modal dialog with every module, active item marked', () => {
    const html = renderToString(
      <BottomBar active={findItem('#/library')} initialOpen groups={NAV_GROUPS} />,
    );
    expect(html).toMatch(/<button[^>]*aria-expanded="true"/);
    expect(html).toMatch(/role="dialog" aria-modal="true" aria-labelledby="more-sheet-title"/);
    expect(html).toContain('<nav aria-label="All modules">');
    expect(html.match(/<a href="#\/[^"]+"/g)).toHaveLength(4 + 29);
    expect(html).toMatch(/<a href="#\/library" aria-current="page"/);
  });
});

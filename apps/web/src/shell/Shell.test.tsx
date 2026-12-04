import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { Shell } from './Shell';

function count(html: string, pattern: RegExp): number {
  return html.match(pattern)?.length ?? 0;
}

describe('Shell', () => {
  const html = renderToString(<Shell path="#/capar" />);

  it('renders the sidebar and the bottom bar by default, each a labelled nav (no rail)', () => {
    for (const region of ['sidebar', 'bottom-bar']) {
      expect(html).toMatch(new RegExp(`<nav aria-label="Main navigation" data-nav="${region}"`));
    }
    expect(html).not.toContain('data-nav="rail"');
    expect(count(html, /<nav(?![^>]*aria-label=)/g)).toBe(0);
  });

  it('renders the rail instead of the sidebar in the collapsed state', () => {
    const collapsed = renderToString(<Shell path="#/capar" initialCollapsed />);
    expect(collapsed).toMatch(/<nav aria-label="Main navigation" data-nav="rail"/);
    expect(collapsed).not.toContain('data-nav="sidebar"');
    expect(collapsed).toMatch(/data-nav="rail"[^>]*class="[^"]*\bhidden\b[^"]*\bmd:flex\b/);
    expect(collapsed).not.toMatch(/data-nav="rail"[^>]*class="[^"]*\blg:hidden\b/);
  });

  it('shows each region only at its breakpoint (bottom bar on a phone, sidebar from md, 760 px)', () => {
    expect(html).toMatch(/data-nav="sidebar"[^>]*class="[^"]*\bhidden\b[^"]*\bmd:flex\b/);
    expect(html).toMatch(/data-nav="sidebar"[^>]*class="[^"]*\bw-sidebar\b/);
    expect(html).toMatch(/data-nav="bottom-bar"[^>]*class="[^"]*\bmd:hidden\b/);
  });

  it('has exactly one main landmark and a skip link to it as the first element', () => {
    expect(count(html, /<main\b/g)).toBe(1);
    expect(html).toMatch(/<main id="main-content" tabindex="-1"/);
    expect(html).toMatch(/^<div[^>]*><a href="#main-content"[^>]*>Skip to main content<\/a>/);
  });

  it('marks the active item with aria-current="page" in every navigation that lists it', () => {
    // CAPAR is in the sidebar and the bottom bar (the rail exists only when collapsed).
    expect(count(html, /aria-current="page"/g)).toBe(2);
    expect(count(html, /<a href="#\/capar" aria-current="page"/g)).toBe(2);
  });

  it('shows the placeholder page for the active item', () => {
    expect(html).toMatch(/<h1[^>]*>CAPAR<\/h1>/);
    expect(html).toContain('This module is not built yet.');
    expect(html).toContain('MOD-006');
  });

  it('falls back to the Dashboard for an unknown path', () => {
    const fallback = renderToString(<Shell path="#/unknown" />);
    expect(fallback).toMatch(/<h1[^>]*>Dashboard<\/h1>/);
    expect(fallback).toMatch(/<a href="#\/dashboard" aria-current="page"/);
  });

  it('gives every link and button the 44 px touch-target class', () => {
    const controls = html.match(/<(a|button)\b[^>]*>/g) ?? [];
    expect(controls.length).toBeGreaterThan(0);
    for (const tag of controls) {
      if (tag.includes('href="#main-content"')) expect(tag).toContain('focus:min-h-touch');
      else expect(tag).toMatch(/\bmin-h-touch\b/);
    }
  });
});

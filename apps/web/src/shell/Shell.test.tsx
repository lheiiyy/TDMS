import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { Shell } from './Shell';

function count(html: string, pattern: RegExp): number {
  return html.match(pattern)?.length ?? 0;
}

describe('Shell', () => {
  const html = renderToString(<Shell path="#/capar" />);

  it('renders the three navigation regions, each a labelled nav', () => {
    for (const region of ['sidebar', 'rail', 'bottom-bar']) {
      expect(html).toMatch(new RegExp(`<nav aria-label="Main navigation" data-nav="${region}"`));
    }
    expect(count(html, /<nav(?![^>]*aria-label=)/g)).toBe(0);
  });

  it('shows each region only at its breakpoint (phone, tablet md, desktop lg)', () => {
    expect(html).toMatch(/data-nav="sidebar"[^>]*class="[^"]*\bhidden\b[^"]*\blg:flex\b/);
    expect(html).toMatch(
      /data-nav="rail"[^>]*class="[^"]*\bhidden\b[^"]*\bmd:flex\b[^"]*\blg:hidden\b/,
    );
    expect(html).toMatch(/data-nav="bottom-bar"[^>]*class="[^"]*\bmd:hidden\b/);
  });

  it('has exactly one main landmark and a skip link to it as the first element', () => {
    expect(count(html, /<main\b/g)).toBe(1);
    expect(html).toMatch(/<main id="main-content" tabindex="-1"/);
    expect(html).toMatch(/^<div[^>]*><a href="#main-content"[^>]*>Skip to main content<\/a>/);
  });

  it('marks the active item with aria-current="page" in every navigation that lists it', () => {
    // CAPAR is in the sidebar, the rail and the bottom bar.
    expect(count(html, /aria-current="page"/g)).toBe(3);
    expect(count(html, /<a href="#\/capar" aria-current="page"/g)).toBe(3);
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

import { describe, expect, it } from 'vitest';
import type { ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { BottomBar } from './BottomBar';
import { allItems, findItem, visibleGroups } from './nav';
import { Rail } from './Rail';
import { AuthContext, type AuthApi } from '../auth/useAuth';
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

describe('Shell with capabilities (FS-27b)', () => {
  const access = (...perms: string[]) => ({
    capabilities: perms.map((perm) => ({ perm, scope: 'all' as const })),
  });

  it('lists an Admin item only when the capability list holds its PERM id', () => {
    const admin = renderToString(<Shell path="#/capar" access={access('PERM-113')} />);
    expect(admin).toContain('Audit log');
    const none = renderToString(<Shell path="#/capar" access={access()} />);
    expect(none).not.toContain('Audit log');
    expect(none).not.toContain('Permission matrix');
  });

  it('shows the permission-denied state for a hash path the list does not allow', () => {
    const html = renderToString(<Shell path="#/settings" access={access('PERM-061')} />);
    expect(html).toContain('You do not have access to this screen.');
    expect(html).not.toContain('This module is not built yet.');
  });

  it('shows the acting-as banner on the screen while the API reports a delegation', () => {
    const html = renderToString(
      <Shell
        path="#/capar"
        access={{
          capabilities: [],
          actingAs: {
            delegation_id: 'DLG-0001',
            role: 'senior',
            delegator: { user_id: 'USR-0002', short_name: 'Ana' },
            until: '2026-12-30',
          },
        }}
      />,
    );
    expect(html.replace(/<!-- -->/g, '')).toContain('Acting as Senior');
    expect(renderToString(<Shell path="#/capar" access={access()} />)).not.toContain('Acting as');
  });
});

// A signed-in context stub, so a screen that is allowed can render its loading state on the server.
const stub: AuthApi = {
  state: { status: 'loading' },
  signIn: () => Promise.resolve(undefined),
  changePassword: () => Promise.resolve({ ok: true }),
  signOut: () => Promise.resolve(undefined),
  retry: () => undefined,
  reportError: () => undefined,
  refreshAccess: () => Promise.resolve(),
};
const withAuth = (element: ReactElement) =>
  renderToString(<AuthContext.Provider value={stub}>{element}</AuthContext.Provider>);

describe('Shell protected paths and reduced navigation (FS-27b)', () => {
  const reduced = visibleGroups([{ perm: 'PERM-061', scope: 'all' }]);
  const links = (html: string) => html.match(/<a href="#\/[^"]+"/g) ?? [];

  it('denies a protected path when no access block exists (older API reply)', () => {
    for (const path of ['#/users', '#/settings', '#/audit', '#/permission-matrix', '#/lookups']) {
      const html = renderToString(<Shell path={path} />);
      expect(html, path).toContain('You do not have access to this screen.');
      expect(html, path).not.toContain('Loading');
    }
  });

  it('denies the audit screen for a PERM-113 scope narrower than all, but still lists it', () => {
    const narrow = { capabilities: [{ perm: 'PERM-113', scope: 'stores' as const }] };
    const html = renderToString(<Shell path="#/audit" access={narrow} />);
    expect(html).toContain('You do not have access to this screen.');
    expect(html).toContain('Audit log');
    const wide = { capabilities: [{ perm: 'PERM-113', scope: 'all' as const }] };
    const open = withAuth(<Shell path="#/audit" access={wide} />);
    expect(open).not.toContain('You do not have access to this screen.');
  });

  it('shows the Lookups screen frame, not the placeholder, when the capability is held', () => {
    const html = withAuth(
      <Shell path="#/lookups" access={{ capabilities: [{ perm: 'PERM-061', scope: 'all' }] }} />,
    );
    expect(html).toMatch(/<h1[^>]*>Lookups<\/h1>/);
    expect(html).not.toContain('This module is not built yet.');
  });

  it('the rail lists only the allowed items', () => {
    const html = renderToString(
      <Rail active={findItem('#/dashboard')} onExpand={() => undefined} groups={reduced} />,
    );
    expect(html).toContain('aria-label="Lookups"');
    expect(html).not.toContain('aria-label="Audit log"');
    expect(html).not.toContain('aria-label="Users"');
    // Lookups, Holidays, (FS-30) the six master data items and (FS-39) People: the items of PERM-061.
    for (const label of ['Brands', 'Regions', 'Locations', 'Positions', 'Stations', 'Programs'])
      expect(html).toContain(`aria-label="${label}"`);
    expect(links(html)).toHaveLength(allItems().filter((i) => i.perm === undefined).length + 9);
  });

  it('FS-30: shows the Brands screen with PERM-061 (all scope) and permission-denied without it', () => {
    const open = withAuth(
      <Shell path="#/brands" access={{ capabilities: [{ perm: 'PERM-061', scope: 'all' }] }} />,
    );
    expect(open).toMatch(/<h1[^>]*>Brands<\/h1>/);
    expect(open).not.toContain('This module is not built yet.');
    const denied = withAuth(<Shell path="#/brands" access={{ capabilities: [] }} />);
    expect(denied).toContain('You do not have access to this screen.');
    const narrow = withAuth(
      <Shell path="#/brands" access={{ capabilities: [{ perm: 'PERM-061', scope: 'brand' }] }} />,
    );
    expect(narrow).toContain('You do not have access to this screen.');
  });

  it.each([
    ['regions', 'Regions'],
    ['locations', 'Locations'],
    ['positions', 'Positions'],
    ['stations', 'Stations'],
    ['programs', 'Programs'],
  ])('FS-30: %s opens its screen with PERM-061 (all scope), denied without it', (id, title) => {
    const open = withAuth(
      <Shell path={`#/${id}`} access={{ capabilities: [{ perm: 'PERM-061', scope: 'all' }] }} />,
    );
    expect(open).toMatch(new RegExp(`<h1[^>]*>${title}</h1>`));
    expect(open).not.toContain('This module is not built yet.');
    const denied = withAuth(<Shell path={`#/${id}`} access={{ capabilities: [] }} />);
    expect(denied).toContain('You do not have access to this screen.');
  });

  it('the open More sheet lists only the allowed items', () => {
    const html = renderToString(
      <BottomBar active={findItem('#/capar')} initialOpen groups={reduced} />,
    );
    expect(html).toContain('Lookups');
    expect(html).not.toContain('Audit log');
    expect(html).not.toContain('Permission matrix');
  });
});

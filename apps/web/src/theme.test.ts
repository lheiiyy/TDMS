import { describe, expect, it } from 'vitest';
import css from './index.css?raw';

// Reads the theme tokens from index.css (the one place they live) and checks the contrast of
// every text pair the shell uses, in light and in dark (WCAG 2.2: 4.5:1 text, 3:1 focus ring and
// non-text). The pairs in ACCEPTED_CONTRAST_EXCEPTIONS are below their limit on purpose (owner
// decision, FS-15-EXACT): they are checked to stay exactly as listed.

function block(source: string, start: number): string {
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    if (source[i] === '}') depth -= 1;
    if (depth === 0) return source.slice(open + 1, i);
  }
  throw new Error('unbalanced block');
}

function tokens(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of body.matchAll(/--tdms-([a-z-]+):\s*(#[0-9a-f]{6});/g))
    out[match[1]] = match[2];
  return out;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const light = tokens(block(css, css.indexOf(':root')));
const darkMedia = block(css, css.indexOf('@media (prefers-color-scheme: dark)'));
const darkOverrides = tokens(block(darkMedia, darkMedia.indexOf(':root')));
// Dark only overrides the tokens that change. These are the only tokens allowed to keep their
// light value: the navigation is dark in both modes, and the lime fill and its ink do not change.
const SAME_IN_BOTH = [
  'accent',
  'on-accent',
  'warning',
  'nav',
  'nav-ink',
  'nav-label',
  'nav-line',
  'nav-focus',
  // FS-15-EXACT: brand panel, header, bottom bar and primary button are dark in both modes.
  'brand',
  'brand-hover',
  'brand-shade',
  'on-brand',
  'nav-muted',
  'nav-copy',
  'nav-raised',
  'nav-raised-hover',
  'header-ink',
  'nav-handle',
];
const dark = { ...light, ...darkOverrides };

const TEXT_PAIRS: [string, string][] = [
  ['ink', 'canvas'],
  ['ink', 'surface'],
  ['ink-secondary', 'canvas'],
  ['ink-secondary', 'surface'],
  ['ink-muted', 'canvas'],
  ['ink-muted', 'surface'],
  ['eyebrow', 'canvas'],
  ['eyebrow', 'surface'],
  ['danger', 'canvas'],
  ['danger', 'surface'],
  ['on-accent', 'accent'],
  ['secondary-ink', 'surface'],
  ['nav-ink', 'nav'],
  ['accent', 'nav'],
  // FS-15-EXACT pairs.
  ['ink-secondary', 'panel'],
  ['ink-muted', 'panel'],
  ['ink', 'panel'],
  ['notice-ink', 'notice-bg'],
  ['danger', 'danger-bg'],
  ['link', 'surface'],
  ['link', 'canvas'],
  ['on-brand', 'brand'],
  ['on-brand', 'brand-hover'],
  ['nav-muted', 'brand'],
  ['nav-copy', 'brand'],
  ['nav-ink', 'brand'],
  ['accent', 'brand'],
  ['header-ink', 'nav-raised'],
];
const FOCUS_PAIRS: [string, string][] = [
  ['focus', 'canvas'],
  ['focus', 'surface'],
  ['nav-focus', 'nav'],
  ['nav-focus', 'brand'],
  ['focus', 'panel'],
];
// WCAG 1.4.11 non-text contrast (3:1): icons that carry meaning (the met password rule).
const NON_TEXT_PAIRS: [string, string][] = [
  ['success', 'panel'],
  ['ink-muted', 'panel'],
];

/**
 * Pairs below their WCAG limit, accepted by the owner on 2026-12-04 (FS-15-EXACT, issue #128) to
 * match the approved prototype exactly. `ratio` is the measured contrast (two decimals) in each
 * mode. These pairs are taken out of the enforced lists; a test below checks that the list has
 * exactly these entries and that each value is still the one accepted.
 */
const ACCEPTED_CONTRAST_EXCEPTIONS = [
  {
    fg: 'input-line',
    bg: 'surface',
    limit: 3,
    ratio: { light: 1.44, dark: 1.69 },
    reason: 'input border, prototype value',
    decided: '2026-12-04',
  },
  {
    fg: 'input-line',
    bg: 'canvas',
    limit: 3,
    ratio: { light: 1.32, dark: 1.94 },
    reason: 'input border, prototype value',
    decided: '2026-12-04',
  },
  {
    fg: 'nav-label',
    bg: 'nav',
    limit: 4.5,
    ratio: { light: 4.18, dark: 4.18 },
    reason: 'navigation group label, prototype value',
    decided: '2026-12-04',
  },
] as const;

// The prototype's lime is a fill (active item, primary button) and is never text on a light
// background: it fails contrast there.
const LIME_TEXT_ON_LIGHT = 'accent on canvas (light) is below 4.5:1, so lime is never text there';

describe.each([
  ['light', light],
  ['dark', dark],
])('theme tokens (%s)', (_name, theme) => {
  it('reads the colour tokens from index.css', () => {
    expect(css.startsWith("@import 'tailwindcss';")).toBe(true);
    expect(Object.keys(theme).length).toBeGreaterThanOrEqual(20);
  });

  it('defines the same token names as the other scheme', () => {
    expect(Object.keys(theme).sort()).toEqual(Object.keys(light).sort());
  });

  it.each(TEXT_PAIRS)('%s on %s has text contrast of 4.5:1 or better', (fg, bg) => {
    expect(contrast(theme[fg], theme[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(FOCUS_PAIRS)('%s ring on %s has contrast of 3:1 or better', (fg, bg) => {
    expect(contrast(theme[fg], theme[bg])).toBeGreaterThanOrEqual(3);
  });

  it.each(NON_TEXT_PAIRS)('%s icon on %s has non-text contrast of 3:1 or better', (fg, bg) => {
    expect(contrast(theme[fg], theme[bg])).toBeGreaterThanOrEqual(3);
  });
});

describe('accepted contrast exceptions', () => {
  it('has exactly the owner-accepted entries', () => {
    expect(ACCEPTED_CONTRAST_EXCEPTIONS.map((e) => `${e.fg} on ${e.bg}`)).toEqual([
      'input-line on surface',
      'input-line on canvas',
      'nav-label on nav',
    ]);
    for (const entry of ACCEPTED_CONTRAST_EXCEPTIONS) expect(entry.decided).toBe('2026-12-04');
  });

  it('keeps every listed pair out of the enforced lists', () => {
    const enforced = [...TEXT_PAIRS, ...FOCUS_PAIRS, ...NON_TEXT_PAIRS].map(
      ([f, b]) => `${f}|${b}`,
    );
    for (const entry of ACCEPTED_CONTRAST_EXCEPTIONS)
      expect(enforced).not.toContain(`${entry.fg}|${entry.bg}`);
  });

  it.each(ACCEPTED_CONTRAST_EXCEPTIONS)(
    '$fg on $bg stays at the accepted ratio, below its limit',
    (entry) => {
      for (const [mode, theme] of [
        ['light', light],
        ['dark', dark],
      ] as const) {
        const measured = contrast(theme[entry.fg], theme[entry.bg]);
        expect(measured, mode).toBeLessThan(entry.limit);
        expect(measured.toFixed(2), mode).toBe(entry.ratio[mode].toFixed(2));
      }
    },
  );

  it('uses the owner-accepted values', () => {
    expect(light['input-line']).toBe('#d6d8cd');
    expect(dark['input-line']).toBe('#4a4a38');
    expect(light['nav-label']).toBe('#7d806b');
  });
});

describe('dark scheme overrides', () => {
  it('overrides every token except the ones allowed to stay equal', () => {
    const expected = Object.keys(light)
      .filter((name) => !SAME_IN_BOTH.includes(name))
      .sort();
    expect(Object.keys(darkOverrides).sort()).toEqual(expected);
  });

  it('lists only real light tokens as allowed to stay equal', () => {
    for (const name of SAME_IN_BOTH) expect(Object.keys(light)).toContain(name);
  });
});

describe('lime on a light background', () => {
  it(LIME_TEXT_ON_LIGHT, () => {
    expect(contrast(light.accent, light.canvas)).toBeLessThan(4.5);
    expect(contrast(light.accent, light.surface)).toBeLessThan(4.5);
  });
});

describe('prototype values', () => {
  it('uses the approved light values', () => {
    expect(light.nav).toBe('#1d1d14');
    expect(light['nav-ink']).toBe('#d4d6c4');
    expect(light.accent).toBe('#c8dc2e');
    expect(light['on-accent']).toBe('#17170f');
    expect(light.canvas).toBe('#f4f5ef');
    expect(light.eyebrow).toBe('#5d7210');
    expect(light.danger).toBe('#b3261e');
  });

  it('keeps the navigation dark in both modes', () => {
    expect(dark.nav).toBe('#1d1d14');
    expect(dark['nav-ink']).toBe(light['nav-ink']);
  });

  it('uses no outside font or icon URL', () => {
    expect(/url\(\s*['"]?https?:/.test(css)).toBe(false);
    expect(css.includes('@import url(')).toBe(false);
  });
});

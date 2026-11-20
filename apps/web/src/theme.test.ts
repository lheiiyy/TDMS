import { describe, expect, it } from 'vitest';
import css from './index.css?raw';

// Reads the theme tokens from index.css (the one place they live) and checks the contrast of
// every text pair the shell uses, in light and in dark (WCAG 2.2: 4.5:1 text, 3:1 focus ring).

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
const dark = tokens(block(darkMedia, darkMedia.indexOf(':root')));

const TEXT_PAIRS: [string, string][] = [
  ['ink', 'canvas'],
  ['ink', 'surface'],
  ['ink-muted', 'canvas'],
  ['ink-muted', 'surface'],
  ['accent', 'canvas'],
  ['accent', 'surface'],
  ['on-accent', 'accent'],
  ['on-accent-soft', 'accent-soft'],
];
const FOCUS_PAIRS: [string, string][] = [
  ['focus', 'canvas'],
  ['focus', 'surface'],
];

describe.each([
  ['light', light],
  ['dark', dark],
])('theme tokens (%s)', (_name, theme) => {
  it('reads the colour tokens from index.css', () => {
    expect(css.startsWith("@import 'tailwindcss';")).toBe(true);
    expect(Object.keys(theme).length).toBeGreaterThanOrEqual(10);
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
});

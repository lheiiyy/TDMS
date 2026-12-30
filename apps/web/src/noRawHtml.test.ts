import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { escapeHtml, expectAbsent, expectPlainText, hasInjectedMarkup, HOSTILE } from './hostile';

// FS-40-XSSTEST, PLAN section 15 item 25(f): no raw HTML sink in the web source, and the helper
// that the hostile-string tests rely on really catches injected markup.
const SRC = dirname(fileURLToPath(import.meta.url));
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) &&
      !/\.test\.tsx?$/.test(entry.name) &&
      entry.name !== 'hostile.ts'
      ? [path]
      : [];
  });
}

describe('raw HTML sinks', () => {
  const files = sourceFiles(SRC);
  it('reads the web source', () => {
    expect(files.length).toBeGreaterThan(50);
  });
  it.each([
    'dangerouslySetInnerHTML',
    'innerHTML',
    'outerHTML',
    'insertAdjacentHTML',
    'document.write',
    'eval(',
    'new Function(',
  ])('has no %s outside tests', (sink) => {
    const found = files.filter((f) => readFileSync(f, 'utf8').includes(sink));
    expect(found).toEqual([]);
  });
  it('sets no document.title from data', () => {
    expect(files.filter((f) => readFileSync(f, 'utf8').includes('document.title'))).toEqual([]);
  });
});

describe('hostile helpers', () => {
  it('accept escaped text', () => {
    for (const h of HOSTILE)
      expect(() => expectPlainText(`<p>${escapeHtml(h)}</p>`, h, 'x')).not.toThrow();
  });
  it('reject injected markup and raw text', () => {
    expect(hasInjectedMarkup('<p><script>alert(1)</script></p>')).toBe(true);
    expect(() =>
      expectPlainText('<p><img src=x onerror=alert(1)></p>', HOSTILE[1] ?? '', 'x'),
    ).toThrow();
    expect(() => expectPlainText('<p>other</p>', HOSTILE[0] ?? '', 'x')).toThrow();
    expect(() =>
      expectAbsent(`<p>${escapeHtml(HOSTILE[0] ?? '')}</p>`, HOSTILE[0] ?? '', 'x'),
    ).toThrow();
  });
});

describe('hostile helper on attributes', () => {
  it('treats an escaped handler inside an attribute value as text and a real handler as markup', () => {
    expect(
      hasInjectedMarkup('<button aria-label="Open &lt;img onerror=alert(1)&gt;">x</button>'),
    ).toBe(false);
    expect(hasInjectedMarkup('<button onclick=alert(1)>x</button>')).toBe(true);
  });
});

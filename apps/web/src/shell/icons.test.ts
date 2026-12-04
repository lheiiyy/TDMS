import { describe, expect, it } from 'vitest';
import { ICON_NAMES } from './icons';
import { allItems } from './nav';

describe('icons', () => {
  it('has a glyph for every navigation item and for the shell controls', () => {
    for (const item of allItems()) expect(ICON_NAMES, item.id).toContain(item.id);
    for (const name of ['more', 'menu', 'close']) expect(ICON_NAMES).toContain(name);
  });
});

'use strict';
// PLAT-001: the legacy suite runs with no third-party dependency.
// Replaced in FS-02: the repository root now has dependencies (the new stack), so the old
// "package.json declares no dependencies" check cannot hold. The intent is kept: the legacy
// suite is a plain `node --test` run and nothing under archive/apps-script/ needs node_modules.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { builtinModules } = require('node:module');

const ARCHIVE = path.join(__dirname, '..');
const ROOT = path.join(ARCHIVE, '..', '..');

function jsFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...jsFiles(p));
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

test('PLAT-001 the legacy suite is a plain node --test run in a folder with no package.json', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.scripts['test:legacy'], /node --test/);
  assert.equal(fs.existsSync(path.join(ARCHIVE, 'package.json')), false);
  assert.equal(fs.existsSync(path.join(ARCHIVE, 'node_modules')), false);
});

test('PLAT-001 no legacy file requires a third-party package', () => {
  const builtins = new Set(builtinModules);
  const bad = [];
  for (const f of jsFiles(ARCHIVE)) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const name = m[1];
      if (name.startsWith('.') || name.startsWith('node:') || builtins.has(name.split('/')[0])) continue;
      bad.push(`${path.relative(ARCHIVE, f)}: ${name}`);
    }
  }
  assert.deepEqual(bad, []);
});

'use strict';
// The dev and test push (tools/deploy.js, clasp rootDir "src") must never carry tests, fakes or tooling. This test fails if a
// test file, a fake or a test folder ever appears under src/, and if the deploy script stops insisting on rootDir "src".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? [p, ...walk(p)] : [p];
  });
}

test('push contents: nothing under src/ is a test, a fake, a contract or a fixture', () => {
  const bad = walk(path.join(ROOT, 'src')).map((p) => path.relative(ROOT, p).split(path.sep).join('/')).filter((rel) => /(^|\/)(tests?|fakes?|contracts?|fixtures?|__tests__|node_modules)(\/|$)|\.(test|spec|contract)\.js$/i.test(rel));
  assert.deepEqual(bad, []);
});

test('push contents: the clasp template and the deploy script both fix rootDir to src', () => {
  assert.equal(JSON.parse(fs.readFileSync(path.join(ROOT, '.clasp.json.template'), 'utf8')).rootDir, 'src');
  assert.match(fs.readFileSync(path.join(ROOT, 'tools', 'lib', 'deploy-args.js'), 'utf8'), /cfg\.rootDir !== 'src'/);
});

test('push contents: the repository ignore file keeps no tests path out of reach of the rootDir rule (tests/ sits beside src/, not inside)', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'tests')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'src', 'tests')), false);
});

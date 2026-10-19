'use strict';
// The Apps Script contract runner (tools/build-contract-runner.js) is run here in a vm that holds the same global names as the dev
// project (the src files, plus stand-ins for CacheService, LockService, PropertiesService, Logger, Session and Utilities).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { build, main } = require('../../tools/build-contract-runner');

const ROOT = path.join(__dirname, '..', '..');
const SRC = ['rules/dates.js', 'platform/ports.js', 'platform/clock.js', 'platform/ids.js', 'platform/lock.js', 'platform/cache.js', 'core/env.js'];

function world(opts) {
  const o = opts || {};
  const props = new Map(Object.entries(o.props || { ENV: 'dev', DB_ID: 'not-logged', DRIVE_ROOT_ID: 'not-logged-either' }));
  const cache = new Map();
  const lockState = { held: false };
  const log = [];
  const ctx = {
    Logger: { log: (l) => log.push(String(l)) },
    Session: { getScriptTimeZone: () => 'Asia/Manila' },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => { props.set(k, v); },
        deleteProperty: (k) => { props.delete(k); },
        getKeys: () => [...props.keys()],
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (o.brokenCache ? null : cache.has(k) ? cache.get(k) : null),
        put: (k, v) => { cache.set(k, v); },
        remove: (k) => { cache.delete(k); },
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => { if (lockState.held) return false; lockState.held = true; return true; },
        releaseLock: () => { lockState.held = false; },
      }),
    },
    Math: Math, Date: Date, Intl: Intl, Object: Object, Array: Array, Number: Number, String: String, JSON: JSON, Error: Error, RegExp: RegExp, Map: Map, Set: Set,
  };
  vm.createContext(ctx);
  for (const f of SRC) vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', f), 'utf8').replace(/if \(typeof module[^\n]*\n/, ''), ctx, { filename: f });
  vm.runInContext(build(), ctx, { filename: 'ContractRun.gs' });
  return { ctx, props, cache, log };
}

test('contract runner: the built file runs in a project-like world and passes every contract', () => {
  const w = world();
  const result = vm.runInContext('runPortContracts()', w.ctx);
  assert.equal(result.ok, true, w.log.join('\n'));
  assert.equal(result.failed, 0);
  assert.ok(result.passed >= 20, 'passed ' + result.passed);
  assert.match(w.log[w.log.length - 1], /^PORT CONTRACTS: PASS \d+\/\d+ \(skipped \d+\)$/);
});

test('contract runner: it leaves nothing behind (no test epoch, no test cache entry) and changes no other property', () => {
  const w = world();
  vm.runInContext('runPortContracts()', w.ctx);
  assert.deepEqual([...w.props.keys()].sort(), ['DB_ID', 'DRIVE_ROOT_ID', 'ENV']);
  assert.equal(w.props.get('ENV'), 'dev');
  assert.equal(w.cache.size, 0);
});

test('contract runner: the log holds counts, titles and key names, never a value, an ID or a URL', () => {
  const w = world();
  vm.runInContext('runPortContracts()', w.ctx);
  const text = w.log.join('\n');
  assert.doesNotMatch(text, /not-logged|https?:|docs\.google|script\.google/i);
  assert.match(text, /props: ENV present: true; DB_ID present: true; names: DB_ID, DRIVE_ROOT_ID, ENV/);
});

test('contract runner: it refuses to run unless ENV is dev or test, and then touches nothing', () => {
  for (const env of ['live', undefined, 'prod']) {
    const props = env === undefined ? { DB_ID: 'x' } : { ENV: env, DB_ID: 'x' };
    const w = world({ props });
    const result = vm.runInContext('runPortContracts()', w.ctx);
    assert.equal(result.refused, true);
    assert.match(w.log.join('\n'), /^REFUSED/);
    assert.deepEqual([...w.props.keys()].sort(), Object.keys(props).sort());
    assert.equal(w.cache.size, 0);
  }
  const t = world({ props: { ENV: 'test' } });
  assert.equal(vm.runInContext('runPortContracts()', t.ctx).ok, true);
});

test('contract runner: a failing adapter makes the run FAIL and names the case, without leaking anything', () => {
  const w = world({ brokenCache: true });
  const result = vm.runInContext('runPortContracts()', w.ctx);
  assert.equal(result.ok, false);
  assert.ok(result.failed > 0);
  const text = w.log.join('\n');
  assert.match(text, /FAILED: cache: put then get returns the text/);
  assert.match(w.log[w.log.length - 1], /^PORT CONTRACTS: FAIL \d+\/\d+ \(skipped \d+\)$/);
  assert.deepEqual([...w.props.keys()].sort(), ['DB_ID', 'DRIVE_ROOT_ID', 'ENV'], 'even a failing run cleans up');
});

test('contract runner: the build tool writes the file to the path asked for and nowhere under src/', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdms-runner-'));
  try {
    const out = path.join(dir, 'ContractRun.gs');
    const orig = console.log;
    console.log = () => {};
    try {
      assert.equal(main(['--out', out]), 0);
    } finally {
      console.log = orig;
    }
    const text = fs.readFileSync(out, 'utf8');
    assert.match(text, /^\/\/ TEMPORARY FILE/);
    assert.match(text, /function runPortContracts\(\)/);
    assert.equal(text.includes('require('), false, 'the bundle needs no module loader');
    assert.equal(text.includes('node:'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('contract runner: the only public function is runPortContracts, and the repository has no such function under src/', () => {
  const names = [...build().matchAll(/^function\s+([A-Za-z0-9_$]+)\s*\(/gm)].map((m) => m[1]);
  assert.deepEqual(names, ['runPortContracts']);
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(path.join(ROOT, 'src'))) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /runPortContracts/, f);
});

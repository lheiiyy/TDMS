#!/usr/bin/env node
'use strict';
// Builds dist/ContractRun.gs: ONE temporary Apps Script file that runs the portable port contracts (tests/platform/contracts) against
// the real adapters in a dev or test project. Leo pastes it into the project editor, runs `runPortContracts`, copies the log, and deletes
// the file. It is never pushed (it is outside src/, and dist/ is git-ignored) and never part of the live project.
// Usage: node tools/build-contract-runner.js [--out path]
// No dependencies. See tools/README.md and docs/runbooks/dev-environment.md.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const CONTRACTS = ['clock', 'ids', 'lock', 'cache', 'epochstore'];

const SHIM = `
  // A small assert for Apps Script. It supports what the contracts use: equal (strict), deepEqual, ok, match, doesNotMatch, throws.
  function fail_(message) { const e = new Error(message); e.contractFailure = true; throw e; }
  function same_(a, b) {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a !== a && b !== b;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    if (ka.length !== kb.length) return false;
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i] || !same_(a[ka[i]], b[kb[i]])) return false;
    return true;
  }
  const assert = {
    equal: function (a, b, m) { if (a !== b) fail_(m || 'equal failed'); },
    deepEqual: function (a, b, m) { if (!same_(a, b)) fail_(m || 'deepEqual failed'); },
    ok: function (v, m) { if (!v) fail_(m || 'ok failed'); },
    match: function (s, re, m) { if (typeof s !== 'string' || !re.test(s)) fail_(m || 'match failed'); },
    doesNotMatch: function (s, re, m) { if (typeof s === 'string' && re.test(s)) fail_(m || 'doesNotMatch failed'); },
    throws: function (fn, matcher, m) {
      let thrown = null;
      try { fn(); } catch (e) { thrown = e; }
      if (thrown === null) fail_(m || 'did not throw');
      if (matcher instanceof RegExp && !matcher.test(String(thrown && thrown.message))) fail_(m || 'threw the wrong error');
      if (typeof matcher === 'function' && !(matcher instanceof RegExp) && matcher(thrown) !== true) fail_(m || 'threw the wrong error');
    },
  };`;

const RUNNER = `
  // Log lines carry case titles and counts only: no property value, key content, ID or URL.
  function say_(line) { Logger.log(line); }

  function run() {
    const env = Env.read().env;
    if (env !== 'dev' && env !== 'test') {
      say_('REFUSED: the ENV property is not dev or test. Delete this file from the project.');
      return { ok: false, refused: true };
    }
    const deps = { Ports: Ports, DateRules: DateRules };
    const runId = 'CT' + Math.floor(Math.random() * 1e6).toString(36);
    const cacheKeys = [];
    const scriptCache = CacheService.getScriptCache();
    const realCache = Cache.create(Env.epochStore());
    const realEpochs = Env.epochStore();

    // Every key and epoch name used by a contract gets a prefix that is new for each case, so the run never touches real cache entries or
    // real epochs and no case sees another case's counters. A value that is not usable text is passed through, so the checks still fire.
    let seq = 0;
    function prefixed() {
      seq += 1;
      const prefix = runId + seq.toString(36) + '_';
      const p = function (k) { return typeof k === 'string' && k !== '' ? prefix + k : k; };
      return {
        cache: {
          get: function (k) { return realCache.get(p(k)); },
          put: function (k, v, t) { const r = realCache.put(p(k), v, t); if (typeof k === 'string' && k !== '') cacheKeys.push(p(k)); return r; },
          remove: function (k) { return realCache.remove(p(k)); },
          getEpoch: function (n) { return realCache.getEpoch(p(n)); },
          bumpEpoch: function (n) { return realCache.bumpEpoch(p(n)); },
        },
        store: {
          read: function (n) { return realEpochs.read(p(n)); },
          bump: function (n) { return realEpochs.bump(p(n)); },
        },
      };
    }
    const makers = {
      clock: function () { return { port: Clock }; },
      ids: function () { return { port: Ids }; },
      lock: function () { return { port: Lock.create() }; },
      cache: function () { return { port: prefixed().cache, evictAll: function () { cacheKeys.forEach(function (k) { scriptCache.remove(k); }); } }; },
      epochstore: function () { return { store: prefixed().store }; },
    };

    let passed = 0;
    let failed = 0;
    let skipped = 0;
    const failures = [];
    try {
      Object.keys(contracts).forEach(function (name) {
        let p = 0;
        let f = 0;
        let s = 0;
        contracts[name](makers[name], deps).forEach(function (c) {
          const given = makers[name]();
          const missing = c.needs.filter(function (n) { return !given[n]; });
          if (missing.length) { s += 1; return; }
          try {
            c.run(assert);
            p += 1;
          } catch (e) {
            f += 1;
            failures.push(c.title + (e && e.contractFailure ? ' -> ' + e.message : ' -> an error was thrown'));
          }
        });
        say_(name + ': ' + p + ' passed, ' + f + ' failed, ' + s + ' skipped');
        passed += p; failed += f; skipped += s;
      });
    } finally {
      cacheKeys.forEach(function (k) { scriptCache.remove(k); });
      const props = PropertiesService.getScriptProperties();
      props.getKeys().forEach(function (k) { if (k.indexOf('EPOCH_' + runId) === 0) props.deleteProperty(k); });
    }

    // Props: names only. Values are never logged.
    const names = Env.propsPort().keys().filter(function (k) { return k.indexOf('EPOCH_') !== 0; });
    say_('props: ENV present: ' + (Env.propsPort().get('ENV') !== null) + '; DB_ID present: ' + (Env.propsPort().get('DB_ID') !== null) + '; names: ' + names.join(', '));
    say_('lock: cases that need a second execution are skipped here (spike S-06 measured that case)');
    failures.forEach(function (t) { say_('FAILED: ' + t); });
    const ok = failed === 0;
    say_('PORT CONTRACTS: ' + (ok ? 'PASS ' : 'FAIL ') + passed + '/' + (passed + failed) + ' (skipped ' + skipped + ')');
    return { ok: ok, passed: passed, failed: failed, skipped: skipped };
  }`;

function readContract(name) {
  const src = fs.readFileSync(path.join(ROOT, 'tests', 'platform', 'contracts', name + '.contract.js'), 'utf8');
  return src.replace(/^'use strict';\n/, '');
}

function build() {
  const parts = [
    '// TEMPORARY FILE, generated by tools/build-contract-runner.js (slice 1-004).',
    '// Paste it as a new script file in the DEV or TEST project, run runPortContracts, copy the log, then DELETE this file.',
    '// It logs counts and case titles only. It refuses to run unless the ENV property is dev or test.',
    '',
    'const ContractRun_ = (function () {',
    SHIM,
    '  const contracts = {};',
  ];
  for (const name of CONTRACTS) {
    parts.push(`  contracts.${name} = (function () {\n    const module = { exports: null };\n${readContract(name).split('\n').map((l) => '    ' + l).join('\n')}\n    return module.exports;\n  })();`);
  }
  parts.push(RUNNER, '  return { run: run };', '})();', '', 'function runPortContracts() {', '  return ContractRun_.run();', '}', '');
  return parts.join('\n');
}

function main(argv) {
  const i = argv.indexOf('--out');
  const out = i >= 0 ? argv[i + 1] : path.join(ROOT, 'dist', 'ContractRun.gs');
  if (!out) {
    console.error('--out needs a path.');
    return 1;
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, build());
  console.log('Wrote ' + path.relative(ROOT, out) + '. Paste it into the dev project as a temporary file, run runPortContracts, then delete the file.');
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { build, main };

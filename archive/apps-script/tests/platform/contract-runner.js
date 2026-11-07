'use strict';
// Registers the cases of a portable contract with the Node test runner. The same cases run in Apps Script through the bundle built by
// tools/build-contract-runner.js (slice 1-004).
const test = require('node:test');
const assert = require('node:assert/strict');
const Ports = require('../../src/platform/ports');
const DateRules = require('../../src/rules/dates');

const deps = { Ports: Ports, DateRules: DateRules };

// A case may list `needs` (extra things make() returns, such as `other` or `touched`). Where make() does not provide them the case is
// not run (in Apps Script there is no second lock execution, for example). The Node fakes provide everything.
function register(label, contract, make) {
  for (const c of contract(make, deps)) {
    test(`${label} ${c.title}`, (t) => {
      const given = make();
      const missing = c.needs.filter((n) => given === undefined || given === null || !given[n]);
      if (missing.length) return t.skip('needs ' + missing.join(', '));
      return c.run(assert);
    });
  }
}

module.exports = { register, deps };

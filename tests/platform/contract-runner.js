'use strict';
// Registers the cases of a portable contract with the Node test runner. The same cases run in Apps Script through the bundle built by
// tools/build-contract-runner.js (slice 1-004).
const test = require('node:test');
const assert = require('node:assert/strict');
const Ports = require('../../src/platform/ports');
const DateRules = require('../../src/rules/dates');

const deps = { Ports: Ports, DateRules: DateRules };

function register(label, contract, make) {
  for (const c of contract(make, deps)) test(`${label} ${c.title}`, () => c.run(assert));
}

module.exports = { register, deps };

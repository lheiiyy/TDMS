'use strict';
// ARC-16: LockService only in the Lock adapter; CacheService only in the Cache adapter.
const { defineArc } = require('./lib/harness');
const { arc16 } = require('./lib/checks');

defineArc({
  id: 'ARC-16',
  title: 'LockService only in platform/lock, CacheService only in platform/cache',
  check: arc16,
  violations: {
    'LockService in a service': { 'src/services/VisitService.js': 'function f() { return LockService.getScriptLock(); }\n' },
    'LockService in the cache adapter': { 'src/platform/cache.js': 'function f() { return LockService.getScriptLock(); }\n' },
    'CacheService in the repository': { 'src/repository/Base.js': 'function f() { return CacheService.getScriptCache(); }\n' },
    'CacheService in the lock adapter': { 'src/platform/lock.js': 'function f() { return CacheService.getScriptCache(); }\n' },
    'CacheService in core': { 'src/core/portHelpers.js': 'function f() { return CacheService.getScriptCache(); }\n' },
  },
  clean: {
    'src/platform/lock.js': 'function create() { return LockService.getScriptLock(); }\n',
    'src/platform/cache.js': 'function create() { return CacheService.getScriptCache(); }\n',
    'src/services/VisitService.js': '// LockService and CacheService are named only in this comment\nconst x = 1;\n',
  },
});

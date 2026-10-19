'use strict';
// ARC-15: core/ never names a platform/ adapter global. A core helper receives the port it needs as an argument.
const { defineArc } = require('./lib/harness');
const { arc15 } = require('./lib/checks');

const PLATFORM = {
  'src/platform/clock.js': 'const Clock = (function () { return {}; })();\n',
  'src/platform/cache.js': 'const Cache = (function () { return {}; })();\nfunction helper_() {}\n',
};

defineArc({
  id: 'ARC-15',
  title: 'core/ never references a platform/ adapter global',
  check: arc15,
  violations: {
    'a core helper names the Clock adapter': { ...PLATFORM, 'src/core/portHelpers.js': 'function f() { return Clock.now(); }\n' },
    'a core helper names the Cache adapter': { ...PLATFORM, 'src/core/other.js': 'const c = (function () { return Cache.get("k"); })();\n' },
    'a core helper requires a platform file': { ...PLATFORM, 'src/core/portHelpers.js': "const c = require('../platform/cache');\n" },
  },
  clean: {
    ...PLATFORM,
    'src/core/portHelpers.js': 'function cachedRead(cache, key) { return cache.get(key); }\n// Clock and Cache appear only in this comment\n',
    'src/services/Other.js': 'function f() { return Clock.now(); }\n',
  },
});

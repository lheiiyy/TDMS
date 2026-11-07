'use strict';
// ARC-14 (D075 layer rule): core/ may call rules/, but rules/ must never reference a core/ global or path.
const { defineArc } = require('./lib/harness');
const { arc14 } = require('./lib/checks');

const CORE = {
  'src/core/errors.js': "const Errors = (function () { return {}; })();\nfunction helper_() {}\nif (typeof module !== 'undefined') module.exports = Errors;\n",
  'src/core/validate.js': 'const Validate = (function () { return {}; })();\n',
};

defineArc({
  id: 'ARC-14',
  title: 'rules/ never references a core/ global or path',
  check: arc14,
  violations: {
    'a rule uses a core global': { ...CORE, 'src/rules/grade.js': 'function g(x) { return Validate.run(x, {}); }\n' },
    'a rule uses another core global': { ...CORE, 'src/rules/sla.js': 'const r = (function () { return Errors.validation([]); })();\n' },
    'a rule requires a core file': { ...CORE, 'src/rules/grade.js': "const e = require('../core/errors');\n" },
    'a rule names core in a path': { ...CORE, 'src/rules/grade.js': "const e = require('../../src/core/validate.js');\n" },
  },
  clean: {
    ...CORE,
    'src/rules/dates.js': 'const DateRules = (function () { function f() { return 1; } return { f: f }; })();\n',
    'src/core/validate2.js': 'function v() { return DateRules.f(); }\n',
    'src/rules/note.js': '// Errors and Validate are mentioned only in this comment\nconst x = 1;\n',
  },
});

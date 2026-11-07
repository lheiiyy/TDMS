'use strict';
// In-memory fake of the Clock port. create({ now, utcOffsetMinutes }) returns { port, advanceMs, set }.
// today() is the date in the organisation zone: the UTC time plus the offset (default +480 minutes, Asia/Manila, SY-011).
const DateRules = require('../../src/rules/dates');

function create(opts) {
  const o = opts || {};
  const offset = o.utcOffsetMinutes === undefined ? 480 : o.utcOffsetMinutes;
  let ms = DateRules.timestampToMs(o.now || '2026-10-19T03:25:10.964Z');
  return {
    port: {
      now: () => DateRules.msToTimestamp(ms),
      today: () => DateRules.msToTimestamp(ms + offset * 60000).slice(0, 10),
    },
    advanceMs: (n) => { ms += n; },
    set: (now) => { ms = DateRules.timestampToMs(now); },
  };
}

module.exports = { create };

'use strict';
// In-memory fake of the Mail port. create({ dailyQuota }) returns { port, sent, failNext }.
// The daily quota is an option (default 100, measured in spike S-06); it is a platform figure, not a business rule.
const ADDRESS = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function create(opts) {
  const quota = opts && opts.dailyQuota !== undefined ? opts.dailyQuota : 100;
  if (!Number.isInteger(quota) || quota < 0) throw new Error('The daily quota must be a whole number, 0 or more.');
  let remaining = quota;
  let fail = false;
  const sent = [];
  return {
    port: {
      send(m) {
        if (!m || typeof m.subject !== 'string' || m.subject === '') throw new Error('A subject is required.');
        if (!((typeof m.text === 'string' && m.text !== '') || (typeof m.html === 'string' && m.html !== ''))) throw new Error('A text or html body is required.');
        if (typeof m.to !== 'string' || !ADDRESS.test(m.to)) return { ok: false, reason: 'INVALID_ADDRESS' };
        if (remaining < 1) return { ok: false, reason: 'QUOTA' };
        if (fail) {
          fail = false;
          return { ok: false, reason: 'FAILED' };
        }
        remaining -= 1;
        sent.push({ to: m.to, subject: m.subject, text: m.text, html: m.html });
        return { ok: true };
      },
      remainingQuota: () => remaining,
    },
    sent: sent,
    failNext: () => { fail = true; },
  };
}

module.exports = { create };

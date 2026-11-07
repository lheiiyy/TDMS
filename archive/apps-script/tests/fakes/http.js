'use strict';
// In-memory fake of the Http port. create({ allowHosts, routes }) returns { port, requests }.
// https only, only the allowed hosts, and an error never repeats the URL it refused. `routes` maps a full URL to a canned answer.
function create(opts) {
  const allow = ((opts && opts.allowHosts) || []).slice();
  const routes = (opts && opts.routes) || {};
  const requests = [];
  return {
    port: {
      fetch(req) {
        const r = req || {};
        let u = null;
        try {
          u = typeof r.url === 'string' && r.url !== '' ? new URL(r.url) : null;
        } catch (e) {
          u = null;
        }
        if (!u) throw new Error('Invalid URL.');
        if (u.protocol !== 'https:' || allow.indexOf(u.hostname) === -1) throw new Error('Host not allowed.');
        const method = r.method === undefined ? 'GET' : r.method;
        if (method !== 'GET' && method !== 'POST') throw new Error('Unsupported method.');
        if (r.timeoutMs !== undefined && (!Number.isInteger(r.timeoutMs) || r.timeoutMs < 1)) throw new Error('Invalid timeout.');
        requests.push({ url: r.url, method: method, headers: r.headers || {}, body: r.body });
        const hit = routes[r.url];
        return hit ? { status: hit.status, headers: hit.headers || {}, body: hit.body === undefined ? '' : hit.body } : { status: 404, headers: {}, body: '' };
      },
    },
    requests: requests,
  };
}

module.exports = { create };

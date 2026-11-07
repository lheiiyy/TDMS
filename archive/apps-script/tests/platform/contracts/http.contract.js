'use strict';
// Port contract: Http (the only outbound call, UrlFetchApp). https only, and only hosts on the allowlist given at construction.
// make({ allowHosts, routes }) returns { port }; `routes` maps a URL to a canned response in the fake.

module.exports = function httpContract(make, deps) {
  const cases = [];
  const add = (title, run, needs) => cases.push({ title: title, run: run, needs: needs || [] });
  const HOST = 'api.example.test';
  const URL_OK = 'https://' + HOST + '/v1/ping';
  const build = () => make({ allowHosts: [HOST], routes: { [URL_OK]: { status: 200, headers: { 'content-type': 'application/json' }, body: '{"ok":true}' } } });

  add('http: an allowed https call returns status, headers and body', (assert) => {
    const r = build().port.fetch({ url: URL_OK });
    assert.equal(r.status, 200);
    assert.equal(r.body, '{"ok":true}');
    assert.equal(typeof r.headers, 'object');
  });
  add('http: http, other schemes and hosts off the allowlist are refused without echoing the URL', (assert) => {
    const { port } = build();
    for (const url of ['http://' + HOST + '/v1/ping', 'ftp://' + HOST + '/x', 'https://evil.example.test/steal?token=abc', 'https://' + HOST + '.evil.test/x', 'not a url', '', null]) {
      assert.throws(() => port.fetch({ url: url }), (e) => e instanceof Error && !/evil|token|abc/.test(e.message) && /not allowed|invalid/i.test(e.message), String(url));
    }
  });
  add('http: a non-2xx answer is returned as it is, not thrown', (assert) => {
    const { port } = make({ allowHosts: [HOST], routes: { ['https://' + HOST + '/missing']: { status: 404, headers: {}, body: '' } } });
    assert.equal(port.fetch({ url: 'https://' + HOST + '/missing' }).status, 404);
  });
  add('http: the method must be GET or POST, and the timeout a whole number of milliseconds', (assert) => {
    const { port } = build();
    assert.throws(() => port.fetch({ url: URL_OK, method: 'DELETE' }), /method/i);
    assert.throws(() => port.fetch({ url: URL_OK, timeoutMs: 1.5 }), /timeout/i);
    assert.equal(port.fetch({ url: URL_OK, method: 'GET', timeoutMs: 5000 }).status, 200);
  });
  add('http: the port offers fetch only', (assert) => {
    assert.deepEqual(Object.keys(build().port), ['fetch']);
  });
  return cases;
};

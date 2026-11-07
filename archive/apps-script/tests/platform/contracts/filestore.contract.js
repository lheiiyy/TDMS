'use strict';
// Port contract: FileStore (ARCHITECTURE §9). Private folders only. The port gives ids and sizes, never a URL, and has no way to share
// a file or to delete it for good (trash only, FX-025). make() returns { port }.

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

module.exports = function fileStoreContract(make, deps) {
  const cases = [];
  const add = (title, run, needs) => cases.push({ title: title, run: run, needs: needs || [] });
  add('filestore: put returns an id and the size in bytes; get returns the same content', (assert) => {
    const { port } = make();
    const saved = port.put({ folder: 'library/2026/10', name: 'a.txt', mime: 'text/plain', base64: b64('hello') });
    assert.equal(typeof saved.id, 'string');
    assert.equal(saved.size, 5);
    const got = port.get(saved.id);
    assert.deepEqual(got, { id: saved.id, name: 'a.txt', mime: 'text/plain', size: 5, base64: b64('hello') });
  });
  add('filestore: nothing it returns carries a URL or a link', (assert) => {
    const { port } = make();
    const saved = port.put({ folder: 'exports', name: 'a.txt', mime: 'text/plain', base64: b64('x') });
    const all = JSON.stringify([saved, port.get(saved.id), port.list('exports')]);
    assert.doesNotMatch(all, /https?:|drive\.google|docs\.google|url|link/i);
  });
  add('filestore: list shows the live files of a folder with no content; trash hides a file', (assert) => {
    const { port } = make();
    const a = port.put({ folder: 'memos/2026/10', name: 'a.txt', mime: 'text/plain', base64: b64('a') });
    const b = port.put({ folder: 'memos/2026/10', name: 'b.txt', mime: 'text/plain', base64: b64('bb') });
    assert.deepEqual(port.list('memos/2026/10').map((f) => f.name).sort(), ['a.txt', 'b.txt']);
    assert.equal('base64' in port.list('memos/2026/10')[0], false);
    assert.equal(port.trash(a.id), true);
    assert.deepEqual(port.list('memos/2026/10').map((f) => f.id), [b.id]);
    assert.equal(port.get(a.id), null);
    assert.equal(port.trash(a.id), false, 'trashing twice, or an unknown id, is false');
    assert.equal(port.trash('nope'), false);
  });
  add('filestore: an unknown id reads as null', (assert) => {
    assert.equal(make().port.get('nope'), null);
  });
  add('filestore: a folder is lower-case path segments (kind/yyyy/mm); dots, empty parts and odd names are refused', (assert) => {
    const { port } = make();
    const ok = { name: 'a.txt', mime: 'text/plain', base64: b64('x') };
    for (const folder of ['..', 'a/../b', '/abs', 'a//b', 'A/b', 'a b', '', 'a/', null, 5]) assert.throws(() => port.put(Object.assign({ folder: folder }, ok)), /folder/i, String(folder));
    for (const name of ['', 'a/b.txt', 'a\\b.txt', 'a\u0000b', '..', null, 5]) assert.throws(() => port.put({ folder: 'exports', name: name, mime: 'text/plain', base64: b64('x') }), /name/i, String(name));
    assert.throws(() => port.put({ folder: 'exports', name: 'a.txt', mime: '', base64: b64('x') }), /mime/i);
    assert.throws(() => port.put({ folder: 'exports', name: 'a.txt', mime: 'text/plain', base64: '***' }), /base64/i);
    assert.throws(() => port.list('..'), /folder/i);
  });
  add('filestore: the port has no way to share or to delete for good', (assert) => {
    assert.deepEqual(Object.keys(make().port).sort(), ['get', 'list', 'put', 'trash']);
  });
  return cases;
};

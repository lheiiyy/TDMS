'use strict';
// Port contract: Pdf. HTML in, a PDF as base64 out.

module.exports = function pdfContract(make, deps) {
  const cases = [];
  const add = (title, run, needs) => cases.push({ title: title, run: run, needs: needs || [] });
  add('pdf: the output is a PDF (starts with %PDF-) and size matches the bytes', (assert) => {
    const { port } = make();
    const r = port.fromHtml('<html><body><p>Report</p></body></html>');
    const bytes = Buffer.from(r.base64, 'base64');
    assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
    assert.equal(r.size, bytes.length);
  });
  add('pdf: the html must be non-empty text', (assert) => {
    const { port } = make();
    for (const bad of ['', '   ', 5, null, undefined]) assert.throws(() => port.fromHtml(bad), /html/i);
  });
  add('pdf: the port offers fromHtml only', (assert) => {
    assert.deepEqual(Object.keys(make().port), ['fromHtml']);
  });
  return cases;
};

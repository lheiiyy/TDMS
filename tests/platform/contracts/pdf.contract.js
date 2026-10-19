'use strict';
// Port contract: Pdf. HTML in, a PDF as base64 out.
const test = require('node:test');
const assert = require('node:assert/strict');

module.exports = function pdfContract(label, make) {
  test(`${label} pdf: the output is a PDF (starts with %PDF-) and size matches the bytes`, () => {
    const { port } = make();
    const r = port.fromHtml('<html><body><p>Report</p></body></html>');
    const bytes = Buffer.from(r.base64, 'base64');
    assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
    assert.equal(r.size, bytes.length);
  });
  test(`${label} pdf: the html must be non-empty text`, () => {
    const { port } = make();
    for (const bad of ['', '   ', 5, null, undefined]) assert.throws(() => port.fromHtml(bad), /html/i);
  });
  test(`${label} pdf: the port offers fromHtml only`, () => {
    assert.deepEqual(Object.keys(make().port), ['fromHtml']);
  });
};

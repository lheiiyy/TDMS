'use strict';
// In-memory fake of the Pdf port: not a real render, but bytes that start like a PDF and depend on the html.
function create() {
  return {
    port: {
      fromHtml(html) {
        if (typeof html !== 'string' || html.trim() === '') throw new Error('The html must be non-empty text.');
        const bytes = Buffer.from('%PDF-1.4\n% fake render of ' + html.length + ' characters\n%%EOF\n', 'latin1');
        return { base64: bytes.toString('base64'), size: bytes.length };
      },
    },
  };
}

module.exports = { create };

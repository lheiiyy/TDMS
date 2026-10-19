'use strict';
// In-memory fake of the FileStore port (private folders, ids and sizes only, trash instead of delete, no sharing, no URLs).
const FOLDER = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

function create() {
  const files = new Map();
  let n = 0;
  function folder(f) {
    if (typeof f !== 'string' || !FOLDER.test(f)) throw new Error('Invalid folder.');
    return f;
  }
  function meta(f) {
    return { id: f.id, name: f.name, mime: f.mime, size: f.size };
  }
  return {
    port: {
      put(x) {
        const o = x || {};
        folder(o.folder);
        if (typeof o.name !== 'string' || o.name === '' || o.name === '.' || o.name === '..' || /[\/\\\u0000-\u001f]/.test(o.name)) throw new Error('Invalid file name.');
        if (typeof o.mime !== 'string' || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(o.mime)) throw new Error('Invalid mime type.');
        if (typeof o.base64 !== 'string' || !BASE64.test(o.base64) || o.base64.length % 4 !== 0) throw new Error('Invalid base64 content.');
        n += 1;
        const rec = { id: 'file-' + n, folder: o.folder, name: o.name, mime: o.mime, base64: o.base64, size: Buffer.from(o.base64, 'base64').length, trashed: false };
        files.set(rec.id, rec);
        return { id: rec.id, size: rec.size };
      },
      get(id) {
        const f = files.get(id);
        return f && !f.trashed ? Object.assign(meta(f), { base64: f.base64 }) : null;
      },
      trash(id) {
        const f = files.get(id);
        if (!f || f.trashed) return false;
        f.trashed = true;
        return true;
      },
      list(fo) {
        folder(fo);
        return [...files.values()].filter((f) => f.folder === fo && !f.trashed).map(meta);
      },
    },
  };
}

module.exports = { create };

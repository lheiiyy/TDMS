import { createRequire } from 'node:module';
import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * The JSON body limit of the upload route only (FS-25 plan L4). A file of the largest allowed size is about a
 * third larger as base64, so the route needs more than Nest's default 100 kb; every other route keeps the
 * default. 16 MB carries `UPLOAD_CEILING_MB` (11 MB of file) with its JSON overhead.
 */
export const UPLOAD_ROUTE = '/api/v1/files';
const UPLOAD_PATH = /^\/api\/v1\/files\/?$/;
export const UPLOAD_BODY_LIMIT = '16mb';

/**
 * FS-32 (plan L(a) A): the import upload route takes a 2 MB JSON body (about 400 bytes a row at the 5,000-row cap of
 * `importRules.MAX_ROWS`; the largest master list is far smaller). Only `POST /api/v1/imports/:id/upload`: every
 * other import route and every other route keeps the 100 kb default.
 */
export const IMPORT_UPLOAD_ROUTE = '/api/v1/imports';
const IMPORT_UPLOAD_PATH = /^\/api\/v1\/imports\/IMP-[0-9]{6}\/upload\/?$/;
export const IMPORT_UPLOAD_BODY_LIMIT = '2mb';

type Next = (err?: unknown) => void;
type Handler = (req: unknown, res: unknown, next: Next) => void;
type JsonParser = (options: { limit: string }) => Handler;

/**
 * Installs the body parsers. Create the app with `bodyParser: false`, then call this once, before `listen`:
 * the large parser is mounted on the upload route first (a body it has parsed is skipped by the later ones),
 * then the default JSON and form parsers for everything else. The parser is the one Nest's own Express adapter
 * uses, loaded through `@nestjs/platform-express` (no new package).
 */
export function configureBodyParsers(app: NestExpressApplication): void {
  const fromAdapter = createRequire(
    createRequire(import.meta.url).resolve('@nestjs/platform-express'),
  );
  const express = fromAdapter('express') as { json: JsonParser };
  const large = express.json({ limit: UPLOAD_BODY_LIMIT });
  // Only POST on the exact upload path: `/api/v1/files/:id` and every other route keep the default parser.
  app.use(UPLOAD_ROUTE, (req: unknown, res: unknown, next: Next) => {
    const r = req as { method?: string; baseUrl?: string; path?: string };
    if (r.method === 'POST' && UPLOAD_PATH.test(`${r.baseUrl ?? ''}${r.path ?? ''}`))
      return large(req, res, next);
    return next();
  });
  const importLarge = express.json({ limit: IMPORT_UPLOAD_BODY_LIMIT });
  app.use(IMPORT_UPLOAD_ROUTE, (req: unknown, res: unknown, next: Next) => {
    const r = req as { method?: string; baseUrl?: string; path?: string };
    if (r.method === 'POST' && IMPORT_UPLOAD_PATH.test(`${r.baseUrl ?? ''}${r.path ?? ''}`))
      return importLarge(req, res, next);
    return next();
  });
  app.useBodyParser('json');
  app.useBodyParser('urlencoded', { extended: true });
}

import { createRequire } from 'node:module';
import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * The JSON body limit of the upload route only (FS-25 plan L4). A file of the largest allowed size is about a
 * third larger as base64, so the route needs more than Nest's default 100 kb; every other route keeps the
 * default. 16 MB carries `UPLOAD_CEILING_MB` (11 MB of file) with its JSON overhead.
 */
export const UPLOAD_ROUTE = '/api/v1/files';
export const UPLOAD_BODY_LIMIT = '16mb';

type JsonParser = (options: {
  limit: string;
}) => (req: unknown, res: unknown, next: unknown) => void;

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
  app.use(UPLOAD_ROUTE, express.json({ limit: UPLOAD_BODY_LIMIT }));
  app.useBodyParser('json');
  app.useBodyParser('urlencoded', { extended: true });
}

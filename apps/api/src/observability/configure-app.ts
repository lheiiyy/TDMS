import type { INestApplication } from '@nestjs/common';
import { JsonLogger } from './json-logger.js';
import { requestIdMiddleware } from './request-id.middleware.js';

/** Installs the request id middleware and the JSON logger; used by main.ts and the tests. */
export function configureApp(app: INestApplication): void {
  app.useLogger(new JsonLogger());
  app.use(requestIdMiddleware);
}

import type { INestApplication } from '@nestjs/common';

/**
 * CORS for the one configured web origin only (FS-04, plan decision 6). Another origin gets no
 * Access-Control-Allow-Origin header. No credentials: no cookie is set before FS-14.
 */
export function enableWebCors(app: INestApplication, webOrigin: string): void {
  app.enableCors({ origin: [webOrigin], credentials: false });
}

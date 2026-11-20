import type { INestApplication } from '@nestjs/common';

/**
 * CORS for the one configured web origin only (FS-04, plan decision 6). Another origin gets no
 * Access-Control-Allow-Origin header. FS-14: the session cookie may travel for that origin only, and
 * the browser may send the JSON content type and the CSRF header X-TDMS-CSRF.
 */
export function enableWebCors(app: INestApplication, webOrigin: string): void {
  app.enableCors({
    origin: [webOrigin],
    credentials: true,
    allowedHeaders: ['Content-Type', 'X-TDMS-CSRF', 'X-Request-Id'],
  });
}

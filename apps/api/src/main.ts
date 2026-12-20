import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { startJobsIfEnabled } from './jobs/jobs.startup.js';
import { configureApp } from './observability/configure-app.js';
import { loadConfigOrExit } from './startup/load-config.js';
import { configureBodyParsers } from './startup/upload-body-limit.js';
import { enableWebCors } from './startup/cors.js';

async function bootstrap(): Promise<void> {
  // FS-04: refuse to start on a missing or mismatched setting, before Nest or the database starts.
  const config = loadConfigOrExit();
  // FS-25: bodyParser is off so the upload route alone can take a larger JSON body (configureBodyParsers).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });
  configureBodyParsers(app);
  // FS-04: stop cleanly on SIGTERM (a Render redeploy) instead of being killed after the grace period.
  app.enableShutdownHooks();
  configureApp(app);
  enableWebCors(app, config.webOrigin);
  await app.listen(config.port);
  // FS-13: the job worker and scheduler run only when JOBS_WORKER_ENABLED=on (default off).
  startJobsIfEnabled(app, config);
}

void bootstrap();

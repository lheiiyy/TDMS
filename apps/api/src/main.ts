import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { startJobsIfEnabled } from './jobs/jobs.startup.js';
import { configureApp } from './observability/configure-app.js';
import { loadConfigOrExit } from './startup/load-config.js';
import { enableWebCors } from './startup/cors.js';

async function bootstrap(): Promise<void> {
  // FS-04: refuse to start on a missing or mismatched setting, before Nest or the database starts.
  const config = loadConfigOrExit();
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  // FS-04: stop cleanly on SIGTERM (a Render redeploy) instead of being killed after the grace period.
  app.enableShutdownHooks();
  configureApp(app);
  enableWebCors(app, config.webOrigin);
  await app.listen(config.port);
  // FS-13: the job worker and scheduler run only when JOBS_WORKER_ENABLED=on (default off).
  startJobsIfEnabled(app, config);
}

void bootstrap();

import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { Clock, SystemClock } from '../settings/clock.port.js';
import { SettingsModule } from '../settings/settings.module.js';
import { FakeFileStore } from './fake.file-store.js';
import { FileOwnerRegistry } from './file-owner.registry.js';
import { FileStore, OffFileStore } from './file-store.port.js';
import { filesConfigFromEnv, type FilesConfig } from './files.config.js';
import { FilesController } from './files.controller.js';
import { FilesRepository } from './files.repository.js';
import { FilesService } from './files.service.js';
import { LocalFileStore } from './local.file-store.js';
import { ObjectFileStore } from './object.file-store.js';
import { OrphanReportService } from './orphan-report.service.js';
import { R2ObjectClient } from './r2.object-client.js';

/** The store for FILE_STORE_PROVIDER: off (default), fake, local or r2. The clock dates the r2 signatures. */
export function fileStoreFor(config: FilesConfig, clock: Clock = new SystemClock()): FileStore {
  if (config.provider === 'fake') return new FakeFileStore();
  if (config.provider === 'local') return new LocalFileStore(config.root);
  if (config.provider === 'r2') return new ObjectFileStore(new R2ObjectClient(config.r2, clock));
  return new OffFileStore();
}

/**
 * The file service (FS-25). The owner registry is exported: each owning slice registers its record type, its
 * attach rule and its view rule. The store is chosen once at start from the checked environment.
 */
@Module({
  imports: [DatabaseModule, SettingsModule],
  controllers: [FilesController],
  providers: [
    {
      provide: FileStore,
      useFactory: (clock: Clock) => fileStoreFor(filesConfigFromEnv(), clock),
      inject: [Clock],
    },
    FileOwnerRegistry,
    FilesRepository,
    FilesService,
    OrphanReportService,
  ],
  exports: [FileOwnerRegistry, FileStore, FilesRepository],
})
export class FilesModule {}

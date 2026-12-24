import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { FakeFileStore } from './fake.file-store.js';
import { FileOwnerRegistry } from './file-owner.registry.js';
import { FileStore, OffFileStore } from './file-store.port.js';
import { filesConfigFromEnv, type FilesConfig } from './files.config.js';
import { FilesController } from './files.controller.js';
import { FilesRepository } from './files.repository.js';
import { FilesService } from './files.service.js';
import { LocalFileStore } from './local.file-store.js';
import { OrphanReportService } from './orphan-report.service.js';

/** The store for FILE_STORE_PROVIDER: off (default), fake or local. The object store is a later slice. */
export function fileStoreFor(config: FilesConfig): FileStore {
  if (config.provider === 'fake') return new FakeFileStore();
  if (config.provider === 'local') return new LocalFileStore(config.root!);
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
    { provide: FileStore, useFactory: () => fileStoreFor(filesConfigFromEnv()) },
    FileOwnerRegistry,
    FilesRepository,
    FilesService,
    OrphanReportService,
  ],
  exports: [FileOwnerRegistry, FileStore, FilesRepository],
})
export class FilesModule {}

import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { BUNDLE_DEFINITIONS, BundleRegistry } from './bundle-registry.js';
import { BundleService } from './bundle.service.js';
import { BundlesRepository } from './bundles.repository.js';
import { Clock, SystemClock } from './clock.port.js';
import { SETTING_DEFINITIONS, SettingRegistry, TOTAL_100_GROUPS } from './setting-registry.js';
import { SettingsReadController } from './settings-read.controller.js';
import { SettingsWriteController } from './settings-write.controller.js';
import { SettingsReadService } from './settings-read.service.js';
import { SettingsRepository } from './settings.repository.js';
import { SettingsService } from './settings.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [SettingsReadController, SettingsWriteController],
  providers: [
    SettingsRepository,
    SettingsReadService,
    SettingsService,
    BundlesRepository,
    BundleService,
    { provide: BundleRegistry, useFactory: () => new BundleRegistry(BUNDLE_DEFINITIONS) },
    { provide: Clock, useClass: SystemClock },
    {
      provide: SettingRegistry,
      useFactory: () => new SettingRegistry(SETTING_DEFINITIONS, TOTAL_100_GROUPS),
    },
  ],
  exports: [SettingsService, BundleService, Clock],
})
export class SettingsModule {}

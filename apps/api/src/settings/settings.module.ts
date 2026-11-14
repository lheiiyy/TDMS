import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { Clock, SystemClock } from './clock.port.js';
import { SETTING_DEFINITIONS, SettingRegistry, TOTAL_100_GROUPS } from './setting-registry.js';
import { SettingsRepository } from './settings.repository.js';
import { SettingsService } from './settings.service.js';

@Module({
  imports: [DatabaseModule],
  providers: [
    SettingsRepository,
    SettingsService,
    { provide: Clock, useClass: SystemClock },
    {
      provide: SettingRegistry,
      useFactory: () => new SettingRegistry(SETTING_DEFINITIONS, TOTAL_100_GROUPS),
    },
  ],
  exports: [SettingsService, Clock],
})
export class SettingsModule {}

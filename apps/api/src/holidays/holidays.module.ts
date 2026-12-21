import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { HolidaysReadController } from './holidays-read.controller.js';
import { HolidayService } from './holidays.service.js';
import { HolidaysRepository } from './holidays.repository.js';

@Module({
  imports: [DatabaseModule, SettingsModule],
  controllers: [HolidaysReadController],
  providers: [HolidaysRepository, HolidayService],
  // The repository is exported for the working-day service (FS-11 PR 3), which only reads it.
  exports: [HolidayService, HolidaysRepository],
})
export class HolidaysModule {}

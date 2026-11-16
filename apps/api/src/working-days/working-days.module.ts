import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { HolidaysModule } from '../holidays/holidays.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { WorkingDayService } from './working-day.service.js';

@Module({
  imports: [DatabaseModule, SettingsModule, HolidaysModule],
  providers: [WorkingDayService],
  exports: [WorkingDayService],
})
export class WorkingDaysModule {}

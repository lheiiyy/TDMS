import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { HolidayService } from './holidays.service.js';
import { HolidaysRepository } from './holidays.repository.js';

@Module({
  imports: [DatabaseModule],
  providers: [HolidaysRepository, HolidayService],
  exports: [HolidayService],
})
export class HolidaysModule {}

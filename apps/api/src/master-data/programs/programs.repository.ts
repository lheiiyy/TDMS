import { Injectable } from '@nestjs/common';
import { MasterRecordRepository, type MasterRecordRow } from '../master-record.repository.js';

/** The program as the API returns it (DATA-MODEL ENT-019; plan S1). */
export interface ProgramRow extends MasterRecordRow {
  training_type: string;
  duration_days: number;
  has_post_test: boolean;
}

/** The only place with SQL on `training_programs` (layers), through the shared master data repository. */
@Injectable()
export class ProgramsRepository extends MasterRecordRepository<ProgramRow> {
  constructor() {
    super({
      table: 'training_programs',
      fields: ['name', 'training_type', 'duration_days', 'has_post_test'],
    });
  }
}

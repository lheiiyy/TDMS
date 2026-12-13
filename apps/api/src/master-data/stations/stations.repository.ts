import { Injectable } from '@nestjs/common';
import { MasterRecordRepository, type MasterRecordRow } from '../master-record.repository.js';

/** The station as the API returns it (DATA-MODEL ENT-014; plan S1). */
export interface StationRow extends MasterRecordRow {
  certification_required: boolean;
  validity_months: number | null;
}

/** The only place with SQL on `stations` (layers), through the shared master data repository. */
@Injectable()
export class StationsRepository extends MasterRecordRepository<StationRow> {
  constructor() {
    super({ table: 'stations', fields: ['name', 'certification_required', 'validity_months'] });
  }
}

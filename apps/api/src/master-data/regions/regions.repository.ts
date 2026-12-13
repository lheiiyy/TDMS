import { Injectable } from '@nestjs/common';
import { MasterRecordRepository, type MasterRecordRow } from '../master-record.repository.js';

/** The region as the API returns it (DATA-MODEL ENT-011; plan S1: a name only). */
export type RegionRow = MasterRecordRow;

/** The only place with SQL on `regions` (layers), through the shared master data repository. */
@Injectable()
export class RegionsRepository extends MasterRecordRepository<RegionRow> {
  constructor() {
    super({ table: 'regions', fields: ['name'] });
  }
}

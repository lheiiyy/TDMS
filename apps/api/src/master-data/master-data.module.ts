import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { LookupsModule } from '../lookups/lookups.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { BrandReferenceCheck, NotReferencedCheck } from './brands/brand-reference-check.port.js';
import { BrandsController } from './brands/brands.controller.js';
import { BrandsRepository } from './brands/brands.repository.js';
import { BrandsService } from './brands/brands.service.js';
import {
  PositionNotReferencedCheck,
  PositionReferenceCheck,
} from './positions/position-reference-check.port.js';
import { PositionsController } from './positions/positions.controller.js';
import { PositionsRepository } from './positions/positions.repository.js';
import { PositionsService } from './positions/positions.service.js';
import {
  ProgramNotReferencedCheck,
  ProgramReferenceCheck,
} from './programs/program-reference-check.port.js';
import { ProgramsController } from './programs/programs.controller.js';
import { ProgramsRepository } from './programs/programs.repository.js';
import { ProgramsService } from './programs/programs.service.js';
import {
  RegionNotReferencedCheck,
  RegionReferenceCheck,
} from './regions/region-reference-check.port.js';
import { RegionsController } from './regions/regions.controller.js';
import { RegionsRepository } from './regions/regions.repository.js';
import { RegionsService } from './regions/regions.service.js';
import {
  StationNotReferencedCheck,
  StationReferenceCheck,
} from './stations/station-reference-check.port.js';
import { StationsController } from './stations/stations.controller.js';
import { StationsRepository } from './stations/stations.repository.js';
import { StationsService } from './stations/stations.service.js';

/**
 * Master data (FS-28 brands; FS-29 adds regions, locations, positions, stations and programs in the same
 * shape, see docs/patterns/master-data-api.md). The authorization guard is global (AppModule).
 */
@Module({
  imports: [DatabaseModule, SettingsModule, LookupsModule],
  controllers: [
    BrandsController,
    RegionsController,
    PositionsController,
    StationsController,
    ProgramsController,
  ],
  providers: [
    BrandsRepository,
    BrandsService,
    // Temporary until the first module that references a brand (plan L4); FS-24 delete uses it.
    { provide: BrandReferenceCheck, useClass: NotReferencedCheck },
    // FS-29: the same shape per entity, on the shared master record repository and service.
    RegionsRepository,
    RegionsService,
    { provide: RegionReferenceCheck, useClass: RegionNotReferencedCheck },
    PositionsRepository,
    PositionsService,
    { provide: PositionReferenceCheck, useClass: PositionNotReferencedCheck },
    StationsRepository,
    StationsService,
    { provide: StationReferenceCheck, useClass: StationNotReferencedCheck },
    // Programs check training_type against the active lookups (FS-11 LookupService; plan S1).
    ProgramsRepository,
    ProgramsService,
    { provide: ProgramReferenceCheck, useClass: ProgramNotReferencedCheck },
  ],
  exports: [
    BrandsService,
    BrandReferenceCheck,
    RegionsService,
    RegionReferenceCheck,
    PositionsService,
    PositionReferenceCheck,
    StationsService,
    StationReferenceCheck,
    ProgramsService,
    ProgramReferenceCheck,
  ],
})
export class MasterDataModule {}

import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { LookupsModule } from '../lookups/lookups.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { BrandReferenceCheck } from './brands/brand-reference-check.port.js';
import { BrandsController } from './brands/brands.controller.js';
import { BrandsRepository } from './brands/brands.repository.js';
import { BrandsService } from './brands/brands.service.js';
import {
  BrandReferencedByLocations,
  RegionReferencedByLocations,
} from './locations/location-reference-checks.js';
import {
  LocationNotReferencedCheck,
  LocationReferenceCheck,
} from './locations/location-reference-check.port.js';
import { LocationsController } from './locations/locations.controller.js';
import { LocationsRepository } from './locations/locations.repository.js';
import { LocationsService } from './locations/locations.service.js';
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
import { RegionReferenceCheck } from './regions/region-reference-check.port.js';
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
    LocationsController,
  ],
  providers: [
    BrandsRepository,
    BrandsService,
    // Locations are the first table that stores a brand id, so they supply the check (plan L4); FS-24 delete uses it.
    { provide: BrandReferenceCheck, useClass: BrandReferencedByLocations },
    // FS-29: the same shape per entity, on the shared master record repository and service.
    RegionsRepository,
    RegionsService,
    { provide: RegionReferenceCheck, useClass: RegionReferencedByLocations },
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
    // FS-29 PR 2: locations (ENT-012) and the WF-011 skeleton; they read brands, regions and lookups.
    LocationsRepository,
    LocationsService,
    { provide: LocationReferenceCheck, useClass: LocationNotReferencedCheck },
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
    LocationsService,
    LocationReferenceCheck,
  ],
})
export class MasterDataModule {}

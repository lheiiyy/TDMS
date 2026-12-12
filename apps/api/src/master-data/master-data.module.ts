import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { BrandReferenceCheck, NotReferencedCheck } from './brands/brand-reference-check.port.js';
import { BrandsController } from './brands/brands.controller.js';
import { BrandsRepository } from './brands/brands.repository.js';
import { BrandsService } from './brands/brands.service.js';

/**
 * Master data (FS-28 brands; FS-29 adds regions, locations, positions, stations and programs in the same
 * shape, see docs/patterns/master-data-api.md). The authorization guard is global (AppModule).
 */
@Module({
  imports: [DatabaseModule, SettingsModule],
  controllers: [BrandsController],
  providers: [
    BrandsRepository,
    BrandsService,
    // Temporary until the first module that references a brand (plan L4); FS-24 delete uses it.
    { provide: BrandReferenceCheck, useClass: NotReferencedCheck },
  ],
  exports: [BrandsService, BrandReferenceCheck],
})
export class MasterDataModule {}

import { Module, type OnModuleInit } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module.js';
import { BackupModule } from '../backup/backup.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { EmployeesModule } from '../employees/employees.module.js';
import { FilesModule } from '../files/files.module.js';
import { MasterDataModule } from '../master-data/master-data.module.js';
import { PersonsModule } from '../persons/persons.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { ImporterRegistry } from './importer.port.js';
import { BrandImporter } from './importers/brand.importer.js';
import { HrEmployeeImporter } from './importers/hr-employee.importer.js';
import { PositionImporter } from './importers/position.importer.js';
import { RegionImporter } from './importers/region.importer.js';
import { StationImporter } from './importers/station.importer.js';
import { StoreImporter } from './importers/store.importer.js';
import { TddTeamImporter } from './importers/tdd-team.importer.js';
import { ImportsController } from './imports.controller.js';
import { MasterImportRepository } from './master-import.repository.js';
import { ImportsRepository } from './imports.repository.js';
import { ImportsService } from './imports.service.js';

/**
 * The import framework (FS-31) and the five master data importers (FS-32), registered at start; FS-37 adds the
 * TDD team importer the same way. A kind with no importer is still refused by `POST /api/v1/imports`.
 */
@Module({
  imports: [
    DatabaseModule,
    SettingsModule,
    BackupModule,
    FilesModule,
    MasterDataModule,
    PersonsModule,
    EmployeesModule,
    AdminModule,
  ],
  controllers: [ImportsController],
  providers: [
    ImportsRepository,
    ImportsService,
    ImporterRegistry,
    MasterImportRepository,
    BrandImporter,
    RegionImporter,
    StoreImporter,
    PositionImporter,
    StationImporter,
    TddTeamImporter,
    HrEmployeeImporter,
  ],
  exports: [ImporterRegistry, ImportsService],
})
export class ImportsModule implements OnModuleInit {
  constructor(
    private readonly registry: ImporterRegistry,
    private readonly brand: BrandImporter,
    private readonly region: RegionImporter,
    private readonly store: StoreImporter,
    private readonly position: PositionImporter,
    private readonly station: StationImporter,
    private readonly tddTeam: TddTeamImporter,
    private readonly hrEmployee: HrEmployeeImporter,
  ) {}

  onModuleInit(): void {
    for (const importer of [
      this.brand,
      this.region,
      this.store,
      this.position,
      this.station,
      this.tddTeam,
      this.hrEmployee,
    ])
      this.registry.register(importer);
  }
}

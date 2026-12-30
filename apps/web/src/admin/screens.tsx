import type { ReactElement } from 'react';
import { entityFor } from '../masterdata/entities';
import { MasterDataScreen } from '../masterdata/MasterDataScreen';
import { AuditScreen } from './AuditScreen';
import { BackupsScreen } from './BackupsScreen';
import { HolidaysScreen } from './HolidaysScreen';
import { LookupsScreen } from './LookupsScreen';
import { MatrixScreen } from './MatrixScreen';
import { SettingsScreen } from './SettingsScreen';
import { UsersScreen } from './UsersScreen';

/** The Admin screens by nav item id (FS-27b). Items not listed here are still placeholders. */
export function adminScreen(id: string): ReactElement | undefined {
  switch (id) {
    case 'users':
      return <UsersScreen />;
    case 'audit':
      return <AuditScreen />;
    case 'settings':
      return <SettingsScreen />;
    case 'lookups':
      return <LookupsScreen />;
    case 'holidays':
      return <HolidaysScreen />;
    case 'backups':
      return <BackupsScreen />;
    case 'permission-matrix':
      return <MatrixScreen />;
    default: {
      // FS-30: master data screens, one config per entity (nav item id = entity id).
      const entity = entityFor(id);
      return entity ? <MasterDataScreen key={entity.id} config={entity} /> : undefined;
    }
  }
}

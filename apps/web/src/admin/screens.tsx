import type { ReactElement } from 'react';
import { AuditScreen } from './AuditScreen';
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
    case 'permission-matrix':
      return <MatrixScreen />;
    default:
      return undefined;
  }
}

import { adminApi, type MatrixCell } from './client';
import { roleText } from './format';
import { DataTable, ScreenFrame } from './ScreenFrame';
import { useLoad, type LoadState } from './useLoad';

/** The matrix as one row per PERM id and one column per role: "Allow (scope)" or "Deny". Pure. */
export function matrixTable(cells: readonly MatrixCell[]): { roles: string[]; rows: string[][] } {
  const roles = [...new Set(cells.map((cell) => cell.role_code))];
  const perms = [...new Set(cells.map((cell) => cell.permission_code))].sort();
  const rows = perms.map((perm) => [
    perm,
    ...roles.map((role) => {
      const cell = cells.find((c) => c.permission_code === perm && c.role_code === role);
      if (cell === undefined) return 'Not set';
      return cell.decision === 'allow' ? `Allow (${cell.scope_kind})` : 'Deny';
    }),
  ]);
  return { roles, rows };
}

export function MatrixView({
  state,
  onRetry,
}: {
  state: LoadState<{ cells: MatrixCell[] }>;
  onRetry?: () => void;
}) {
  return (
    <ScreenFrame
      title="Permission matrix"
      note="Read only. The cells in force now. Editing arrives with a later slice."
      state={state}
      isEmpty={(data) => data.cells.length === 0}
      emptyText="The permission matrix has no cells."
      onRetry={onRetry}
    >
      {(data) => {
        const { roles, rows } = matrixTable(data.cells);
        return (
          <DataTable
            caption="Permission matrix"
            columns={['Permission', ...roles.map(roleText)]}
            rows={rows}
          />
        );
      }}
    </ScreenFrame>
  );
}

export function MatrixScreen() {
  const { state, reload } = useLoad(() => adminApi.matrix(), 'matrix');
  return <MatrixView state={state} onRetry={reload} />;
}

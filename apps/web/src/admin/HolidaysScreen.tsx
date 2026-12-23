import { adminApi, type HolidayRow } from './client';
import { yesNo } from './format';
import { DataTable, ScreenFrame } from './ScreenFrame';
import { useLoad, type LoadState } from './useLoad';

export function HolidaysView({
  state,
  onRetry,
}: {
  state: LoadState<HolidayRow[]>;
  onRetry?: () => void;
}) {
  return (
    <ScreenFrame
      title="Holidays"
      note="View only."
      state={state}
      isEmpty={(rows) => rows.length === 0}
      emptyText="There are no holidays to show."
      onRetry={onRetry}
    >
      {(rows) => (
        <DataTable
          caption="Holidays"
          columns={['Date', 'Name', 'Scope', 'Active']}
          rows={rows.map((row) => [row.date, row.name, row.scope ?? 'All', yesNo(row.is_active)])}
        />
      )}
    </ScreenFrame>
  );
}

export function HolidaysScreen() {
  const { state, reload } = useLoad(() => adminApi.holidays(), 'holidays');
  return <HolidaysView state={state} onRetry={reload} />;
}

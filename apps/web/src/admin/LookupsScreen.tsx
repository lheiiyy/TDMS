import { useState } from 'react';
import { adminApi, type LookupCategory, type LookupRow } from './client';
import { yesNo } from './format';
import { DetailPanel, PanelContent } from './DetailPanel';
import { DataTable, ScreenFrame } from './ScreenFrame';
import { useLoad, type LoadState } from './useLoad';

export function LookupItems({ category, rows }: { category: string; rows: readonly LookupRow[] }) {
  return (
    <section aria-labelledby="lookup-items-title" className="flex flex-col gap-2">
      <h2 id="lookup-items-title" className="text-lg font-extrabold">
        {category}
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-secondary">This category has no items.</p>
      ) : (
        <DataTable
          caption={`Items of ${category}`}
          columns={['Order', 'Value', 'Label', 'Active', 'System']}
          rows={rows.map((row) => [
            String(row.sort_order),
            row.value,
            row.label,
            yesNo(row.is_active),
            yesNo(row.is_system),
          ])}
        />
      )}
    </section>
  );
}

export function LookupsView({
  state,
  onOpen,
  onRetry,
}: {
  state: LoadState<LookupCategory[]>;
  onOpen: (category: string) => void;
  onRetry?: () => void;
}) {
  return (
    <ScreenFrame
      title="Lookups"
      note="View only."
      state={state}
      isEmpty={(rows) => rows.length === 0}
      emptyText="There are no lookup categories."
      onRetry={onRetry}
    >
      {(rows) => (
        <DataTable
          caption="Lookup categories"
          columns={['Category', 'Items', '']}
          rows={rows.map((row) => [
            row.category,
            String(row.items),
            <button
              key="open"
              type="button"
              onClick={() => {
                onOpen(row.category);
              }}
              aria-label={`Show items of ${row.category}`}
              className="min-h-touch rounded-lg border border-input-line px-3 text-sm font-semibold"
            >
              Items
            </button>,
          ])}
        />
      )}
    </ScreenFrame>
  );
}

function ItemsLoader({ category }: { category: string }) {
  const { state, reload } = useLoad(() => adminApi.lookupGroup(category), category);
  return (
    <DetailPanel label={`Items of ${category}`} status={state.status}>
      <PanelContent
        state={state}
        failedText="The items could not be loaded. Try again."
        onRetry={reload}
      >
        {(rows) => <LookupItems category={category} rows={rows} />}
      </PanelContent>
    </DetailPanel>
  );
}

export function LookupsScreen() {
  const { state, reload } = useLoad(() => adminApi.lookupCategories(), 'lookups');
  // `opening` counts the presses, so pressing the button again loads again and shows the panel.
  const [open, setOpen] = useState<{ category: string; opening: number } | undefined>(undefined);
  return (
    <div className="flex flex-col gap-4">
      <LookupsView
        state={state}
        onOpen={(category) => {
          setOpen((last) => ({ category, opening: (last?.opening ?? 0) + 1 }));
        }}
        onRetry={reload}
      />
      {open !== undefined && <ItemsLoader key={open.opening} category={open.category} />}
    </div>
  );
}

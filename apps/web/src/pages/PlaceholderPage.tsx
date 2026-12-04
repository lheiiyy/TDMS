import type { NavItem } from '../shell/nav';

export function PlaceholderPage({ item }: { item: NavItem }) {
  return (
    <section aria-labelledby="page-title" className="flex flex-col gap-3">
      <h1 id="page-title" className="text-2xl font-extrabold sm:text-3xl">
        {item.label}
      </h1>
      <p className="text-base text-ink">This module is not built yet.</p>
      <p className="text-sm text-ink-muted">Module {item.mod}. The navigation uses mock data.</p>
    </section>
  );
}

import type { NavItem } from '../shell/nav';

export function PlaceholderPage({ item }: { item: NavItem }) {
  return (
    <section aria-labelledby="page-title" className="flex flex-col gap-1.5">
      <h1
        id="page-title"
        className="text-2xl leading-[1.15] font-extrabold tracking-[-0.015em] md:text-[26px] lg:text-[30px]"
      >
        {item.label}
      </h1>
      <p className="text-sm text-ink-secondary">This module is not built yet.</p>
      <p className="text-sm text-ink-muted">Module {item.mod}. The navigation uses mock data.</p>
    </section>
  );
}

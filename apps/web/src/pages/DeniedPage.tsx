import type { NavItem } from '../shell/nav';

/** The permission-denied state of a screen the capability list does not allow (FS-27b). */
export function DeniedPage({ item }: { item: NavItem }) {
  return (
    <section aria-labelledby="page-title" className="flex flex-col gap-1.5">
      <h1
        id="page-title"
        className="text-2xl leading-[1.15] font-extrabold tracking-[-0.015em] md:text-[26px] lg:text-[30px]"
      >
        {item.label}
      </h1>
      <p role="alert" className="text-sm font-semibold text-danger">
        You do not have access to this screen.
      </p>
      <p className="text-sm text-ink-secondary">
        Ask a System Admin if you think you should have it.
      </p>
    </section>
  );
}

import { NavLink } from './NavLink';
import { NAV_GROUPS, type NavItem } from './nav';

/**
 * Desktop navigation (1024 px and up): every item, under its group heading. FS-15-EXACT: 236 px
 * wide, under the 60 px header; the account controls moved to the header.
 */
export function Sidebar({ active }: { active: NavItem }) {
  return (
    <nav
      aria-label="Main navigation"
      data-nav="sidebar"
      className="sticky top-header hidden h-[calc(100dvh-3.75rem)] w-sidebar shrink-0 flex-col gap-0.5 overflow-y-auto bg-nav px-2 py-2.5 text-nav-ink lg:flex"
    >
      {NAV_GROUPS.map((group) => (
        <section key={group.id} aria-labelledby={`sidebar-${group.id}`}>
          <h2
            id={`sidebar-${group.id}`}
            className="px-3 pt-3 pb-1.5 text-[10.5px] font-extrabold tracking-[0.09em] text-nav-label uppercase"
          >
            {group.label}
          </h2>
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => (
              <li key={item.id}>
                <NavLink item={item} active={item.id === active.id} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}

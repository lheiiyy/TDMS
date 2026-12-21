import { Icon } from './icons';
import { NavLink } from './NavLink';
import { NAV_GROUPS, type NavGroup, type NavItem } from './nav';

/**
 * Navigation from 760 px: every item, under its group heading. FS-15-EXACT: 236 px wide, under the
 * 60 px header. FS-15-EXACT2: the default from 760 px; the button at the top collapses it to the
 * icon rail (the collapsed state, kept for the page session only).
 */
export function Sidebar({
  active,
  onCollapse,
  groups = NAV_GROUPS,
}: {
  active: NavItem;
  onCollapse: () => void;
  /** The groups to show (FS-27b: filtered by capability); every group by default. */
  groups?: readonly NavGroup[];
}) {
  return (
    <nav
      aria-label="Main navigation"
      data-nav="sidebar"
      className="sticky top-header hidden h-[calc(100dvh-3.75rem)] w-sidebar shrink-0 flex-col gap-0.5 overflow-y-auto bg-nav px-2 py-2.5 text-nav-ink md:flex"
    >
      <button
        type="button"
        data-nav-toggle="sidebar"
        aria-expanded="true"
        aria-controls="sidebar-items"
        onClick={onCollapse}
        className="flex min-h-touch w-full items-center gap-3 rounded-[11px] px-3 text-sm font-semibold text-accent hover:bg-nav-raised"
      >
        <Icon name="close" className="size-[21px]" />
        <span className="text-left">Collapse navigation</span>
      </button>
      <div id="sidebar-items" className="flex flex-col gap-0.5">
        {groups.map((group) => (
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
      </div>
    </nav>
  );
}

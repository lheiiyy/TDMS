import { AccountControls, type Account } from './AccountControls';
import { NavLink } from './NavLink';
import { NAV_GROUPS, type NavItem } from './nav';

/** Desktop navigation (1024 px and up): every item, under its group heading. */
export function Sidebar({ active, account }: { active: NavItem; account?: Account }) {
  return (
    <nav
      aria-label="Main navigation"
      data-nav="sidebar"
      className="sticky top-0 hidden h-dvh w-sidebar shrink-0 flex-col overflow-y-auto bg-nav px-3 py-4 text-nav-ink lg:flex"
    >
      <p className="px-3 pb-4 text-lg font-extrabold text-white">TDMS</p>
      {NAV_GROUPS.map((group) => (
        <section key={group.id} aria-labelledby={`sidebar-${group.id}`} className="pb-3">
          <h2
            id={`sidebar-${group.id}`}
            className="px-3 pb-1.5 text-[10.5px] font-extrabold tracking-[0.09em] text-nav-label uppercase"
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
      {account && (
        <div className="mt-auto border-t border-nav-line px-3 pt-3">
          <AccountControls account={account} onDark />
        </div>
      )}
    </nav>
  );
}

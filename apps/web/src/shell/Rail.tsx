import { Icon } from './icons';
import { NavLink } from './NavLink';
import { NAV_GROUPS, type NavGroup, type NavItem } from './nav';

/**
 * The collapsed state of the navigation from 760 px: an icon rail. FS-15-EXACT2: the rail is shown
 * only after the sidebar's collapse button is pressed; its toggle (aria-expanded="false") expands
 * the full sidebar again. Each icon link carries its label as aria-label and title. FS-15-EXACT:
 * the toggle has the prototype's menu-button look (lime icon), and a separator line sits between
 * the groups.
 */
export function Rail({
  active,
  onExpand,
  groups = NAV_GROUPS,
}: {
  active: NavItem;
  onExpand: () => void;
  groups?: readonly NavGroup[];
}) {
  return (
    <nav
      aria-label="Main navigation"
      data-nav="rail"
      className="sticky top-header hidden h-[calc(100dvh-3.75rem)] w-rail shrink-0 flex-col overflow-y-auto bg-nav p-2 md:flex"
    >
      <button
        type="button"
        data-nav-toggle="rail"
        aria-expanded="false"
        aria-controls="rail-items"
        aria-label="Show full navigation"
        onClick={onExpand}
        className="mb-2 flex min-h-touch min-w-touch items-center justify-center rounded-[10px] text-accent hover:bg-nav-raised"
      >
        <Icon name="menu" className="size-6" />
      </button>
      <ul id="rail-items" className="flex flex-col gap-0.5">
        {groups.map((group, index) => [
          index > 0 ? (
            <li
              key={`${group.id}-separator`}
              role="presentation"
              aria-hidden="true"
              className="mx-1.5 my-2 h-px bg-nav-line"
            />
          ) : null,
          ...group.items.map((item) => (
            <li key={item.id}>
              <NavLink item={item} active={item.id === active.id} layout="icon" />
            </li>
          )),
        ])}
      </ul>
    </nav>
  );
}

import { useState } from 'react';
import { Icon } from './icons';
import { NavLink } from './NavLink';
import { NAV_GROUPS, type NavItem } from './nav';

/**
 * Tablet navigation (760 to 1023 px): an icon rail, collapsed by default. The toggle carries
 * aria-expanded and shows the labels when expanded. FS-15-EXACT: the toggle has the prototype's
 * menu-button look (lime icon), and a separator line sits between the groups.
 */
export function Rail({
  active,
  initialExpanded = false,
}: {
  active: NavItem;
  initialExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(initialExpanded);
  return (
    <nav
      aria-label="Main navigation"
      data-nav="rail"
      data-expanded={expanded}
      className={`sticky top-header hidden h-[calc(100dvh-3.75rem)] shrink-0 flex-col overflow-y-auto bg-nav p-2 md:flex lg:hidden ${
        expanded ? 'w-rail-open' : 'w-rail'
      }`}
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="rail-items"
        aria-label={expanded ? 'Hide navigation labels' : 'Show navigation labels'}
        onClick={() => setExpanded((value) => !value)}
        className="mb-2 flex min-h-touch min-w-touch items-center justify-center rounded-[10px] text-accent hover:bg-nav-raised"
      >
        <Icon name={expanded ? 'close' : 'menu'} className="size-6" />
      </button>
      <ul id="rail-items" className="flex flex-col gap-0.5">
        {NAV_GROUPS.map((group, index) => [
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
              <NavLink
                item={item}
                active={item.id === active.id}
                layout={expanded ? 'row' : 'icon'}
              />
            </li>
          )),
        ])}
      </ul>
    </nav>
  );
}

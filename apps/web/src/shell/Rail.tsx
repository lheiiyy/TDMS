import { useState } from 'react';
import { Icon } from './icons';
import { NavLink } from './NavLink';
import { allItems, type NavItem } from './nav';

/**
 * Tablet navigation (768 to 1023 px): an icon rail, collapsed by default. The toggle carries
 * aria-expanded and shows the labels when expanded.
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
      className={`sticky top-0 hidden h-dvh shrink-0 flex-col overflow-y-auto bg-nav p-2 md:flex lg:hidden ${
        expanded ? 'w-rail-open' : 'w-rail'
      }`}
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="rail-items"
        aria-label={expanded ? 'Hide navigation labels' : 'Show navigation labels'}
        onClick={() => setExpanded((value) => !value)}
        className="mb-2 flex min-h-touch min-w-touch items-center justify-center rounded-[11px] text-nav-ink hover:bg-nav-line"
      >
        <Icon name={expanded ? 'close' : 'menu'} />
      </button>
      <ul id="rail-items" className="flex flex-col gap-0.5">
        {allItems().map((item) => (
          <li key={item.id}>
            <NavLink
              item={item}
              active={item.id === active.id}
              layout={expanded ? 'row' : 'icon'}
            />
          </li>
        ))}
      </ul>
    </nav>
  );
}

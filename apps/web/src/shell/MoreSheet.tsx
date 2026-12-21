import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Icon } from './icons';
import { NavLink } from './NavLink';
import { NAV_GROUPS, type NavGroup, type NavItem } from './nav';

/**
 * The full module list on a phone, as a modal sheet. Escape, the close button, the scrim or a
 * link closes it; the caller then returns focus to the "More" button. The caller also closes it
 * when the viewport grows to 760 px or wider, and then moves focus to the main content.
 * FS-15-EXACT: prototype frame (radius 22, handle, 80vh) and a tile grid.
 */
export function MoreSheet({
  active,
  onClose,
  groups = NAV_GROUPS,
}: {
  active: NavItem;
  onClose: () => void;
  groups?: readonly NavGroup[];
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panelRef.current?.querySelector<HTMLElement>('button, a[href]')?.focus();
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !panelRef.current) return;
    // Keep focus inside the sheet while it is open.
    const focusable = panelRef.current.querySelectorAll<HTMLElement>('button, a[href]');
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      data-nav-dark
      className="fixed inset-0 z-40 flex flex-col justify-end md:hidden"
      onKeyDown={onKeyDown}
    >
      <div aria-hidden="true" className="absolute inset-0 bg-scrim" onClick={onClose} />
      <div
        ref={panelRef}
        id="more-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="more-sheet-title"
        className="relative flex max-h-[80vh] flex-col gap-3.5 overflow-y-auto rounded-t-[22px] bg-nav px-4 pt-4 pb-[max(88px,env(safe-area-inset-bottom))]"
      >
        <span aria-hidden="true" className="mx-auto h-1 w-10 shrink-0 rounded-xs bg-nav-handle" />
        <div className="flex items-center justify-between gap-2">
          <h2 id="more-sheet-title" className="px-1 text-lg font-extrabold text-white">
            All modules
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex min-h-touch min-w-touch items-center justify-center rounded-[11px] text-nav-ink hover:bg-nav-line"
          >
            <Icon name="close" />
          </button>
        </div>
        <nav aria-label="All modules">
          {groups.map((group) => (
            <section
              key={group.id}
              aria-labelledby={`more-${group.id}`}
              className="pb-3.5 last:pb-0"
            >
              <h3
                id={`more-${group.id}`}
                className="px-1 pb-2 text-[11px] font-extrabold tracking-[0.09em] text-nav-label uppercase"
              >
                {group.label}
              </h3>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
                {group.items.map((item) => (
                  <li key={item.id}>
                    <NavLink
                      item={item}
                      active={item.id === active.id}
                      layout="tile"
                      onNavigate={onClose}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>
      </div>
    </div>
  );
}

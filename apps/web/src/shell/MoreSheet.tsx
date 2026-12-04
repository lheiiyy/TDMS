import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Icon } from './icons';
import { NavLink } from './NavLink';
import { NAV_GROUPS, type NavItem } from './nav';

/**
 * The full module list on a phone, as a modal sheet. Escape, the close button, the scrim or a
 * link closes it; the caller then returns focus to the "More" button. The caller also closes it
 * when the viewport grows to 768 px or wider, and then moves focus to the main content.
 */
export function MoreSheet({ active, onClose }: { active: NavItem; onClose: () => void }) {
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
        className="relative max-h-[85dvh] overflow-y-auto rounded-t-xl border-t border-nav-line bg-nav px-3 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <div className="flex items-center justify-between gap-2 pb-2">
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
          {NAV_GROUPS.map((group) => (
            <section key={group.id} aria-labelledby={`more-${group.id}`} className="pb-3">
              <h3
                id={`more-${group.id}`}
                className="px-1 pb-1.5 text-[10.5px] font-extrabold tracking-[0.09em] text-nav-label uppercase"
              >
                {group.label}
              </h3>
              <ul className="grid grid-cols-1 gap-0.5 min-[480px]:grid-cols-2">
                {group.items.map((item) => (
                  <li key={item.id}>
                    <NavLink item={item} active={item.id === active.id} onNavigate={onClose} />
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

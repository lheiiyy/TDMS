import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { MoreSheet } from './MoreSheet';
import { NavLink } from './NavLink';
import { PRIMARY_ITEMS, type NavItem } from './nav';

/** Tailwind `md`: from this width the bottom bar and the More sheet are hidden. */
const WIDE_QUERY = '(min-width: 768px)';
const MAIN_ID = 'main-content';

/** Phone navigation (below 768 px): the four primary items and a "More" button for the rest. */
export function BottomBar({
  active,
  initialOpen = false,
}: {
  active: NavItem;
  initialOpen?: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);
  const moreRef = useRef<HTMLButtonElement>(null);
  const inMore = !PRIMARY_ITEMS.some((item) => item.id === active.id);

  function close() {
    setOpen(false);
    moreRef.current?.focus();
  }

  // When the viewport grows to md or wider, the sheet and the More button are hidden: close the
  // sheet and move focus to the main content so it is not lost on a hidden element.
  useEffect(() => {
    if (!open || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(WIDE_QUERY);
    function closeWhenWide() {
      if (!query.matches) return;
      setOpen(false);
      document.getElementById(MAIN_ID)?.focus();
    }
    closeWhenWide();
    query.addEventListener('change', closeWhenWide);
    return () => query.removeEventListener('change', closeWhenWide);
  }, [open]);

  return (
    <>
      <nav
        aria-label="Main navigation"
        data-nav="bottom-bar"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="grid min-h-bar grid-cols-5 gap-0.5 px-1 py-1">
          {PRIMARY_ITEMS.map((item) => (
            <li key={item.id} className="flex">
              <NavLink item={item} active={item.id === active.id} layout="stack" />
            </li>
          ))}
          <li className="flex">
            <button
              ref={moreRef}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-controls="more-sheet"
              onClick={() => setOpen(true)}
              className={`flex min-h-touch w-full flex-col items-center justify-center gap-0.5 rounded-md px-1 text-xs leading-tight ${
                inMore
                  ? 'bg-accent-soft font-semibold text-on-accent-soft'
                  : 'text-ink hover:bg-canvas'
              }`}
            >
              <Icon name="more" />
              <span>More</span>
            </button>
          </li>
        </ul>
      </nav>
      {open ? <MoreSheet active={active} onClose={close} /> : null}
    </>
  );
}

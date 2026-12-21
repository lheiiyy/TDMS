import { useEffect, useRef, useState } from 'react';
import { MoreSheet } from './MoreSheet';
import { BarPill, NavLink } from './NavLink';
import { PRIMARY_ITEMS, type NavGroup, type NavItem } from './nav';

/** Tailwind `md` (760 px, the prototype breakpoint): from this width the bar and sheet are hidden. */
const WIDE_QUERY = '(min-width: 760px)';
const MAIN_ID = 'main-content';

/** Phone navigation (below 760 px): the four primary items and a "More" button for the rest. */
export function BottomBar({
  active,
  initialOpen = false,
  groups,
}: {
  active: NavItem;
  initialOpen?: boolean;
  groups?: readonly NavGroup[];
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
        className="fixed inset-x-0 bottom-0 z-30 border-t border-nav-line bg-brand pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="grid h-bar grid-cols-5 items-center gap-0.5 px-1.5">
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
              className={`flex min-h-touch w-full flex-col items-center justify-center gap-[3px] px-0.5 text-[11px] leading-tight font-bold ${
                inMore ? 'text-on-brand' : 'text-nav-muted'
              }`}
            >
              <BarPill active={inMore} name="apps" />
              <span>More</span>
            </button>
          </li>
        </ul>
      </nav>
      {open ? <MoreSheet active={active} onClose={close} groups={groups} /> : null}
    </>
  );
}

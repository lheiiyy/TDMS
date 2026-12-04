import { Icon } from './icons';
import type { NavItem } from './nav';

type Layout = 'row' | 'icon' | 'stack' | 'tile';

// FS-15-EXACT: prototype sizes (row 14 px 600 and 21 px icon; bottom bar 11 px 700 with a 52 by 30
// pill and 22 px icon; More sheet tile 76 px high, 12 px 700, 24 px icon). Every target keeps the
// 44 px minimum (the prototype's 42 px rows are rounded up).
const LAYOUT: Record<Layout, string> = {
  row: 'min-h-touch w-full gap-3 rounded-[11px] px-3 text-sm font-semibold',
  icon: 'min-h-touch min-w-touch w-full justify-center rounded-[11px]',
  stack:
    'min-h-touch w-full flex-col justify-center gap-[3px] px-0.5 text-[11px] leading-tight font-bold',
  tile: 'h-[76px] min-h-touch w-full flex-col justify-center gap-1.5 rounded-[14px] px-1 text-xs leading-tight font-bold',
};

const ICON_SIZE: Record<Layout, string> = {
  row: 'size-[21px]',
  icon: 'size-[21px]',
  stack: 'size-[22px]',
  tile: 'size-6',
};

function tone(layout: Layout, active: boolean): string {
  // Bottom bar: the pill carries the active fill; the label is white when active.
  if (layout === 'stack') return active ? 'text-on-brand' : 'text-nav-muted';
  if (active) return 'bg-accent text-on-accent';
  // More sheet tiles keep their FS-15-FIX colours; side navigation hovers by brightness.
  return layout === 'tile'
    ? 'text-nav-ink hover:bg-nav-line'
    : 'text-nav-ink hover:brightness-[1.15]';
}

/** The 52 by 30 pill around a bottom-bar icon: lime when active. */
export function BarPill({ active, name }: { active: boolean; name: string }) {
  return (
    <span
      className={`flex h-[30px] w-[52px] items-center justify-center rounded-[15px] ${
        active ? 'bg-accent text-on-accent' : 'text-nav-ink'
      }`}
    >
      <Icon name={name} className="size-[22px]" />
    </span>
  );
}

/**
 * One navigation link. The active item carries aria-current="page". The 'icon' layout (collapsed
 * rail) shows no text, so the link carries the label as aria-label and as a title tooltip.
 */
export function NavLink({
  item,
  active,
  layout = 'row',
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  layout?: Layout;
  onNavigate?: () => void;
}) {
  const iconOnly = layout === 'icon';
  return (
    <a
      href={item.path}
      aria-current={active ? 'page' : undefined}
      aria-label={iconOnly ? item.label : undefined}
      title={iconOnly ? item.label : undefined}
      onClick={onNavigate}
      className={`flex items-center text-center ${LAYOUT[layout]} ${tone(layout, active)}`}
    >
      {layout === 'stack' ? (
        <BarPill active={active} name={item.id} />
      ) : (
        <Icon name={item.id} className={ICON_SIZE[layout]} />
      )}
      {iconOnly ? null : (
        <span className={layout === 'row' ? 'text-left' : undefined}>{item.label}</span>
      )}
    </a>
  );
}

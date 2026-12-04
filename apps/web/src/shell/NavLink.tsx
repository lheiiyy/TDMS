import { Icon } from './icons';
import type { NavItem } from './nav';

type Layout = 'row' | 'icon' | 'stack';

const LAYOUT: Record<Layout, string> = {
  row: 'min-h-touch w-full gap-3 rounded-[11px] px-3 text-sm font-semibold',
  icon: 'min-h-touch min-w-touch w-full justify-center rounded-[11px]',
  stack:
    'min-h-touch w-full flex-col justify-center gap-0.5 rounded-[11px] px-1 text-xs leading-tight font-semibold',
};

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
  const tone = active ? 'bg-accent text-on-accent' : 'text-nav-ink hover:bg-nav-line';
  const iconOnly = layout === 'icon';
  return (
    <a
      href={item.path}
      aria-current={active ? 'page' : undefined}
      aria-label={iconOnly ? item.label : undefined}
      title={iconOnly ? item.label : undefined}
      onClick={onNavigate}
      className={`flex items-center text-center ${LAYOUT[layout]} ${tone}`}
    >
      <Icon name={item.id} />
      {iconOnly ? null : (
        <span className={layout === 'row' ? 'text-left' : undefined}>{item.label}</span>
      )}
    </a>
  );
}

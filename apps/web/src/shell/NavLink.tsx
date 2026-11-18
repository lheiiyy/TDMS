import { Icon } from './icons';
import type { NavItem } from './nav';

type Layout = 'row' | 'icon' | 'stack';

const LAYOUT: Record<Layout, string> = {
  row: 'min-h-touch w-full gap-3 rounded-md px-3 text-sm',
  icon: 'min-h-touch min-w-touch w-full justify-center rounded-md',
  stack: 'min-h-touch w-full flex-col justify-center gap-0.5 rounded-md px-1 text-xs leading-tight',
};

/** One navigation link. The active item carries aria-current="page". */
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
  const tone = active
    ? 'bg-accent-soft font-semibold text-on-accent-soft'
    : 'text-ink hover:bg-surface hover:underline';
  return (
    <a
      href={item.path}
      aria-current={active ? 'page' : undefined}
      onClick={onNavigate}
      className={`flex items-center text-center ${LAYOUT[layout]} ${tone}`}
    >
      <Icon name={item.id} />
      {layout === 'icon' ? (
        <span className="sr-only">{item.label}</span>
      ) : (
        <span className={layout === 'row' ? 'text-left' : undefined}>{item.label}</span>
      )}
    </a>
  );
}

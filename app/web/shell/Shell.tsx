import { part } from '../skins/runtime';
import { useDockItems, type DockItem } from '../skins/kit/dock';
import { Link } from 'wouter';
import { cx } from '../ui';
import { Layout } from './Layout';

function Tab({ id, href, run, icon: Icon, label, badge, active }: DockItem) {
  const lucky = id === 'lucky', look = cx('relative grid min-h-16 flex-1 place-content-center justify-items-center gap-0.5 text-[.8rem] font-semibold', active || lucky ? 'text-brand-ink' : 'text-muted', lucky && 'font-bold!');
  const inside = <>
    {lucky ? <span className="-mt-7 grid size-14 place-items-center rounded-full border-4 border-surface bg-gradient-to-br from-[color-mix(in_oklab,var(--brand)_70%,#ffb84d)] to-brand text-white shadow-[0_8px_20px_-6px_var(--glow)] transition active:scale-95"><Icon className="size-7" aria-hidden /></span> : <Icon className="size-6" strokeWidth={active ? 2.5 : 2} aria-hidden />}
    <span>{label}</span>
    {Boolean(badge) && <span className="absolute left-1/2 top-1.5 ml-1.5 min-w-5 rounded-full bg-bad px-1 text-center text-xs leading-5 text-white dark:text-black">{badge! > 99 ? '99+' : badge}</span>}
  </>;
  return href ? <Link href={href} aria-current={active ? 'page' : undefined} className={look}>{inside}</Link> : <button type="button" onClick={run} className={look}>{inside}</button>;
}

/** 整個網站的外框：底部選單、播放器。換介面時整個換掉。 */
export const Shell = part('Frame', function FlatShell({ children, onLucky }) {
  const items = useDockItems(onLucky);
  return (
    <Layout dock={
      <nav aria-label="底部選單" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-[color-mix(in_oklab,var(--surface)_94%,transparent)] pb-[env(safe-area-inset-bottom)] backdrop-blur-lg">
        <div className="mx-auto flex max-w-xl items-stretch">{items.map(item => <Tab key={item.id} {...item} />)}</div>
      </nav>
    }>{children}</Layout>
  );
});

import { useEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { Layout } from '../../shell/Layout';
import { cx } from '../../ui';
import { useDockItems, useSlide, type DockItem } from '../kit/dock';
import type { SkinParts } from '../types';
import { arrive } from './stage';

/** 3D 外框：下方是有厚度的底座，中間那顆是召喚用的能量球。 */
export function Frame({ children, onLucky }: SkinParts['Frame']) {
  const [path] = useLocation();
  useEffect(() => arrive(path), [path]);
  return <Layout dock={<Dock onLucky={onLucky} />}>{children}</Layout>;
}

/** 底座。可以點，也可以按住左右滑，經過的按鈕會浮起來，放開就進去。 */
function Dock({ onLucky }: { onLucky: () => void }) {
  const items = useDockItems(onLucky), { hot, slide } = useSlide();
  return (
    <nav aria-label="底部選單" className="cosmos-dock">
      <div {...slide}>{items.map((item, i) => <DockKey key={item.id} {...item} hot={hot === i} />)}</div>
    </nav>
  );
}

function DockKey({ id, href, run, icon: Icon, label, badge, active, hot }: DockItem & { hot: boolean }) {
  const orb = id === 'lucky';
  const inside = (
    <>
      {orb ? <span className="cosmos-orb" aria-hidden><i /><i /><Icon className="size-7" /></span> : <span className="cosmos-key"><Icon className="size-6" strokeWidth={active ? 2.6 : 2.1} aria-hidden /></span>}
      <span>{label}</span>
      {Boolean(badge) && <span className="cosmos-badge">{badge! > 99 ? '99+' : badge}</span>}
    </>
  );
  const look = cx('cosmos-tab', orb && 'cosmos-tab-orb', hot && 'cosmos-hot');
  return href ? <Link href={href} aria-current={active ? 'page' : undefined} className={look}>{inside}</Link> : <button type="button" onClick={run} className={look}>{inside}</button>;
}

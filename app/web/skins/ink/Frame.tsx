import { useEffect } from 'react';
import { Link, useLocation } from 'wouter';
import { Layout } from '../../shell/Layout';
import { cx } from '../../ui';
import { useDockItems, useSlide, type DockItem } from '../kit/dock';
import type { SkinParts } from '../types';
import { arrive } from './stage';

/** 水墨外框：下方是橫掃的一筆濃墨。 */
export function Frame({ children, onLucky }: SkinParts['Frame']) {
  const [path] = useLocation();
  useEffect(() => arrive(path), [path]);
  return <Layout dock={<Dock onLucky={onLucky} />}>{children}</Layout>;
}

const WORD: Record<DockItem['id'], string> = { home: '首', rankings: '榜', lucky: '召', notifications: '訊', me: '我' };
/** 可以點，也可以按住左右滑，經過的字會浮起來，放開就進去。 */
function Dock({ onLucky }: { onLucky: () => void }) {
  const items = useDockItems(onLucky), { hot, slide } = useSlide();
  return (
    <nav aria-label="底部選單" className="ink-dock">
      <div {...slide}>
        {items.map(({ id, label, href, run, badge, active }, i) => {
          const eye = id === 'lucky', look = cx('ink-tab', eye && 'ink-tab-eye', hot === i && 'ink-hot');
          const inside = <><span className={eye ? 'ink-eye' : 'ink-key'} aria-hidden>{WORD[id]}</span><span>{label}</span>{Boolean(badge) && <i className="ink-badge not-italic">{badge! > 99 ? '99+' : badge}</i>}</>;
          return href ? <Link key={id} href={href} aria-current={active ? 'page' : undefined} className={look}>{inside}</Link> : <button key={id} type="button" onClick={run} className={look}>{inside}</button>;
        })}
      </div>
    </nav>
  );
}

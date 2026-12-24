import { useEffect, type ComponentType, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { Layout } from '../../shell/Layout';
import { cx } from '../../ui';
import type { SkinParts } from '../types';
import { useDockItems, useSlide, type DockItem } from './dock';
import './shell.css';

type Look = {
  /** 底部按鈕的圖。沒給就用一般的線條圖示。 */
  Icon?: ComponentType<{ item: DockItem }>;
  /** 掛在底部選單上的裝飾（山坡……）。 */
  bottom?: ReactNode;
  /** 到了新的一頁。 */
  arrive?: (path: string) => void;
};

/** 整個外框的骨架：每一款只要給圖示和樣式（shell-dock、shell-tab、shell-key……）。 */
export function createFrame({ Icon = ({ item }) => <item.icon className="size-6" aria-hidden />, bottom, arrive }: Look) {
  return function Frame({ children, onLucky }: SkinParts['Frame']) {
    const [path] = useLocation();
    useEffect(() => arrive?.(path), [path]);
    return <Layout dock={<Dock onLucky={onLucky} Icon={Icon}>{bottom}</Dock>}>{children}</Layout>;
  };
}

/** 可以點，也可以按住左右滑，經過的會有反應（shell-hot），放開就進去。 */
function Dock({ onLucky, Icon, children }: { onLucky: () => void; Icon: ComponentType<{ item: DockItem }>; children: ReactNode }) {
  const items = useDockItems(onLucky), { hot, slide } = useSlide();
  return (
    <nav aria-label="底部選單" className="shell-dock">
      {children}
      <div {...slide} className="shell-tabs">
        {items.map((item, i) => {
          const { id, label, href, run, badge, active } = item, look = cx('shell-tab', id === 'lucky' && 'shell-tab-mid', hot === i && 'shell-hot');
          const inside = <><span className="shell-key" aria-hidden><Icon item={item} /></span><span className="shell-word">{label}</span>{Boolean(badge) && <i className="shell-badge">{badge! > 99 ? '99+' : badge}</i>}</>;
          return href ? <Link key={id} href={href} aria-current={active ? 'page' : undefined} className={look}>{inside}</Link> : <button key={id} type="button" onClick={run} className={look}>{inside}</button>;
        })}
      </div>
    </nav>
  );
}

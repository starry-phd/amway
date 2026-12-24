import { Menu } from 'lucide-react';
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { to } from '../../core/links';
import { askLogin } from '../../core/login';
import { useMe } from '../../core/query';
import { UploadElsewhere } from '../../features/studio/UploadProgress';
import { MiniPlayer } from '../../player/MiniPlayer';
import { PlayerSheet } from '../../player/PlayerSheet';
import { player } from '../../player/engine';
import { MainMenu } from '../../shell/MainMenu';
import { Avatar, Batteries, Button, IconButton, cx } from '../../ui';
import type { SkinParts } from '../types';
import { useDockItems, useSlide, type DockItem } from './dock';
import './shell.css';

type Look = {
  /** 左上角的標誌，旁邊會自動寫上「繁星回聲」。 */
  Logo: ComponentType;
  /** 底部按鈕的圖。沒給就用一般的線條圖示。 */
  Icon?: ComponentType<{ item: DockItem }>;
  /** 掛在上方列、底部選單上的裝飾（布幕、燈串……）。 */
  top?: ReactNode; bottom?: ReactNode;
  /** 到了新的一頁。 */
  arrive?: (path: string) => void;
};

/** 整個外框的骨架：每一款只要給標誌、圖示和樣式（shell-top、shell-dock、shell-tab、shell-key……）。 */
export function createFrame({ Logo, Icon = ({ item }) => <item.icon className="size-6" aria-hidden />, top, bottom, arrive }: Look) {
  return function Frame({ children, onLucky }: SkinParts['Frame']) {
    const me = useMe();
    const [menu, setMenu] = useState(false);
    const [path] = useLocation();
    const playing = player.use(state => Boolean(state.track));
    useEffect(() => { setMenu(false); arrive?.(path); }, [path]);
    const links = [[to.home, '首頁'], [to.speakers, '講師'], [to.rankings, '排行榜'], ...(me ? [[to.history, '收聽紀錄'], [to.battery, '電池']] : []), ...(me?.canUpload ? [[to.studio, '音檔管理']] : []), ...(me && me.role !== 'member' ? [[to.manage, '後台']] : [])];
    return (
      <div className={cx('min-h-dvh overflow-x-clip', playing ? 'pb-[calc(var(--bar)+6rem)] lg:pb-32' : 'pb-[calc(var(--bar)+1rem)] lg:pb-12')}>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-full focus:bg-brand focus:px-4 focus:py-2 focus:text-white">跳到內容</a>
        <header className="shell-top">
          {top}
          <div className="shell-bar top-bar">
            <Link href={to.home} aria-label="繁星回聲" className="shell-home"><span className="shell-logo" aria-hidden><Logo /></span><span className="site-name" aria-hidden><span className="shell-name">繁星回聲</span></span></Link>
            <nav aria-label="快速選單" className="ml-4 hidden flex-1 items-center gap-1 lg:flex">{links.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined} className="shell-link">{label}</Link>)}</nav>
            <span className="flex-1 lg:hidden" />
            {me && <Link href={to.battery} aria-label={`我的電池 ${me.batteries} 顆`} className="shell-battery"><Batteries amount={me.batteries} /></Link>}
            {me ? <Link href={to.me} aria-label="我的" className="rounded-full p-1 max-sm:hidden"><Avatar person={me} size={38} /></Link> : <Button size="sm" className="mx-1" onClick={() => askLogin()}>登入</Button>}
            <IconButton label="打開選單" icon={Menu} onClick={() => setMenu(true)} />
          </div>
          <UploadElsewhere />
        </header>
        {children}
        <MiniPlayer />
        <PlayerSheet />
        <Dock onLucky={onLucky} Icon={Icon}>{bottom}</Dock>
        <MainMenu open={menu} onClose={() => setMenu(false)} />
      </div>
    );
  };
}

/** 可以點，也可以按住左右滑，經過的會有反應（shell-hot），放開就進去。 */
function Dock({ onLucky, Icon, children }: { onLucky: () => void; Icon: ComponentType<{ item: DockItem }>; children: ReactNode }) {
  const items = useDockItems(onLucky), { hot, slide } = useSlide();
  return (
    <nav aria-label="底部選單" className="shell-dock lg:hidden">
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

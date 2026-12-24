import { Menu } from 'lucide-react';
import { useEffect, useState } from 'react';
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
import { useDockItems, useSlide, type DockItem } from '../kit/dock';
import type { SkinParts } from '../types';
import { arrive } from './stage';

/** 水墨外框：上方是題款和印章，下方是橫掃的一筆濃墨。 */
export function Frame({ children, onLucky }: SkinParts['Frame']) {
  const me = useMe();
  const [menu, setMenu] = useState(false);
  const [path] = useLocation();
  const playing = player.use(state => Boolean(state.track));
  useEffect(() => { setMenu(false); arrive(path); }, [path]);
  const links = [[to.home, '首頁'], [to.speakers, '講師'], [to.rankings, '排行榜'], ...(me ? [[to.history, '收聽紀錄'], [to.battery, '電池']] : []), ...(me?.canUpload ? [[to.studio, '音檔管理']] : []), ...(me && me.role !== 'member' ? [[to.manage, '後台']] : [])];
  return (
    <div className={cx('min-h-dvh overflow-x-clip', playing ? 'pb-[calc(var(--bar)+6rem)] lg:pb-32' : 'pb-[calc(var(--bar)+1rem)] lg:pb-12')}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-full focus:bg-brand focus:px-4 focus:py-2 focus:text-white">跳到內容</a>
      <header className="ink-top">
        <div className="ink-bar top-bar">
          <Link href={to.home} aria-label="繁星回聲" className="flex min-h-11 items-center gap-2.5 pr-2">
            <span className="ink-logo" aria-hidden>繁星<br />回聲</span>
            <span className="site-name" aria-hidden><span className="ink-name">繁星回聲</span></span>
          </Link>
          <nav aria-label="快速選單" className="ml-4 hidden flex-1 items-center gap-1 lg:flex">
            {links.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined} className="ink-link">{label}</Link>)}
          </nav>
          <span className="flex-1 lg:hidden" />
          {me && <Link href={to.battery} aria-label={`我的電池 ${me.batteries} 顆`} className="ink-gourd"><Batteries amount={me.batteries} /></Link>}
          {me ? <Link href={to.me} aria-label="我的" className="rounded-full p-1 max-sm:hidden"><Avatar person={me} size={38} /></Link> : <Button size="sm" className="mx-1" onClick={() => askLogin()}>登入</Button>}
          <IconButton label="打開選單" icon={Menu} onClick={() => setMenu(true)} />
        </div>
        <UploadElsewhere />
      </header>
      {children}
      <MiniPlayer />
      <PlayerSheet />
      <Dock onLucky={onLucky} />
      <MainMenu open={menu} onClose={() => setMenu(false)} />
    </div>
  );
}

const WORD: Record<DockItem['id'], string> = { home: '首', rankings: '榜', lucky: '召', notifications: '訊', me: '我' };
/** 可以點，也可以按住左右滑，經過的字會浮起來，放開就進去。 */
function Dock({ onLucky }: { onLucky: () => void }) {
  const items = useDockItems(onLucky), { hot, slide } = useSlide();
  return (
    <nav aria-label="底部選單" className="ink-dock lg:hidden">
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

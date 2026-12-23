import { BarChart3, Bell, House, Menu, Sparkles, User, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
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
import { cue } from '../cue';
import type { SkinParts } from '../types';
import { arrive } from './stage';

/** 3D 外框：上方是懸浮控制台，下方是有厚度的底座，中間那顆是召喚用的能量球。 */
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
      <header className="cosmos-top">
        <div className="cosmos-console">
          <Link href={to.home} className="flex min-h-11 items-center gap-2.5 rounded-full pr-2">
            <span className="cosmos-coin" aria-hidden><img src="/icon.svg" alt="" width={38} height={38} /><img src="/icon.svg" alt="" width={38} height={38} /></span>
            <span className="cosmos-name">繁星回聲</span>
          </Link>
          <nav aria-label="快速選單" className="ml-4 hidden flex-1 items-center gap-1 lg:flex">
            {links.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined} className="cosmos-link">{label}</Link>)}
          </nav>
          <span className="flex-1 lg:hidden" />
          {me && <Link href={to.battery} aria-label={`我的電池 ${me.batteries} 顆`} className="cosmos-fuel"><Batteries amount={me.batteries} /></Link>}
          {me ? <Link href={to.me} aria-label="我的" className="rounded-full p-1 max-sm:hidden"><Avatar person={me} size={38} /></Link> : <Button size="sm" onClick={() => askLogin()}>登入</Button>}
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

/** 底座。可以點，也可以按住左右滑，經過的按鈕會浮起來，放開就進去。 */
function Dock({ onLucky }: { onLucky: () => void }) {
  const me = useMe();
  const dock = useRef<HTMLDivElement>(null);
  const slide = useRef<{ x: number; moved: boolean; hot: number } | null>(null);
  const [hot, setHot] = useState(-1);
  const under = (x: number) => {
    const { left, width } = dock.current!.getBoundingClientRect(), count = dock.current!.children.length;
    return Math.max(0, Math.min(count - 1, Math.floor((x - left) / width * count)));
  };
  const move = (event: PointerEvent) => {
    const state = slide.current;
    if (!state) return;
    if (!state.moved && Math.abs(event.clientX - state.x) < 12) return;
    if (!state.moved) { state.moved = true; dock.current!.setPointerCapture(event.pointerId); }
    const next = under(event.clientX);
    if (next !== state.hot) { state.hot = next; setHot(next); cue('tick', { level: next / 5 }); }
  };
  const up = (event: PointerEvent) => {
    const state = slide.current;
    setHot(-1);
    const box = dock.current!.getBoundingClientRect();
    // 滑到底座外面放開就是反悔
    if (state?.moved && event.type === 'pointerup' && event.clientY > box.top - 60) (dock.current!.children[state.hot] as HTMLElement).click();
    setTimeout(() => { slide.current = null; });
  };
  const keys: { label: string; icon: LucideIcon; href?: string; run?: () => void; badge?: number }[] = [
    { label: '首頁', icon: House, href: to.home }, { label: '排行榜', icon: BarChart3, href: to.rankings }, { label: '召喚繁星', icon: Sparkles, run: onLucky },
    { label: '通知', icon: Bell, href: me ? to.notifications : undefined, run: () => askLogin('登入後就能收到留言回覆和獎勵通知。'), badge: me?.unread },
    { label: '我的', icon: User, href: me ? to.me : undefined, run: () => askLogin() }
  ];
  return (
    <nav aria-label="底部選單" className="cosmos-dock lg:hidden">
      <div ref={dock} onPointerDown={event => { slide.current = { x: event.clientX, moved: false, hot: -1 }; }} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDragStart={event => event.preventDefault()}
        onClickCapture={event => { if (event.isTrusted && slide.current?.moved) { event.preventDefault(); event.stopPropagation(); } }}>
        {keys.map((key, i) => <DockKey key={key.label} {...key} orb={i === 2} hot={hot === i} />)}
      </div>
    </nav>
  );
}

function DockKey({ href, run, icon: Icon, label, badge, orb, hot }: { href?: string; run?: () => void; icon: LucideIcon; label: string; badge?: number; orb: boolean; hot: boolean }) {
  const [path] = useLocation();
  const active = Boolean(href) && (href === '/' ? path === '/' || path.startsWith('/track/') : path.startsWith(href!));
  const inside: ReactNode = (
    <>
      {orb ? <span className="cosmos-orb" aria-hidden><i /><i /><Icon className="size-7" /></span> : <span className="cosmos-key"><Icon className="size-6" strokeWidth={active ? 2.6 : 2.1} aria-hidden /></span>}
      <span>{label}</span>
      {Boolean(badge) && <span className="cosmos-badge">{badge! > 99 ? '99+' : badge}</span>}
    </>
  );
  const look = cx('cosmos-tab', orb && 'cosmos-tab-orb', hot && 'cosmos-hot');
  return href ? <Link href={href} aria-current={active ? 'page' : undefined} className={look}>{inside}</Link> : <button type="button" onClick={run} className={look}>{inside}</button>;
}

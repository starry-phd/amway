import { ALargeSmall, BarChart3, BatteryCharging, Bell, BookOpen, Crown, Download, Heart, History, House, LogIn, LogOut, Menu, Mic, Moon, Palette, ScrollText, Settings, Sparkles, Sun, UploadCloud, User, Users, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { askLogin, logout } from '../core/login';
import { to } from '../core/links';
import { useMe } from '../core/query';
import { FONT_ZOOMS, PALETTES, setDark, setPalette, setZoom, surprisePalette, theme } from '../core/theme';
import { UploadElsewhere } from '../features/studio/UploadProgress';
import { install } from '../install/banner';
import { MiniPlayer } from '../player/MiniPlayer';
import { PlayerSheet } from '../player/PlayerSheet';
import { player } from '../player/engine';
import { Avatar, Batteries, Button, IconButton, Sheet, cx } from '../ui';
import { toast } from '../ui/feedback';

const STARS = Array.from({ length: 14 }, (_, i) => ({ left: `${(i * 37 + 9) % 100}%`, top: `${(i * 53 + 17) % 86}%`, delay: `${(i * 0.7) % 3.6}s`, size: 5 + i % 4 * 3 }));
const Twinkles = () => (
  <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
    {STARS.map(({ left, top, delay, size }, i) => <svg key={i} viewBox="0 0 10 10" className="absolute animate-twinkle text-brand" style={{ left, top, width: size, animationDelay: delay }}><path fill="currentColor" d="M5 0 6 4 10 5 6 6 5 10 4 6 0 5 4 4Z" /></svg>)}
  </span>
);

function Logo() {
  return (
    <Link href={to.home} className="flex min-h-11 items-center gap-2.5 rounded-full pr-2">
      <img src="/icon.svg" alt="" width={38} height={38} className="rounded-full" />
      <span className="text-xl font-extrabold tracking-wide text-brand-ink">繁星回聲</span>
    </Link>
  );
}

function MenuLink({ href, icon: Icon, children, badge, onGo }: { href: string; icon: LucideIcon; children: ReactNode; badge?: ReactNode; onGo: () => void }) {
  const [path] = useLocation();
  return <Link href={href} onClick={onGo} aria-current={path === href ? 'page' : undefined} className="flex min-h-12 items-center gap-3 rounded-2xl px-3 font-semibold hover:bg-tint aria-[current=page]:bg-tint aria-[current=page]:text-brand-ink"><Icon className="size-5 text-brand-ink" aria-hidden /><span className="flex-1">{children}</span>{badge}</Link>;
}

/** 外觀：主題色、深淺色、字級。設定頁和選單共用。 */
export function Appearance() {
  const { palette, dark, zoom } = theme.use(state => state);
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" className="flex-1" icon={dark ? Sun : Moon} onClick={() => setDark(!dark)}>{dark ? '淺色' : '深色'}</Button>
        <Button size="sm" variant="outline" className="flex-1" icon={Palette} onClick={() => toast.ok(`今天的心情是「${surprisePalette()}」`)}>好心情</Button>
      </div>
      <div className="flex items-center gap-2" role="group" aria-label="字級">
        <ALargeSmall className="size-6 text-muted" aria-hidden />
        {FONT_ZOOMS.map((value, i) => <button key={value} type="button" aria-pressed={zoom === value} aria-label={`字級 ${Math.round(value * 100)}%`} onClick={() => setZoom(value)} style={{ fontSize: `${14 + i * 3}px` }} className={cx('grid min-h-11 flex-1 place-items-center rounded-xl font-bold', zoom === value ? 'bg-brand text-white' : 'bg-tint text-brand-ink')}>字</button>)}
      </div>
      <div className="grid grid-cols-8 gap-1.5" role="group" aria-label="主題顏色">
        {PALETTES.map(([id, name, color]) => <button key={id} type="button" aria-label={name} title={name} aria-pressed={palette === id} onClick={() => setPalette(id)} className="grid aspect-square place-items-center rounded-full"><span className={cx('size-8 rounded-full border-2 border-surface ring-2', palette === id ? 'ring-ink' : 'ring-transparent')} style={{ background: color }} /></button>)}
      </div>
    </div>
  );
}

function MainMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useMe();
  const staff = me && me.role !== 'member';
  return (
    <Sheet open={open} onClose={onClose} title="選單">
      <nav aria-label="主選單" className="grid gap-1">
        {me
          ? <Link href={to.me} onClick={onClose} className="mb-2 flex items-center gap-3 rounded-2xl bg-tint p-3"><Avatar person={me} size={52} /><span className="min-w-0 flex-1"><b className="block truncate text-lg">{me.name}</b><span className="text-sm text-muted">{me.rankStatus === 'pending' ? '獎銜審核中' : me.rank}</span></span><Batteries amount={me.batteries} className="text-brand-ink" /></Link>
          : <Button block size="lg" icon={LogIn} className="mb-2" onClick={() => { onClose(); askLogin(); }}>登入會員</Button>}
        <MenuLink href={to.home} icon={House} onGo={onClose}>首頁</MenuLink>
        <MenuLink href={to.speakers} icon={Mic} onGo={onClose}>講師</MenuLink>
        <MenuLink href={to.rankings} icon={BarChart3} onGo={onClose}>排行榜</MenuLink>
        <MenuLink href={to.crowns} icon={Crown} onGo={onClose}>臺灣皇冠大使</MenuLink>
        {me && <>
          <MenuLink href={to.history} icon={History} onGo={onClose}>收聽紀錄</MenuLink>
          <MenuLink href={to.favorites} icon={Heart} onGo={onClose}>我的收藏</MenuLink>
          <MenuLink href={to.battery} icon={BatteryCharging} onGo={onClose}>我的電池</MenuLink>
          <MenuLink href={to.notifications} icon={Bell} onGo={onClose} badge={me.unread > 0 && <span className="rounded-full bg-brand px-2 text-sm font-bold text-white">{me.unread}</span>}>通知</MenuLink>
          <MenuLink href={to.team} icon={Users} onGo={onClose}>我的組織</MenuLink>
        </>}
        {(me?.canUpload || staff) && <hr className="my-2 border-line" />}
        {me?.canUpload && <MenuLink href={to.studio} icon={UploadCloud} onGo={onClose}>音檔管理</MenuLink>}
        {staff && <MenuLink href={to.manage} icon={Settings} onGo={onClose}>後台管理</MenuLink>}
        <hr className="my-2 border-line" />
        <MenuLink href={to.guide} icon={BookOpen} onGo={onClose}>使用教學</MenuLink>
        <MenuLink href={to.changelog} icon={ScrollText} onGo={onClose}>更新紀錄</MenuLink>
        <button type="button" onClick={() => { onClose(); void install(); }} className="flex min-h-12 items-center gap-3 rounded-2xl px-3 text-left font-semibold hover:bg-tint"><Download className="size-5 text-brand-ink" aria-hidden />安裝到手機桌面</button>
        <div className="mt-3 rounded-2xl bg-sunken p-4"><Appearance /></div>
        {me && <Button variant="ghost" icon={LogOut} className="mt-2" onClick={() => { onClose(); void logout().catch(toast.error); }}>登出</Button>}
      </nav>
    </Sheet>
  );
}

function Tab({ href, icon: Icon, children, badge, onClick }: { href?: string; icon: LucideIcon; children: string; badge?: number; onClick?: () => void }) {
  const [path] = useLocation();
  const active = href && (href === '/' ? path === '/' || path.startsWith('/track/') : path.startsWith(href));
  const look = cx('relative grid min-h-16 flex-1 place-content-center justify-items-center gap-0.5 text-[.8rem] font-semibold', active ? 'text-brand-ink' : 'text-muted');
  const inside = <><Icon className="size-6" strokeWidth={active ? 2.5 : 2} aria-hidden /><span>{children}</span>{Boolean(badge) && <span className="absolute left-1/2 top-1.5 ml-1.5 min-w-5 rounded-full bg-bad px-1 text-center text-xs leading-5 text-white dark:text-black">{badge! > 99 ? '99+' : badge}</span>}</>;
  return href ? <Link href={href} aria-current={active ? 'page' : undefined} className={look}>{inside}</Link> : <button type="button" onClick={onClick} className={look}>{inside}</button>;
}

export function Shell({ children, onLucky }: { children: ReactNode; onLucky: () => void }) {
  const me = useMe();
  const [menu, setMenu] = useState(false);
  const [path] = useLocation();
  const playing = player.use(state => Boolean(state.track));
  const { dark } = theme.use(state => state);
  useEffect(() => setMenu(false), [path]);
  return (
    <div className={cx('min-h-dvh', playing ? 'pb-[calc(var(--bar)+6rem)] lg:pb-32' : 'pb-[calc(var(--bar)+1rem)] lg:pb-12')}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-full focus:bg-brand focus:px-4 focus:py-2 focus:text-white">跳到內容</a>
      <header className="sticky top-0 z-20 border-b border-line bg-[color-mix(in_oklab,var(--surface)_88%,transparent)] pt-[env(safe-area-inset-top)] backdrop-blur-lg">
        <Twinkles />
        <div className="relative mx-auto flex h-16 max-w-7xl items-center gap-1 px-3 sm:px-6">
          <Logo />
          <nav aria-label="快速選單" className="ml-6 hidden flex-1 items-center gap-1 lg:flex">
            {[[to.home, '首頁'], [to.speakers, '講師'], [to.rankings, '排行榜'], ...(me ? [[to.history, '收聽紀錄'], [to.battery, '電池']] : []), ...(me?.canUpload ? [[to.studio, '音檔管理']] : []), ...(me && me.role !== 'member' ? [[to.manage, '後台']] : [])].map(([href, label]) =>
              <Link key={href} href={href} aria-current={path === href ? 'page' : undefined} className="flex min-h-11 items-center rounded-full px-4 font-semibold text-muted hover:text-brand-ink aria-[current=page]:bg-tint aria-[current=page]:text-brand-ink">{label}</Link>)}
          </nav>
          <span className="flex-1 lg:hidden" />
          <IconButton label={dark ? '切換淺色' : '切換深色'} icon={dark ? Sun : Moon} onClick={() => setDark(!dark)} />
          {me && <Link href={to.battery} aria-label={`我的電池 ${me.batteries} 顆`} className="hidden min-h-11 items-center rounded-full px-3 text-brand-ink hover:bg-tint sm:flex"><Batteries amount={me.batteries} /></Link>}
          {me ? <Link href={to.me} aria-label="我的" className="rounded-full p-1"><Avatar person={me} size={38} /></Link> : <Button size="sm" onClick={() => askLogin()}>登入</Button>}
          <IconButton label="打開選單" icon={Menu} onClick={() => setMenu(true)} />
        </div>
        <UploadElsewhere />
      </header>
      {children}
      <MiniPlayer />
      <PlayerSheet />
      <nav aria-label="底部選單" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-[color-mix(in_oklab,var(--surface)_94%,transparent)] pb-[env(safe-area-inset-bottom)] backdrop-blur-lg lg:hidden">
        <div className="mx-auto flex max-w-xl items-stretch">
          <Tab href={to.home} icon={House}>首頁</Tab>
          <Tab href={to.rankings} icon={BarChart3}>排行榜</Tab>
          <button type="button" onClick={onLucky} className="relative grid flex-1 place-content-center justify-items-center text-[.8rem] font-bold text-brand-ink">
            <span className="-mt-7 mb-0.5 grid size-14 place-items-center rounded-full border-4 border-surface bg-gradient-to-br from-[color-mix(in_oklab,var(--brand)_70%,#ffb84d)] to-brand text-white shadow-[0_8px_20px_-6px_var(--glow)] active:scale-95 transition"><Sparkles className="size-7" aria-hidden /></span>召喚繁星
          </button>
          <Tab href={me ? to.notifications : undefined} onClick={() => askLogin('登入後就能收到留言回覆和獎勵通知。')} icon={Bell} badge={me?.unread}>通知</Tab>
          <Tab href={me ? to.me : undefined} onClick={() => askLogin()} icon={User}>我的</Tab>
        </div>
      </nav>
      <MainMenu open={menu} onClose={() => setMenu(false)} />
    </div>
  );
}

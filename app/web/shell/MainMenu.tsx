import { BarChart3, BatteryCharging, Bell, BookOpen, Boxes, Crown, Download, Heart, History, House, LogIn, LogOut, Mic, ScrollText, Settings, UploadCloud, Users, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { to } from '../core/links';
import { askLogin, logout } from '../core/login';
import { useMe } from '../core/query';
import { install } from '../install/banner';
import { SKINS } from '../skins/registry';
import { skin } from '../skins/runtime';
import { Avatar, Batteries, Button, Sheet } from '../ui';
import { toast } from '../ui/feedback';
import { Appearance } from './Appearance';

function MenuLink({ href, icon: Icon, children, badge, onGo }: { href: string; icon: LucideIcon; children: ReactNode; badge?: ReactNode; onGo: () => void }) {
  const [path] = useLocation();
  return <Link href={href} onClick={onGo} aria-current={path === href ? 'page' : undefined} className="flex min-h-12 items-center gap-3 rounded-2xl px-3 font-semibold hover:bg-tint aria-[current=page]:bg-tint aria-[current=page]:text-brand-ink"><Icon className="size-5 text-brand-ink" aria-hidden /><span className="flex-1">{children}</span>{badge}</Link>;
}

/** 全部頁面的選單，每一款介面共用。 */
export function MainMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useMe();
  const current = skin.use(state => state.id);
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
        <MenuLink href={to.settings} icon={Boxes} onGo={onClose} badge={<span className="text-sm font-medium text-muted">{SKINS.find(({ id }) => id === current)?.name}</span>}>介面設定</MenuLink>
        <MenuLink href={to.guide} icon={BookOpen} onGo={onClose}>使用教學</MenuLink>
        <MenuLink href={to.changelog} icon={ScrollText} onGo={onClose}>更新紀錄</MenuLink>
        <button type="button" onClick={() => { onClose(); void install(); }} className="flex min-h-12 items-center gap-3 rounded-2xl px-3 text-left font-semibold hover:bg-tint"><Download className="size-5 text-brand-ink" aria-hidden />安裝到手機桌面</button>
        <div className="mt-3 rounded-2xl bg-sunken p-4"><Appearance /></div>
        {me && <Button variant="ghost" icon={LogOut} className="mt-2" onClick={() => { onClose(); void logout().catch(toast.error); }}>登出</Button>}
      </nav>
    </Sheet>
  );
}

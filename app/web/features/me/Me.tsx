import { BadgeCheck, BadgeInfo, BatteryCharging, Boxes, ChevronRight, Heart, History, Hourglass, IdCard, LogOut, MonitorSmartphone, Pencil, UsersRound, type LucideIcon } from 'lucide-react';
import type { MouseEvent } from 'react';
import { Link } from 'wouter';
import type { Me as Member } from '../../../shared/types';
import { ROLE_NAMES } from '../../../shared/options';
import { formatBatteries } from '../../../shared/battery';
import { api } from '../../core/api';
import { to } from '../../core/links';
import { logout } from '../../core/login';
import { refreshAll, useMe } from '../../core/query';
import { useSkinName } from '../../skins/runtime';
import { Avatar, Button, ButtonLink, Card, Page } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { useAuthor } from '../credit/open';
import { LearningSummary } from '../history/LearningSummary';
import { MembersOnly } from './MembersOnly';
import { NumerologyGrid } from './NumerologyGrid';
import { useProfile } from './profile';

export default function Me() {
  const me = useMe();
  const profile = useProfile().data;
  const skinName = useSkinName(), author = useAuthor();
  return (
    <Page title="我的" hideTitle={Boolean(me)}>
      <MembersOnly reason="登入後，收聽進度、收藏和電池都在這裡">
        {me && (
          <div className="grid grid-cols-1 gap-4">
            <nav aria-label="設定" className="card overflow-hidden"><Row href={to.settings} icon={Boxes} value={skinName}>介面設定</Row></nav>
            <Identity me={me} motto={profile?.values.motto || ''} />
            <nav aria-label="我的功能" className="card grid divide-y divide-line overflow-hidden">
              <Row href={to.battery} icon={BatteryCharging} value={`${formatBatteries(me.batteries)} 顆`}>我的電池</Row>
              <Row href={to.history} icon={History}>收聽紀錄</Row>
              <Row href={to.favorites} icon={Heart}>我的收藏</Row>
              <Row href={to.card} icon={IdCard}>學習卡</Row>
              <Row href={to.team} icon={UsersRound}>我的組織</Row>
            </nav>
            <LearningSummary />
            {profile?.values.birthday && <Card title="生日命數"><NumerologyGrid birthday={profile.values.birthday} /></Card>}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" icon={LogOut} className="flex-1 whitespace-nowrap" onClick={() => void logout().catch(toast.error)}>登出</Button>
              <Button variant="ghost" icon={MonitorSmartphone} className="flex-1 whitespace-nowrap" onClick={() => void logoutEverywhere()}>登出所有裝置</Button>
            </div>
          </div>
        )}
      </MembersOnly>
      <nav aria-label="關於" className="card mt-4 overflow-hidden"><Row onClick={author.open} icon={BadgeInfo} value="杜杜龍">App 作者資訊</Row></nav>
      {author.screen}
    </Page>
  );
}

async function logoutEverywhere() {
  if (!await confirm({ title: '登出所有裝置？', confirm: '全部登出', body: '手機、平板、電腦都會登出，要重新用 Google 登入。' })) return;
  try {
    await api.delete('/api/session/all');
    await refreshAll();
    toast.ok('所有裝置都登出了');
  } catch (error) { toast.error(error); }
}

function Identity({ me, motto }: { me: Member; motto: string }) {
  const waiting = me.rankStatus === 'pending' && me.claimedRank !== '無';
  return (
    <section className="card relative overflow-clip p-5">
      <span aria-hidden className="absolute inset-x-0 top-0 h-20 bg-gradient-to-br from-[color-mix(in_oklab,var(--brand)_75%,#101532)] to-[#101532]" />
      <div className="relative flex items-end gap-4 pt-4">
        <Avatar person={me} size={92} className="border-4 border-surface" />
        <div className="ml-auto"><ButtonLink href={to.editProfile} size="sm" variant="outline" icon={Pencil}>編輯資料</ButtonLink></div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-2xl font-bold">{me.name}</h2>
        {me.role !== 'member' && <span className="rounded-full bg-tint px-3 py-0.5 text-sm font-semibold text-brand-ink">{ROLE_NAMES[me.role]}</span>}
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 font-medium text-muted">
        {waiting
          ? <><Hourglass className="size-5 text-star" aria-hidden />{me.claimedRank}・審核中</>
          : me.rank !== '無' ? <><BadgeCheck className="size-5 text-good" aria-hidden />{me.rank}</> : '還沒有獎銜'}
      </p>
      {motto && <blockquote className="mt-4 whitespace-pre-line border-l-4 border-brand pl-4 text-lg">{motto}</blockquote>}
    </section>
  );
}

/** 一列。去別頁的給 href，在這一頁做事的給 onClick。 */
function Row({ icon: Icon, value, children, ...go }: { icon: LucideIcon; value?: string; children: string } & ({ href: string } | { onClick: (event: MouseEvent<HTMLElement>) => void })) {
  const look = 'flex min-h-14 w-full items-center gap-3 px-4 text-left font-semibold transition hover:bg-tint';
  const inside = <>
    <Icon className="size-6 text-brand-ink" aria-hidden /><span className="min-w-0 flex-1">{children}</span>
    {value && <span className="tabular-nums text-brand-ink">{value}</span>}<ChevronRight className="size-5 text-muted" aria-hidden />
  </>;
  return 'href' in go ? <Link href={go.href} className={look}>{inside}</Link> : <button type="button" onClick={go.onClick} className={look}>{inside}</button>;
}

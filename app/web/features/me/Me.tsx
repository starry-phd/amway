import { BadgeCheck, BadgeInfo, BatteryCharging, Bookmark, BookOpen, Boxes, ChevronRight, Crown, Download, History, Hourglass, IdCard, LogIn, LogOut, MessageCircleQuestion, Mic, MonitorSmartphone, Pencil, ScrollText, Settings, UploadCloud, UsersRound, type LucideIcon } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import { Link } from 'wouter';
import type { Me as Member } from '../../../shared/types';
import { ROLE_NAMES } from '../../../shared/options';
import { WAYS, WAY_NAMES, type Way } from '../../../shared/logins';
import { formatBatteries } from '../../../shared/battery';
import { api } from '../../core/api';
import { to } from '../../core/links';
import { GoogleButton, HGLOBAL_NOTE, MergeHere, askLogin, logout, useWay } from '../../core/login';
import { refreshAll, useSession } from '../../core/query';
import { install } from '../../install/dialog';
import { Appearance } from '../../shell/Appearance';
import { useSkinName } from '../../skins/runtime';
import { Avatar, Button, ButtonLink, Card, Page, Spinner } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { WayLogo } from '../../ui/logos';
import { useAuthor } from '../credit/open';
import { LearningSummary } from '../history/LearningSummary';
import { NumerologyGrid } from './NumerologyGrid';
import { useProfile } from './profile';

/**
 * 「我的」就是主選單：底部選單上沒有的頁面和功能全部在這裡，訪客也打得開。
 * 沒有上方工具列（擁有者 2026-12-24 指定永遠移除），所以新增頁面時，一定要在這裡放一列，不然找不到。
 */
export default function Me() {
  const session = useSession(), me = session.data?.me;
  const profile = useProfile().data;
  const skinName = useSkinName(), author = useAuthor();
  return (
    <Page title="我的" hideTitle>
      <div className="grid grid-cols-1 gap-4">
        <nav aria-label="設定" className="card overflow-hidden"><Row href={to.settings} icon={Boxes} value={skinName}>介面設定</Row></nav>
        {session.isPending ? <Spinner /> : me ? <Identity me={me} motto={profile?.values.motto || ''} /> : (
          <section aria-label="登入" className="card grid gap-3 p-5 text-center">
            <p className="font-semibold">登入後，收聽進度、收藏和電池都在這裡</p>
            <Button block size="lg" icon={LogIn} onClick={() => askLogin()}>登入會員</Button>
          </section>
        )}
        <nav aria-label="主選單" className="card grid divide-y divide-line overflow-hidden">
          <Row href={to.ask} icon={MessageCircleQuestion}>問 AI 講師</Row>
          {me && <>
            <Row href={to.battery} icon={BatteryCharging} value={`${formatBatteries(me.batteries)} 顆`}>我的電池</Row>
            <Row href={to.history} icon={History}>收聽紀錄</Row>
            <Row href={to.favorites} icon={Bookmark}>我的收藏</Row>
            <Row href={to.card} icon={IdCard}>學習卡</Row>
            <Row href={to.team} icon={UsersRound}>我的組織</Row>
          </>}
          <Row href={to.speakers} icon={Mic}>講師</Row>
          <Row href={to.crowns} icon={Crown}>臺灣皇冠大使</Row>
          {me?.canUpload && <Row href={to.studio} icon={UploadCloud}>音檔管理</Row>}
          {me && me.role !== 'member' && <Row href={to.manage} icon={Settings}>後台管理</Row>}
        </nav>
        <Card title="顏色與字級"><Appearance /></Card>
        {me && <LearningSummary />}
        {me && profile?.values.birthday && <Card title="生日命數"><NumerologyGrid birthday={profile.values.birthday} /></Card>}
        {me && <LoginWays mine={me.logins} open={session.data!.loginWays} />}
        {me && <div className="flex flex-wrap gap-2">
          <Button variant="outline" icon={LogOut} className="flex-1 whitespace-nowrap" onClick={() => void logout().catch(toast.error)}>登出</Button>
          <Button variant="ghost" icon={MonitorSmartphone} className="flex-1 whitespace-nowrap" onClick={() => void logoutEverywhere()}>登出所有裝置</Button>
        </div>}
        <nav aria-label="關於" className="card grid divide-y divide-line overflow-hidden">
          <Row href={to.guide} icon={BookOpen}>使用教學</Row>
          <Row href={to.changelog} icon={ScrollText}>更新紀錄</Row>
          <Row onClick={() => void install()} icon={Download}>安裝到手機桌面</Row>
          <Row onClick={author.open} icon={BadgeInfo} value="杜杜龍">App 作者資訊</Row>
        </nav>
      </div>
      {author.screen}
    </Page>
  );
}

/** 一位會員可以連結每一種登入方式，之後用哪一種登入都是同一個帳號、同一份紀錄。Google 的按鈕直接在這裡打開，不另外開視窗。 */
function LoginWays({ mine, open }: { mine: Way[]; open: Way[] }) {
  const { busy, go } = useWay(true);
  const [google, setGoogle] = useState(false);
  return (
    <Card title="登入方式" hint="連結以後，用哪一種登入都是同一個帳號，收聽紀錄、收藏和電池都一樣。如果那個登入方式已經是你的另一個帳號，會問你要不要合併成一個。">
      <MergeHere />
      <ul className="grid divide-y divide-line">
        {WAYS.filter(way => mine.includes(way) || open.includes(way)).map(way => <li key={way} className="py-2.5 first:pt-0 last:pb-0">
          <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
            <WayLogo way={way} className="size-6 shrink-0 text-brand-ink" />
            <span className="flex-[1_0_auto] font-semibold">{WAY_NAMES[way]}</span>
            {mine.includes(way) ? <span className="flex items-center gap-1.5 font-semibold text-good"><BadgeCheck className="size-5" aria-hidden />已連結</span>
              : <Button size="sm" variant="outline" aria-label={`連結 ${WAY_NAMES[way]}`} aria-expanded={way === 'google' ? google : undefined} disabled={Boolean(busy)} busy={busy === way} onClick={() => way === 'google' ? setGoogle(!google) : void go(way)}>連結</Button>}
          </div>
          {way === 'google' && google && !mine.includes(way) && <div className="pt-2"><GoogleButton link onDone={() => setGoogle(false)} /></div>}
          {way === 'hglobal' && !mine.includes(way) && <p className="mt-1 break-keep text-sm text-muted">{HGLOBAL_NOTE}</p>}
        </li>)}
      </ul>
    </Card>
  );
}

async function logoutEverywhere() {
  if (!await confirm({ title: '登出所有裝置？', confirm: '全部登出', body: '手機、平板、電腦都會登出，要重新登入。' })) return;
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
      <div className="relative flex flex-wrap items-end gap-4 pt-4">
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
    <Icon className="size-6 shrink-0 text-brand-ink" aria-hidden />{/* 字放很大又放不下時，右邊的字換到下一行，不會把名稱擠成一個字一行 */}
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3"><span className="flex-[1_0_auto] max-w-full">{children}</span>{value && <span className="tabular-nums text-brand-ink">{value}</span>}</span>
    <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
  </>;
  return 'href' in go ? <Link href={go.href} className={look}>{inside}</Link> : <button type="button" onClick={go.onClick} className={look}>{inside}</button>;
}

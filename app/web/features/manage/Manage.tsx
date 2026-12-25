import { AppWindow, BadgeCheck, BatteryCharging, ChartColumn, ChevronLeft, ChevronRight, FileText, Hash, LayoutDashboard, Lock, MessageCircleQuestion, Network, ScrollText, Sparkles, Tags, Users, type LucideIcon } from 'lucide-react';
import { lazy, Suspense, type ComponentType } from 'react';
import { Link, useParams } from 'wouter';
import { to } from '../../core/links';
import { useMe } from '../../core/query';
import { ButtonLink, Empty, Page, Spinner, cx } from '../../ui';
import { MembersOnly } from '../me/MembersOnly';
import { Categories } from './Categories';
import { useOverview } from './data';
import { Keywords } from './Keywords';
import { Logs } from './Logs';
import { Members } from './Members';
import { Overview } from './Overview';
import { Ranks } from './Ranks';
import { Reports } from './Reports';

/** staff 是審核員也看得到的，其他只有超級管理員。伺服器另外會再檢查一次權限。 */
type Section = { id: string; label: string; icon: LucideIcon; staff?: boolean; view: ComponentType };
const SECTIONS: Section[] = [
  { id: 'overview', label: '總覽', icon: LayoutDashboard, staff: true, view: Overview },
  { id: 'ranks', label: '獎銜審核', icon: BadgeCheck, staff: true, view: Ranks },
  { id: 'members', label: '會員', icon: Users, staff: true, view: Members },
  { id: 'uplines', label: '上手名單', icon: Network, staff: true, view: lazy(() => import('../team/UplinesAdmin')) },
  { id: 'batteries', label: '電池規則', icon: BatteryCharging, staff: true, view: lazy(() => import('../battery/BatteryAdmin')) },
  { id: 'categories', label: '分類', icon: Tags, view: Categories },
  { id: 'keywords', label: '關鍵字', icon: Hash, view: Keywords },
  { id: 'transcripts', label: '逐字稿', icon: FileText, view: lazy(() => import('../transcript/TranscriptAdmin')) },
  { id: 'ask', label: '問 AI 次數與電池', icon: MessageCircleQuestion, view: lazy(() => import('../ai/admin/Limits')) },
  { id: 'ai', label: 'AI 問答與簡介', icon: Sparkles, view: lazy(() => import('../ai/AiAdmin')) },
  { id: 'apps', label: '其他 App', icon: AppWindow, view: lazy(() => import('../access/AppAccessAdmin')) },
  { id: 'reports', label: '資料中心', icon: ChartColumn, view: Reports },
  { id: 'logs', label: '操作紀錄', icon: ScrollText, view: Logs }
];
const href = (id: string) => id === 'overview' ? to.manage : to.manageAt(id);

function Menu({ sections, current }: { sections: Section[]; current: string }) {
  const pending = useOverview().data?.pendingRanks || 0;
  return (
    <nav aria-label="後台" className="card grid content-start self-start overflow-hidden max-lg:divide-y max-lg:divide-line lg:sticky lg:top-4 lg:p-2">
      {sections.map(({ id, label, icon: Icon }) => (
        <Link key={id} href={href(id)} aria-current={id === current ? 'page' : undefined} className={cx('flex min-h-14 items-center gap-3 px-4 font-semibold transition hover:bg-tint lg:min-h-11 lg:rounded-full', id === current && 'lg:bg-tint lg:text-brand-ink', id === 'overview' && 'max-lg:hidden')}>
          <Icon className="size-6 shrink-0 text-brand-ink lg:size-5" aria-hidden /><span className="flex-1">{label}</span>
          {id === 'ranks' && pending > 0 && <span className="grid min-w-6 place-items-center rounded-full bg-brand px-1.5 text-sm text-white tabular-nums">{pending}</span>}
          <ChevronRight className="size-5 text-muted lg:hidden" aria-hidden />
        </Link>
      ))}
    </nav>
  );
}

function Desk({ id }: { id: string }) {
  const role = useMe()?.role;
  const sections = SECTIONS.filter(section => role === 'owner' || role === 'auditor' && section.staff);
  const section = sections.find(item => item.id === id);
  if (!sections.length) return <Empty icon={Lock} title="這裡是管理員的地方" action={<ButtonLink href={to.home}>回首頁</ButtonLink>} />;
  const home = id === 'overview';
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-6">
      {/* 手機：首頁先看總覽，再列出其他區塊；進到區塊後只留返回 */}
      <div className={cx('max-lg:order-2', !home && 'max-lg:hidden')}><Menu sections={sections} current={id} /></div>
      <div className="min-w-0">
        {section ? <Suspense key={id} fallback={<Spinner />}><section.view /></Suspense> : <Empty icon={Lock} title="找不到這個區塊" action={<ButtonLink href={to.manage}>回後台</ButtonLink>} />}
      </div>
    </div>
  );
}

export default function Manage() {
  const { section = 'overview' } = useParams<{ section?: string }>();
  const label = section !== 'overview' && SECTIONS.find(item => item.id === section)?.label;
  const back = section !== 'overview' && <Link href={to.manage} className="inline-flex min-h-11 items-center gap-1 rounded-full bg-tint pl-3 pr-4 font-semibold text-brand-ink lg:hidden"><ChevronLeft className="size-5" aria-hidden />後台</Link>;
  return <Page wide title={label || '後台管理'} actions={back}><MembersOnly reason="登入後才能使用後台"><Desk id={section} /></MembersOnly></Page>;
}

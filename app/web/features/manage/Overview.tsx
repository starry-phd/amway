import { AudioLines, BadgeCheck, CheckCheck, ChevronRight, CircleAlert, FileText, Headphones, MessageCircle, Users, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'wouter';
import type { Backup } from '../../../shared/manage';
import { DAY, relativeTime } from '../../../shared/time';
import { to } from '../../core/links';
import { useMe } from '../../core/query';
import { Card, ErrorNote, Skeleton } from '../../ui';
import { useOverview } from './data';

const Figure = ({ icon: Icon, label, value, note }: { icon: LucideIcon; label: string; value: ReactNode; note: string }) => (
  <div className="card grid gap-0.5 p-4"><span className="flex items-center gap-2 font-semibold text-muted"><Icon className="size-5 text-brand-ink" aria-hidden />{label}</span><b className="text-3xl font-extrabold tabular-nums">{value}</b><span className="text-sm text-muted">{note}</span></div>
);
const Todo = ({ icon: Icon, href, children }: { icon: LucideIcon; href: string; children: ReactNode }) => (
  <Link href={href} className="flex min-h-14 items-center gap-3 font-semibold transition hover:text-brand-ink"><Icon className="size-6 text-brand-ink" aria-hidden /><span className="flex-1">{children}</span><ChevronRight className="size-5 text-muted" aria-hidden /></Link>
);

function BackupNote({ backup }: { backup: Backup | null }) {
  if (backup?.full) return <div role="alert" className="card flex gap-3 border-bad p-4"><CircleAlert className="size-6 shrink-0 text-bad" aria-hidden /><p className="font-semibold">備份空間快到免費額度了，新的錄音暫停備份。要繼續備份會開始收費（每多 1 GB 每月約 0.015 美元），請聯絡開發者決定。</p></div>;
  if (!backup) return <p className="text-sm text-muted">還沒有備份紀錄</p>;
  if (Date.now() - backup.at > DAY) return <p className="text-sm font-semibold text-bad">備份超過一天沒有執行</p>;
  return <p className="text-sm text-muted">{backup.left ? `還有 ${backup.left} 個檔案等待備份` : '錄音備份完成'}（{relativeTime(backup.at)}檢查）</p>;
}

export function Overview() {
  const owner = useMe()?.role === 'owner';
  const { data, error, refetch } = useOverview();
  if (error) return <ErrorNote error={error} onRetry={refetch} />;
  if (!data) return <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-32" />)}</div>;
  const { transcripts, backup } = data;
  const failed = owner ? transcripts.failed : 0;
  const waiting = owner ? transcripts.waiting : 0;
  return (
    <div className="grid grid-cols-1 gap-4">
      {backup?.full && <BackupNote backup={backup} />}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Figure icon={Users} label="會員" value={data.members} note={`近 30 天加入 ${data.newcomers} 位`} />
        <Figure icon={Headphones} label="本週有聽" value={data.active} note={`一共 ${data.weekHours} 小時`} />
        <Figure icon={AudioLines} label="錄音" value={data.tracks} note={`一共 ${data.hours} 小時`} />
        <Figure icon={MessageCircle} label="本週心得" value={data.weekComments} note={`逐字稿完成 ${transcripts.ready} 場`} />
      </div>
      <Card title="待辦事項">
        {data.pendingRanks || failed || waiting ? <div className="grid divide-y divide-line">
          {data.pendingRanks > 0 && <Todo icon={BadgeCheck} href={to.manageAt('ranks')}>{data.pendingRanks} 位會員等待獎銜審核</Todo>}
          {waiting > 0 && <Todo icon={FileText} href={to.manageAt('transcripts')}>{waiting} 場錄音還沒轉錄逐字稿</Todo>}
          {failed > 0 && <Todo icon={FileText} href={to.manageAt('transcripts')}>{failed} 場逐字稿沒有成功</Todo>}
        </div> : <p className="flex items-center gap-2 text-muted"><CheckCheck className="size-5 text-good" aria-hidden />都處理完了</p>}
        {transcripts.working > 0 && <p className="mt-2 text-sm text-muted">{transcripts.working} 場逐字稿正在處理</p>}
      </Card>
      {backup !== undefined && !backup?.full && <BackupNote backup={backup} />}
    </div>
  );
}

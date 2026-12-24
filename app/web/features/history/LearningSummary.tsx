import { Flame, Headphones, Trophy, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { LearningSummary as Summary } from '../../../shared/listening';
import { DAY, taiwanDay } from '../../../shared/time';
import { to } from '../../core/links';
import { ButtonLink, Card, Chip, Empty, ErrorNote, Skeleton, cx } from '../../ui';
import { spent, useLearning, weekday } from './learning';

const Stat = ({ icon: Icon, label, value, unit }: { icon: LucideIcon; label: string; value: ReactNode; unit: string }) => (
  <div className="grid justify-items-center gap-0.5 rounded-2xl bg-sunken px-1 py-3 text-center">
    <Icon className="size-6 text-brand-ink" aria-hidden />
    <span><b className="text-2xl font-extrabold">{value}</b><span className="stat-unit ml-1 text-sm">{unit}</span></span>
    <span className="text-sm text-muted">{label}</span>
  </div>
);

function Week({ week }: { week: Summary['week'] }) {
  const most = Math.max(...week);
  return (
    <figure>
      <figcaption className="mb-2 flex justify-between font-semibold"><span>最近七天</span><span className="text-muted">{spent(week.reduce((total, seconds) => total + seconds, 0))}</span></figcaption>
      <ol className="flex h-28 items-end gap-1.5">
        {week.map((seconds, i) => {
          const day = taiwanDay(Date.now() - (6 - i) * DAY);
          const today = i === 6;
          return (
            <li key={day} tabIndex={0} aria-label={`${today ? '今天' : `週${weekday(day)}`}聽了 ${spent(seconds)}`} className="group relative grid h-full flex-1 grid-rows-[1fr_auto] justify-items-center gap-1 outline-none">
              <span className="pointer-events-none absolute -top-2 z-10 hidden whitespace-nowrap rounded-full bg-ink px-2.5 py-0.5 text-sm text-page group-hover:block group-focus:block">{spent(seconds)}</span>
              <span className="flex h-full w-full max-w-6 items-end" aria-hidden><span className={cx('w-full rounded-t', seconds ? 'bg-brand' : 'bg-line')} style={{ height: seconds ? `${Math.max(8, seconds / most * 100)}%` : 4 }} /></span>
              <span className={cx('text-sm', today ? 'font-bold' : 'text-muted')} aria-hidden>{today ? '今天' : weekday(day)}</span>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

/** 我的學習摘要（放在「我的」頁）。 */
export function LearningSummary() {
  const { data, error, refetch } = useLearning();
  if (error) return <ErrorNote error={error} onRetry={() => void refetch()} />;
  if (!data) return <Skeleton className="h-96" />;
  const { summary } = data;
  if (!data.entries.length) return <Card title="我的學習"><Empty icon={Headphones} title="還沒開始聽" action={<ButtonLink href={to.home}>去挑一場來聽</ButtonLink>}>聽過的錄音、時數和連續天數都會記在這裡。</Empty></Card>;
  return (
    <Card title="我的學習">
      <div className="grid gap-5">
        <div className="grid grid-cols-3 gap-2">
          <Stat icon={Trophy} label="聽完" value={summary.completed} unit="場" />
          <Stat icon={Headphones} label="總共聽了" value={summary.seconds >= 3600 ? Math.round(summary.seconds / 360) / 10 : Math.round(summary.seconds / 60)} unit={summary.seconds >= 3600 ? '小時' : '分鐘'} />
          <Stat icon={Flame} label="連續" value={summary.streak} unit="天" />
        </div>
        {summary.week.some(Boolean) && <Week week={summary.week} />}
        {summary.topCategories.length > 0 && <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">最常聽</span>{summary.topCategories.map(({ name, count }) => <Chip key={name}>{name}　{count} 場</Chip>)}</div>}
      </div>
    </Card>
  );
}

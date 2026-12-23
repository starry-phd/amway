import { ArrowUpRight, AtSign, CirclePlay, Facebook, FileDown, Instagram, Link2, Music2, Presentation, Youtube, type LucideIcon } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { Link } from 'wouter';
import type { LinkItem, Track, TrackDetail } from '../../../shared/types';
import { to } from '../../core/links';
import { useTracks } from '../../core/query';
import { Avatar, Card, Cover } from '../../ui';
import { homeLink } from '../home/filters';
import { seriesOf } from './series';

const SOCIALS: Record<string, LucideIcon> = { IG: Instagram, FB: Facebook, Youtube, 'Threads(脆)': AtSign, 抖音: Music2 };

/** 影片、簡報、檔案、社群。 */
export function Links({ track }: { track: TrackDetail }) {
  const groups: [LucideIcon, string, LinkItem[]][] = [
    [CirclePlay, '影片', track.videos], [Presentation, '簡報', track.slides], [FileDown, '檔案', track.files],
    ...track.socials.map((item): [LucideIcon, string, LinkItem[]] => [SOCIALS[item.platform] || Link2, item.platform === '自訂文字' ? '連結' : item.platform, [item]])
  ];
  const items = groups.flatMap(([Icon, kind, links]) => links.filter(link => /^(https?:\/\/|\/)/i.test(link.url)).map(link => ({ ...link, Icon, kind })));
  if (!items.length) return null;
  return (
    <Card title="相關連結">
      <ul className="-mx-2 -my-1 grid grid-cols-1">
        {items.map(({ Icon, kind, name, url }, i) => (
          <li key={i}><a href={url} target="_blank" rel="noopener noreferrer" className="flex min-h-14 items-center gap-3 rounded-2xl px-2 transition hover:bg-tint">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-tint text-brand-ink"><Icon className="size-5" aria-hidden /></span>
            <span className="min-w-0 flex-1"><b className="line-clamp-2 break-words font-semibold">{name || kind}</b>{name && name !== kind && <span className="block text-sm text-muted">{kind}</span>}</span>
            <ArrowUpRight className="size-5 shrink-0 text-muted" aria-label="另開新視窗" />
          </a></li>
        ))}
      </ul>
    </Card>
  );
}

const Episode = ({ track, label }: { track: Track; label: string }) => (
  <li><Link href={to.track(track.id)} className="flex items-center gap-3 rounded-2xl p-2 transition hover:bg-tint">
    <Cover track={track} className="w-16! shrink-0 rounded-xl" />
    <span className="min-w-0"><span className="block text-sm font-semibold text-brand-ink">{label}</span><b className="line-clamp-2 leading-snug">{track.title}</b><span className="block truncate text-sm text-muted">{track.speakers.join('、')}</span></span>
  </Link></li>
);

/** 同系列的上一集與下一集。 */
export function Series({ track }: { track: TrackDetail }) {
  const { data } = useTracks();
  const list = useMemo(() => seriesOf(data || [], track), [data, track]);
  const at = list.findIndex(item => item.id === track.id);
  if (at < 0 || list.length < 2) return null;
  return (
    <Card title={<>{track.series}<span className="ml-2 whitespace-nowrap text-base font-medium text-muted">第 {at + 1} 場，共 {list.length} 場</span></>}>
      <ul className="-mx-2 grid grid-cols-1 gap-1">
        {list[at - 1] && <Episode track={list[at - 1]} label="上一場" />}
        {list[at + 1] && <Episode track={list[at + 1]} label="下一場" />}
      </ul>
      <Link href={homeLink({ series: track.series })} className="mt-1 inline-flex min-h-11 items-center font-semibold text-brand-ink">看整個系列</Link>
    </Card>
  );
}

/** 日期、開放對象、上傳者。 */
export function About({ track }: { track: TrackDetail }) {
  const day = (date: string) => date.replaceAll('-', '/');
  const rows: [string, ReactNode][] = [
    ['演講日期', day(track.speechDate)], ['上架日期', day(track.uploadDate)], ['系列', [track.series, track.seriesOrder].filter(Boolean).join('　')],
    ['開放對象', track.requiredRank === '無' ? '' : `${track.requiredRank}以上`],
    ['上傳者', track.uploader && <span className="inline-flex items-center gap-2"><Avatar person={track.uploader} size={32} />{track.uploader.name}</span>]
  ];
  const filled = rows.filter(([, value]) => value);
  if (!filled.length) return null;
  return (
    <Card title="關於這場錄音">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-5 gap-y-2.5">
        {filled.map(([label, value]) => <div key={label} className="contents"><dt className="text-muted">{label}</dt><dd className="break-words font-semibold">{value}</dd></div>)}
      </dl>
    </Card>
  );
}

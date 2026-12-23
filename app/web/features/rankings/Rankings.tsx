import { useQuery } from '@tanstack/react-query';
import { ChartNoAxesColumn } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import type { PeopleStats, RankingsPage, RankPeriod, Tally } from '../../../shared/members';
import type { Me, Track } from '../../../shared/types';
import { relativeTime } from '../../../shared/time';
import { api, url } from '../../core/api';
import { useMe, useTracks } from '../../core/query';
import { Avatar, Button, Card, Chip, Cover, Empty, ErrorNote, Page, ScrollRow, Select, Spinner, Tabs, cx } from '../../ui';
import { part } from '../../skins/runtime';
import { SearchBox } from '../shared/SearchBox';
import { useQueryParams } from '../shared/urlState';
import { metricsOf, placeOf, rowsFor, tally, type Board, type Row } from './boards';

const BOARDS: { value: Board; label: string }[] = [{ value: 'tracks', label: '錄音' }, { value: 'speakers', label: '講師' }, { value: 'members', label: '會員' }, { value: 'stats', label: '統計' }];
const PERIODS: { value: RankPeriod; label: string }[] = [{ value: 'all', label: '全部時間' }, { value: 'month', label: '這個月' }, { value: 'week', label: '這週' }];
const PAGE = 20;

export default function Rankings() {
  const me = useMe();
  const [params, setParams] = useQueryParams();
  const board = BOARDS.find(({ value }) => value === params.get('board'))?.value || 'tracks';
  const period = PERIODS.find(({ value }) => value === params.get('period'))?.value || 'all';
  const metrics = metricsOf(board, period);
  const metric = metrics.find(({ key }) => key === params.get('by')) || metrics[0];
  const go = (change: Record<string, string>) => setParams(new URLSearchParams(Object.entries({ board, period, by: metric?.key || '', ...change }).filter(([, value]) => value)));

  const tracks = useTracks();
  const scores = useQuery({ queryKey: ['rankings', period, me?.id], queryFn: () => api.get<RankingsPage>(url`/api/rankings?period=${period}`), enabled: board !== 'stats' });
  const rows = useMemo(() => scores.data && tracks.data && metric ? rowsFor(board, metric.key, scores.data, tracks.data) : null, [scores.data, tracks.data, board, metric]);
  const error = scores.error || tracks.error;

  return (
    <Page title="排行榜" actions={board === 'stats' ? <span className="h-11" /> : (
      <Select aria-label="期間" className="min-h-11! rounded-full! font-semibold" value={period} onChange={event => go({ period: event.target.value })}>{PERIODS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</Select>
    )}>
      <Tabs label="排行榜類別" value={board} onChange={value => go({ board: value, by: '' })} options={BOARDS} />
      {board === 'stats' ? <Stats tracks={tracks.data} member={Boolean(me)} /> : (
        <>
          <ScrollRow role="group" label="排名依據" className="-mx-4 my-3 sm:-mx-6" row="gap-2 px-4 sm:px-6">{metrics.map(({ key, label }) => <Chip key={key} active={key === metric.key} className="min-h-11 px-4!" onClick={() => go({ by: key })}>{label}</Chip>)}</ScrollRow>
          {rows ? <List key={`${board}${period}${metric.key}`} rows={rows} me={me} members={board === 'members'} at={scores.data!.at} /> : error ? <ErrorNote error={error} onRetry={() => { void scores.refetch(); void tracks.refetch(); }} /> : <Spinner />}
        </>
      )}
    </Page>
  );
}

/** 前三名的頒獎台。平面版沒有，直接看清單。 */
const Podium = part('Podium', () => null);

function List({ rows, me, members, at }: { rows: Row[]; me: Me | null; members: boolean; at: number }) {
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(PAGE);
  const found = q ? rows.filter(({ name }) => name.toLowerCase().includes(q.toLowerCase())) : rows;
  const mine = members && me ? rows.find(({ id }) => id === me.id) : undefined;
  return (
    <>
      {members && me && rows.length > 0 && <div className="mb-3 flex"><SearchBox value={q} onSearch={setQ} label="用名字找會員" /></div>}
      {mine && !q && <p className="mb-3 rounded-2xl bg-tint px-4 py-3 font-semibold text-brand-ink">你目前第 {placeOf(rows, mine)} 名・{mine.label}</p>}
      {!q && rows.length > 2 && <Podium rows={rows} />}
      {found.length ? (
        <ol className="card divide-y divide-line overflow-hidden">{found.slice(0, shown).map(row => <RankRow key={row.id} row={row} place={placeOf(rows, row)} top={rows[0].value} mine={row.id === mine?.id} />)}</ol>
      ) : <Empty icon={ChartNoAxesColumn} title={q ? '沒有這個名字的會員' : '這段時間還沒有紀錄'} />}
      {found.length > shown && <Button block variant="soft" className="mt-3" onClick={() => setShown(shown + PAGE)}>再看 {Math.min(PAGE, found.length - shown)} 名</Button>}
      <p className="mt-4 text-center text-sm text-muted">{relativeTime(at)}更新</p>
    </>
  );
}

function RankRow({ row: { name, note, label, value, href, person, photo }, place, top, mine }: { row: Row; place: number; top: number; mine: boolean }) {
  const content = (
    <>
      <span className={cx('w-8 shrink-0 text-center text-lg font-bold tabular-nums', place <= 3 ? 'text-star' : 'text-muted')} aria-label={`第 ${place} 名`}>{place}</span>
      {person ? <Avatar person={person} size={48} /> : photo && <Cover track={photo} className="size-12! shrink-0 rounded-xl text-lg!" />}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-3"><b className="min-w-0 flex-1 truncate font-semibold">{name}</b><span className="shrink-0 font-semibold tabular-nums">{label}</span></span>
        {note && <span className="block truncate text-sm text-muted">{note}</span>}
        <Bar share={value / top} />
      </span>
    </>
  );
  const look = cx('flex items-center gap-3 px-3 py-3 transition', mine && 'bg-tint');
  return <li>{href ? <Link href={href} className={cx(look, 'hover:bg-tint')}>{content}</Link> : <div className={look}>{content}</div>}</li>;
}

const Bar = ({ share }: { share: number }) => <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-sunken"><span className="block h-full rounded-full bg-brand" style={{ width: `${Math.max(2, share * 100)}%` }} /></span>;

// ── 統計 ────────────────────────────────────────────────────────────────────

function Stats({ tracks, member }: { tracks?: Track[]; member: boolean }) {
  const people = useQuery({ queryKey: ['rankings', 'people'], queryFn: () => api.get<PeopleStats>('/api/rankings/people'), enabled: member });
  const groups = useMemo(() => tracks && [
    { title: '錄音分類', unit: '場', items: tally(tracks.flatMap(track => track.categories)) },
    { title: '熱門關鍵字', unit: '場', items: tally(tracks.flatMap(track => track.keywords)) },
    { title: '講師獎銜', unit: '場', items: tally(tracks.map(track => track.speakerRank)) }
  ], [tracks]);
  if (!groups) return <Spinner />;
  return (
    <div className="mt-4 grid gap-4 sm:grid-cols-2 sm:items-start">
      {groups.filter(({ items }) => items.length).map(group => <StatCard key={group.title} {...group} />)}
      {people.data?.groups.map(group => <StatCard key={group.title} title={`會員${group.title}`} unit="人" items={group.items} />)}
      {people.error && <ErrorNote error={people.error} onRetry={people.refetch} />}
    </div>
  );
}

function StatCard({ title, items, unit }: { title: ReactNode; items: Tally[]; unit: string }) {
  const [all, setAll] = useState(false);
  const top = Math.max(...items.map(({ count }) => count));
  return (
    <Card title={title}>
      <ul className="grid gap-3">{(all ? items : items.slice(0, 8)).map(({ name, count }) => (
        <li key={name}><span className="flex items-baseline gap-3"><span className="min-w-0 flex-1 truncate font-medium">{name}</span><span className="tabular-nums text-muted">{count.toLocaleString()} {unit}</span></span><Bar share={count / top} /></li>
      ))}</ul>
      {items.length > 8 && <Button size="sm" variant="ghost" className="mt-3" onClick={() => setAll(!all)}>{all ? '收起來' : `看全部 ${items.length} 項`}</Button>}
    </Card>
  );
}

import { CircleCheck, EllipsisVertical, FileAudio, Headphones, ImageDown, Lock, Pause, Play, RotateCcw, SearchX, Smartphone, SquareArrowOutUpRight, Trash2, type LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import { COMPLETE_HEARD, COMPLETE_POSITION, type HistoryEntry } from '../../../shared/listening';
import { clock, relativeTime } from '../../../shared/time';
import type { Track } from '../../../shared/types';
import { api, url } from '../../core/api';
import { to } from '../../core/links';
import { patchTrack, queryClient, useMe, useTracks } from '../../core/query';
import { play, player, toggle, usePlaylist } from '../../player/engine';
import { canSaveOffline, offline } from '../../player/offline';
import { askRemoveOffline, megabytes, OFFLINE_HELP } from '../../player/SaveOffline';
import { Button, ButtonLink, Cover, Empty, ErrorNote, IconButton, Page, Sheet, Skeleton, Stars, Tabs, cx, Tip } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { MembersOnly } from '../me/MembersOnly';
import { SearchBox } from '../shared/SearchBox';
import { afterSheet } from '../shared/urlState';
import { dayLabel, spent, useLearning } from './learning';

type Filter = 'all' | 'half' | 'done' | 'saved';
type Row = { id: string; title: string; speakers: string[]; cover: string; thumb: string; at: number; entry?: HistoryEntry; size?: number; track?: Track };

/** 已經播到結尾，但中間跳過太多：告訴他還要再聽多久才算聽完。 */
const missing = ({ completed, heard, duration, position }: HistoryEntry) => !completed && position >= duration * COMPLETE_POSITION ? Math.max(60, duration * COMPLETE_HEARD - heard) : 0;

function status({ entry, size, track }: Row) {
  if (track?.access !== 'play') return '現在沒有權限收聽';
  if (!entry) return `存了 ${megabytes(size!)}`;
  if (entry.completed) return `${relativeTime(entry.completedAt)}聽完`;
  const short = missing(entry);
  return short ? `跳過的部分再聽約 ${spent(short)}就算聽完` : `聽到 ${clock(entry.position)}，全長 ${clock(entry.duration)}`;
}

function Item({ row, onMore }: { row: Row; onMore: () => void }) {
  const { track, entry } = row;
  const playing = player.use(state => state.track?.id === row.id && state.status === 'playing');
  const playable = track?.access === 'play';
  const done = playable && entry?.completed;
  const [, go] = useLocation();
  return (
    <li className="card flex items-center gap-1 p-2.5 pr-0.5">
      <button type="button" aria-label={`${!playable ? '看介紹' : playing ? '暫停' : '播放'}：${row.title}`} onClick={() => !playable ? go(to.track(row.id)) : playing ? toggle() : void play(track!)} className="flex min-w-0 flex-1 items-center gap-3.5 rounded-xl text-left">
        <span className="relative w-20 shrink-0 overflow-hidden rounded-xl">
          <Cover track={row} />
          {playable && <span className="absolute inset-0 grid place-items-center bg-black/20 text-white">{playing ? <Pause className="size-8 drop-shadow" fill="currentColor" aria-hidden /> : <Play className="size-8 drop-shadow" fill="currentColor" aria-hidden />}</span>}
        </span>
        <span className="min-w-0 flex-1">
          <b className="line-clamp-2 leading-snug">{row.title}</b>
          <span className="block truncate text-brand-ink">{row.speakers.join('、')}</span>
          <span className={cx('flex items-center gap-1 text-sm tabular-nums', done ? 'text-good' : 'text-muted')}>{!playable ? <Lock className="size-4 shrink-0" aria-hidden /> : done && <CircleCheck className="size-4 shrink-0" aria-hidden />}{status(row)}</span>
          {entry && !entry.completed && <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-brand" style={{ width: `${Math.max(3, entry.progress)}%` }} /></span>}
        </span>
      </button>
      <IconButton label={`更多：${row.title}`} icon={EllipsisVertical} aria-haspopup="dialog" onClick={onMore} />
    </li>
  );
}

function More({ row, onClose }: { row: Row; onClose: () => void }) {
  const [, go] = useLocation();
  const { entry, track } = row;
  const remove = async () => {
    if (!await confirm({ title: '刪除這筆收聽紀錄？', body: `《${row.title}》的進度會清掉，已經拿到的電池不受影響。`, confirm: '刪除', danger: true })) return;
    try {
      await api.delete(url`/api/listening/${row.id}`);
      patchTrack(row.id, { listen: null });
      await queryClient.invalidateQueries({ queryKey: ['listening'] });
      toast.ok('已經刪除');
    } catch (error) { toast.error(error); }
  };
  const actions = ([
    // iPhone 只准在點下去的當下開始播放，不能等視窗關好
    track?.access === 'play' && [RotateCcw, '從頭開始聽', () => { onClose(); void play(track, 0); }],
    track && [SquareArrowOutUpRight, '看介紹和心得', () => { onClose(); afterSheet(() => go(to.track(row.id))); }],
    row.size && [Smartphone, `移除存下來的檔案（${megabytes(row.size)}）`, () => { onClose(); afterSheet(() => void askRemoveOffline(row)); }],
    entry && [Trash2, '刪除這筆紀錄', () => { onClose(); afterSheet(() => void remove()); }]
  ] as (false | undefined | 0 | [LucideIcon, string, () => void])[]).filter(action => Boolean(action)) as [LucideIcon, string, () => void][];
  return (
    <Sheet open onClose={onClose} title={row.title}>
      {entry && <dl className="mb-3 grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl bg-sunken p-4">
        {[['第一次聽', relativeTime(entry.firstAt)], ['最近一次', relativeTime(entry.lastAt)], ['實際聽了', spent(entry.heard)], ['錄音長度', spent(entry.duration)]].map(([label, value]) => <div key={label}><dt className="text-sm text-muted">{label}</dt><dd className="font-semibold">{value || '很久以前'}</dd></div>)}
        {entry.rating > 0 && <div className="col-span-2"><dt className="text-sm text-muted">我的評分</dt><dd><Stars value={entry.rating} /></dd></div>}
        {entry.comment && <div className="col-span-2"><dt className="text-sm text-muted">我的心得</dt><dd className="line-clamp-6 whitespace-pre-line">{entry.comment}</dd></div>}
      </dl>}
      <ul className="-mx-2 grid gap-1">
        {actions.map(([Icon, label, run]) => <li key={label}><button type="button" onClick={run} className="flex min-h-14 w-full items-center gap-4 rounded-2xl px-3 text-left text-lg font-semibold hover:bg-tint"><Icon className="size-6 shrink-0 text-brand-ink" aria-hidden />{label}</button></li>)}
      </ul>
    </Sheet>
  );
}

const EMPTY: Record<Filter, [LucideIcon, string, string]> = {
  all: [Headphones, '還沒有收聽紀錄', '聽過的錄音會自動記在這裡，下次從上次停的地方接著聽。'],
  half: [Headphones, '沒有聽一半的錄音', '每一場都聽完了。'],
  done: [CircleCheck, '還沒有聽完的錄音', '真的聽滿八成、也播到結尾，就會算聽完。'],
  saved: [FileAudio, '還沒有離線播放的錄音', '在錄音頁或播放畫面按「離線播放」，沒有網路也能聽。']
};

function Listening() {
  const { data, error, refetch } = useLearning();
  const { data: tracks } = useTracks();
  const items = offline.use(state => state.items);
  const [filter, setFilter] = useState<Filter>(navigator.onLine ? 'all' : 'saved');
  const [search, setSearch] = useState('');
  const [more, setMore] = useState('');

  const rows = useMemo(() => {
    const known = new Map((tracks || []).map(track => [track.id, track]));
    const listened = (data?.entries || []).map((entry): Row => {
      // 正在播的那場進度一直在變，用播放器剛更新的
      const track = known.get(entry.id);
      const live = track?.listen && track.listen.lastAt > entry.lastAt ? { position: track.listen.position, progress: track.listen.progress, lastAt: track.listen.lastAt } : {};
      return { ...entry, entry: { ...entry, ...live }, at: entry.lastAt, size: items[entry.id]?.size, track };
    });
    if (filter !== 'saved') return listened.filter(({ entry }) => filter === 'all' || entry!.completed === (filter === 'done'));
    const heard = new Map(listened.map(row => [row.id, row]));
    return Object.values(items).map(({ track, size, at }): Row => ({ ...(heard.get(track.id) || track), id: track.id, size, at, track: known.get(track.id) || track, entry: heard.get(track.id)?.entry })).sort((a, b) => b.at - a.at);
  }, [data, tracks, items, filter]);
  const word = search.toLowerCase();
  const found = rows.filter(row => !word || [row.title, ...row.speakers].some(text => text.toLowerCase().includes(word)));
  usePlaylist(useMemo(() => found.flatMap(row => row.track || []), [rows, search]));
  const days = new Map<string, Row[]>();
  for (const row of found) { const label = dayLabel(row.at); days.set(label, [...(days.get(label) || []), row]); }
  const total = Object.values(items).reduce((sum, item) => sum + item.size, 0);
  const selected = rows.find(row => row.id === more);
  const [icon, title, hint] = EMPTY[filter];

  const clear = async () => {
    if (!await confirm({ title: '清除全部收聽紀錄？', body: '每一場的進度、時數和連續天數都會歸零，不能復原。已經拿到的電池不受影響。', confirm: '全部清除', danger: true })) return;
    try {
      await api.delete('/api/listening');
      for (const { id } of data!.entries) patchTrack(id, { listen: null });
      await queryClient.invalidateQueries({ queryKey: ['listening'] });
      toast.ok('收聽紀錄已經清空');
    } catch (reason) { toast.error(reason); }
  };

  return (
    <Page title="收聽紀錄" subtitle={data && data.entries.length > 0 ? `聽完 ${data.summary.completed} 場，總共聽了 ${spent(data.summary.seconds)}` : undefined}
      actions={<ButtonLink href={to.card} size="sm" variant="soft" icon={ImageDown}>學習卡</ButtonLink>}>
      <div className="mb-5 grid grid-cols-1 gap-3">
        <Tabs label="篩選收聽紀錄" value={filter} onChange={setFilter} options={[{ value: 'all', label: '全部' }, { value: 'half', label: '聽一半' }, { value: 'done', label: '聽完了' }, ...(canSaveOffline ? [{ value: 'saved' as const, label: '離線播放' }] : [])]} />
        <SearchBox label="搜尋聽過的錄音、講師" value={search} onSearch={setSearch} />
      </div>
      {filter === 'saved' && total > 0 && <p className="mb-3 text-muted">{Object.keys(items).length} 場，共用了 {megabytes(total)}<Tip about="離線播放">{OFFLINE_HELP}</Tip></p>}
      {error && filter !== 'saved' ? <ErrorNote error={error} onRetry={() => void refetch()} />
        : !data && filter !== 'saved' ? <div className="grid gap-3">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-24" />)}</div>
        : !found.length ? search ? <Empty icon={SearchX} title={`找不到「${search}」`}>換個講師名字或標題裡的字試試看。</Empty>
          : <Empty icon={icon} title={title} action={filter !== 'done' && <ButtonLink href={to.home}>去找錄音</ButtonLink>}>{hint}</Empty>
        : <div className="grid grid-cols-1 gap-6">{[...days].map(([label, list]) => (
            <section key={label}><h2 className="mb-2 font-bold text-muted">{label}</h2><ul className="grid grid-cols-1 gap-2.5">{list.map(row => <Item key={row.id} row={row} onMore={() => setMore(row.id)} />)}</ul></section>
          ))}</div>}
      {filter === 'all' && !search && rows.length > 0 && <div className="mt-8 text-center"><Button variant="ghost" icon={Trash2} onClick={() => void clear()}>清除全部紀錄</Button></div>}
      {selected && <More row={selected} onClose={() => setMore('')} />}
    </Page>
  );
}

export default function History() {
  return useMe() ? <Listening /> : <Page title="收聽紀錄"><MembersOnly reason="登入後，聽過哪些、聽到哪裡都會記住">{null}</MembersOnly></Page>;
}

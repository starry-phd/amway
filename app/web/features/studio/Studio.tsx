import { BatteryCharging, CloudUpload, EyeOff, FileText, Headphones, KeyRound, ListChecks, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { formatBatteries } from '../../../shared/battery';
import { plain } from '../../../shared/catalog';
import { isPublicRank } from '../../../shared/ranks';
import type { StudioTrack } from '../../../shared/studio';
import { minutesLabel, normalizeDate } from '../../../shared/time';
import { to } from '../../core/links';
import { useMe } from '../../core/query';
import { Button, ButtonLink, Cover, Empty, ErrorNote, IconButton, Page, Select, Skeleton, cx } from '../../ui';
import { StickyBar } from '../me/StickyBar';
import { SearchBox } from '../shared/SearchBox';
import { useQueryParams } from '../shared/urlState';
import { BatchSheet } from './BatchSheet';
import { rankLabel, useStudioTracks } from './data';
import { DeleteTrack } from './DeleteTrack';
import { upload } from './upload';
import { UploadersOnly } from './UploadersOnly';

const STATES: { value: string; label: string; test: (track: StudioTrack) => boolean }[] = [
  { value: 'public', label: '所有人都能聽', test: track => isPublicRank(track.requiredRank) && !track.unlockCost && !track.isVip && !track.isHidden },
  { value: 'rank', label: '有獎銜限制', test: track => !isPublicRank(track.requiredRank) },
  { value: 'battery', label: '要用電池解鎖', test: track => track.unlockCost > 0 },
  { value: 'vip', label: '私密錄音', test: track => track.isVip },
  { value: 'hidden', label: '隱藏', test: track => track.isHidden },
  { value: 'text', label: '還沒有逐字稿', test: track => track.transcript !== 'ready' }
];
const SORTS: { value: string; label: string; compare?: (a: StudioTrack, b: StudioTrack) => number }[] = [
  { value: '', label: '最新上架' },
  { value: 'title', label: '標題', compare: (a, b) => a.title.localeCompare(b.title, 'zh-Hant') },
  { value: 'speaker', label: '講師', compare: (a, b) => a.speakers.join().localeCompare(b.speakers.join(), 'zh-Hant') },
  { value: 'plays', label: '播放最多', compare: (a, b) => b.plays - a.plays },
  { value: 'long', label: '長度', compare: (a, b) => b.duration - a.duration }
];

const Badge = ({ icon: Icon, children }: { icon: typeof Lock; children: ReactNode }) => <span className="inline-flex items-center gap-1 text-brand-ink"><Icon className="size-4" aria-hidden />{children}</span>;

function Row({ track, picked, onPick, onDelete, showUploader }: { track: StudioTrack; picked: boolean | null; onPick: () => void; onDelete: () => void; showUploader: boolean }) {
  const text = track.transcript === 'ready' ? null : track.transcript === 'failed' ? '逐字稿沒有成功' : track.transcript ? '逐字稿處理中' : '沒有逐字稿';
  const title = <span className="line-clamp-2 text-lg font-bold leading-snug text-pretty">{track.title}</span>;
  return (
    <li className={cx('card relative flex items-center gap-3.5 p-3 transition hover:border-brand/60 has-[a:focus-visible]:border-brand', picked && 'border-brand bg-tint')} style={{ contentVisibility: 'auto', containIntrinsicHeight: 'auto 100px' }}>
      {picked !== null && <input type="checkbox" checked={picked} onChange={onPick} aria-label={`選取：${track.title}`} id={`pick-${track.id}`} className="size-6 shrink-0 accent-brand" />}
      {picked !== null && <label htmlFor={`pick-${track.id}`} className="absolute inset-0 z-10 cursor-pointer" />}
      <Cover track={track} className="w-16! shrink-0 self-start rounded-xl text-xl! sm:w-20!" />
      <div className="min-w-0 flex-1">
        {picked === null ? <Link href={to.editTrack(track.id)} className="after:absolute after:inset-0 after:rounded-[inherit] outline-none">{title}</Link> : title}
        <p className="truncate font-medium text-brand-ink">{track.speakers.join('、')}</p>
        <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-muted">
          <span>{[track.duration ? minutesLabel(track.duration) : '', normalizeDate(track.uploadDate), track.categories.join('、')].filter(Boolean).join('・')}</span>
          {showUploader && track.uploader && <span>{track.uploader.name}上傳</span>}
          {track.isVip && <Badge icon={KeyRound}>私密</Badge>}
          {!isPublicRank(track.requiredRank) && <Badge icon={Lock}>{rankLabel(track.requiredRank)}</Badge>}
          {track.unlockCost > 0 && <Badge icon={BatteryCharging}>{formatBatteries(track.unlockCost)} 顆</Badge>}
          {track.isHidden && <Badge icon={EyeOff}>{track.hiddenShare ? '隱藏，可分享' : '隱藏'}</Badge>}
          {text && <span className="inline-flex items-center gap-1"><FileText className="size-4" aria-hidden />{text}</span>}
        </p>
      </div>
      {picked === null && <div className="relative z-10 hidden shrink-0 sm:flex"><IconButton label={`刪除：${track.title}`} icon={Trash2} onClick={onDelete} /></div>}
    </li>
  );
}

/** 離開表單後，上傳仍在背景進行；從這裡回得去。 */
function Uploading() {
  const { form, status, name, sent, size } = upload.use(state => state);
  if (status === 'idle') return null;
  const text = { ready: '還沒開始上傳', sending: `正在上傳 ${Math.floor(sent / size * 100)}%`, waiting: '還沒傳完', done: '上傳完成，還沒存成錄音', error: '上傳中斷了' }[status];
  return (
    <Link href={form === 'new' ? to.newTrack : to.editTrack(form)} className="card flex items-center gap-3 bg-tint p-4">
      <CloudUpload className="size-7 shrink-0 text-brand-ink" aria-hidden /><span className="min-w-0 flex-1"><b className="block truncate">{name}</b><span className={status === 'error' ? 'text-bad' : 'text-muted'}>{text}</span></span><span className="font-semibold text-brand-ink">繼續</span>
    </Link>
  );
}

function List() {
  const me = useMe();
  const { data, error, refetch } = useStudioTracks();
  const [params, setParams] = useQueryParams();
  const [q, cat, state, sort] = ['q', 'cat', 'state', 'sort'].map(key => params.get(key) || '');
  const [picked, setPicked] = useState<string[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState<StudioTrack | null>(null);
  const set = (key: string, value: string) => { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next); };
  const categories = useMemo(() => [...new Set(data?.flatMap(track => track.categories))], [data]);
  const shown = useMemo(() => {
    const words = plain(q).split(' ').filter(Boolean);
    const test = STATES.find(item => item.value === state)?.test;
    const list = (data || []).filter(track => (!cat || track.categories.includes(cat)) && (!test || test(track)) && (!words.length || (text => words.every(word => text.includes(word)))(plain([track.title, ...track.speakers, track.series, ...track.keywords, track.uploader?.name].join(' ')))));
    const compare = SORTS.find(item => item.value === sort)?.compare;
    return compare ? [...list].sort(compare) : list;
  }, [data, q, cat, state, sort]);

  if (error) return <ErrorNote error={error} onRetry={refetch} />;
  if (!data) return <div className="grid grid-cols-1 gap-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>;
  if (!data.length) return <div className="grid grid-cols-1 gap-4"><Uploading /><Empty icon={Headphones} title="還沒有上傳過錄音" action={<ButtonLink href={to.newTrack} icon={Plus}>新增錄音</ButtonLink>} /></div>;
  const chosen = picked?.filter(id => shown.some(track => track.id === id)) || [];
  const all = chosen.length === shown.length;
  return (
    <div className="grid grid-cols-1 gap-3">
      <Uploading />
      <SearchBox value={q} onSearch={value => set('q', value)} label="找標題、講師、關鍵字" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Select aria-label="分類" value={cat} onChange={event => set('cat', event.target.value)}><option value="">所有分類</option>{categories.map(name => <option key={name}>{name}</option>)}</Select>
        <Select aria-label="狀態" value={state} onChange={event => set('state', event.target.value)}><option value="">所有狀態</option>{STATES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</Select>
        <Select aria-label="排序" value={sort} onChange={event => set('sort', event.target.value)} className="max-sm:hidden">{SORTS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</Select>
      </div>
      <div className="flex min-h-11 items-center gap-2"><p className="flex-1 font-semibold text-muted" role="status">{shown.length === data.length ? `共 ${data.length} 場` : `${shown.length}／${data.length} 場`}</p>
        <Button size="sm" variant={picked ? 'soft' : 'ghost'} icon={ListChecks} className="min-h-11!" onClick={() => setPicked(picked ? null : [])}>{picked ? '結束選取' : '選取多場'}</Button></div>
      {shown.length ? <ul className="grid grid-cols-1 gap-3">{shown.map(track => (
        <Row key={track.id} track={track} showUploader={me?.role === 'owner' && track.uploader?.id !== me.id} picked={picked && picked.includes(track.id)} onDelete={() => setDeleting(track)}
          onPick={() => setPicked(list => list?.includes(track.id) ? list.filter(id => id !== track.id) : [...list || [], track.id])} />
      ))}</ul> : <Empty title="沒有符合的錄音" action={<Button variant="soft" onClick={() => setParams(new URLSearchParams())}>清除條件</Button>} />}
      {picked && <StickyBar>
        <span className="min-w-0 flex-1 truncate font-semibold tabular-nums">選了 {chosen.length} 場</span>
        <Button size="sm" variant="ghost" className="min-h-11!" onClick={() => setPicked(all ? [] : shown.map(track => track.id))}>{all ? '全部不選' : '全選'}</Button>
        <Button size="sm" icon={Pencil} className="min-h-11!" disabled={!chosen.length} onClick={() => setEditing(true)}>修改</Button>
      </StickyBar>}
      {editing && <BatchSheet ids={chosen} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setPicked(null); }} />}
      {deleting && <DeleteTrack track={deleting} onClose={() => setDeleting(null)} />}
    </div>
  );
}

export default function Studio() {
  const canUpload = useMe()?.canUpload;
  return <Page title="音檔管理" actions={canUpload && <ButtonLink href={to.newTrack} icon={Plus}>新增錄音</ButtonLink>}><UploadersOnly><List /></UploadersOnly></Page>;
}

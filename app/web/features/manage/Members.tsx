import { Download, ListChecks, Pencil, SlidersHorizontal, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatBatteries } from '../../../shared/battery';
import { plain } from '../../../shared/catalog';
import type { MemberRow } from '../../../shared/manage';
import { CENTERS, ROLE_NAMES } from '../../../shared/options';
import { RANKS } from '../../../shared/ranks';
import { DAY, taiwanDay } from '../../../shared/time';
import { api } from '../../core/api';
import { useMe } from '../../core/query';
import { Avatar, Button, Empty, ErrorNote, Field, Select, Sheet, Skeleton, cx } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { StickyBar } from '../me/StickyBar';
import { SearchBox } from '../shared/SearchBox';
import { useQueryParams } from '../shared/urlState';
import { refreshManage, saveCsv, useMembers } from './data';
import { MemberSheet } from './MemberSheet';

/** 12/24；不是今年的才寫年份。 */
const shortDay = (day: string) => (day.startsWith(taiwanDay().slice(0, 4)) ? day.slice(5) : day).replaceAll('-', '/');
const quietSince = taiwanDay(Date.now() - 30 * DAY);
const STATES: { value: string; label: string; test: (row: MemberRow) => boolean }[] = [
  { value: 'pending', label: '獎銜待審核', test: row => !row.rankApproved },
  { value: 'staff', label: '管理員與審核員', test: row => row.role !== 'member' },
  { value: 'upload', label: '可以上傳', test: row => row.canUpload },
  { value: 'transcript', label: '可以改逐字稿', test: row => row.canEditTranscripts },
  { value: 'quiet', label: '30 天沒聽錄音', test: row => row.lastActive < quietSince },
  { value: 'blocked', label: '已停用', test: row => row.blocked }
];
const SORTS: { value: string; label: string; owner?: boolean; compare?: (a: MemberRow, b: MemberRow) => number }[] = [
  { value: '', label: '姓名' },
  { value: 'active', label: '最近收聽', compare: (a, b) => b.lastActive.localeCompare(a.lastActive) },
  { value: 'finished', label: '聽完最多', compare: (a, b) => b.finished - a.finished },
  { value: 'joined', label: '最近加入', compare: (a, b) => b.joined.localeCompare(a.joined) },
  { value: 'battery', label: '電池最多', owner: true, compare: (a, b) => b.batteries - a.batteries }
];
const KEYS = ['q', 'state', 'rank', 'center', 'diamond', 'life', 'sort'] as const;
type Filters = Record<(typeof KEYS)[number], string>;

/** picked 是 null 代表沒有在選取；沒有 onPick 的（審核員）只能看。 */
function Row({ row, owner, picked, onPick }: { row: MemberRow; owner: boolean; picked: boolean | null; onPick?: () => void }) {
  const { person } = row;
  const rank = row.rankApproved ? person.rank : `${row.claimedRank}（待審核）`;
  const tags = [row.role !== 'member' && ROLE_NAMES[row.role], row.role === 'member' && row.canUpload && '可上傳', row.role !== 'owner' && row.canEditTranscripts && '可改逐字稿', row.blocked && '已停用'].filter(Boolean) as string[];
  const content = <>
    <Avatar person={person} size={48} />
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-x-2"><b className="truncate">{person.name}</b>{tags.map(tag => <span key={tag} className="rounded-full bg-tint px-2 py-0.5 text-xs font-semibold text-brand-ink">{tag}</span>)}</span>
      <span className="block text-sm text-muted">{[rank !== '無' && rank, row.center, row.lastActive ? `${shortDay(row.lastActive)} 來過` : '還沒來過'].filter(Boolean).join('・')}</span>
    </span>
    <span className="shrink-0 text-right text-sm text-muted tabular-nums"><span className="block">聽完 <b className="text-ink">{row.finished}</b> 場</span>{owner && <span className="block">{formatBatteries(row.batteries)} 顆</span>}</span>
  </>;
  const look = cx('flex w-full items-center gap-3 px-4 py-3 text-left transition', row.blocked && 'opacity-60', picked && 'bg-tint', onPick && 'hover:bg-tint');
  if (picked !== null) return <label className={cx(look, 'cursor-pointer')}><input type="checkbox" checked={picked} onChange={onPick} className="size-6 shrink-0 accent-brand" />{content}</label>;
  return onPick ? <button type="button" className={look} onClick={onPick}>{content}</button> : <div className={look}>{content}</div>;
}

function BatchSheet({ ids, onClose, onSaved }: { ids: string[]; onClose: () => void; onSaved: () => void }) {
  const [center, setCenter] = useState('');
  const [upload, setUpload] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const { changed } = await api.put<{ changed: number }>('/api/manage/members', { ids, change: { ...(center && { center }), ...(upload && { canUpload: upload === 'yes' }) } });
      void refreshManage();
      toast.ok(`改好 ${changed} 位會員`);
      onSaved();
    } catch (error) { toast.error(error); setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title={`修改 ${ids.length} 位會員`} footer={<><Button block variant="outline" onClick={onClose}>取消</Button><Button block busy={busy} disabled={!center && !upload} onClick={() => void save()}>儲存</Button></>}>
      <div className="grid gap-5">
        <Field label="直銷商中心">{props => <Select {...props} value={center} onChange={event => setCenter(event.target.value)}><option value="">不變</option>{CENTERS.map(name => <option key={name}>{name}</option>)}</Select>}</Field>
        <Field label="上傳錄音">{props => <Select {...props} value={upload} onChange={event => setUpload(event.target.value)}><option value="">不變</option><option value="yes">可以上傳</option><option value="no">不能上傳</option></Select>}</Field>
      </div>
    </Sheet>
  );
}

export function Members() {
  const owner = useMe()?.role === 'owner';
  const { data, error, refetch } = useMembers();
  const [params, setParams] = useQueryParams();
  const filters = Object.fromEntries(KEYS.map(key => [key, params.get(key) || ''])) as Filters;
  const active = KEYS.filter(key => key !== 'q' && filters[key]).length;
  const [more, setMore] = useState(active > 0);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key: keyof Filters, value: string) => { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next); };
  const { q, state, rank, center, diamond, life, sort } = filters;
  const options = useMemo(() => {
    const all = (read: (row: MemberRow) => string) => [...new Set(data?.map(read).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true }));
    return { center: all(row => row.center), diamond: all(row => row.diamondUpline), life: all(row => row.lifeNumber ? String(row.lifeNumber) : ''), rank: RANKS.filter(name => data?.some(row => row.person.rank === name)) };
  }, [data]);
  const shown = useMemo(() => {
    const words = plain(q).split(' ').filter(Boolean);
    const test = STATES.find(item => item.value === state)?.test;
    const rows = (data || []).filter(row => (!test || test(row)) && (!rank || row.person.rank === rank) && (!center || row.center === center) && (!diamond || row.diamondUpline === diamond) && (!life || String(row.lifeNumber) === life)
      && words.every(word => plain([row.person.name, row.email, row.phone, row.amwayId, row.center, row.residence, row.sponsor, row.platinumUpline, row.diamondUpline].join(' ')).includes(word)));
    const compare = SORTS.find(item => item.value === sort)?.compare;
    return compare ? [...rows].sort(compare) : rows;
  }, [data, q, state, rank, center, diamond, life, sort]);

  if (error) return <ErrorNote error={error} onRetry={refetch} />;
  if (!data) return <div className="grid grid-cols-1 gap-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-18" />)}</div>;
  const chosen = picked?.filter(id => shown.some(({ person }) => person.id === id)) || [];
  const all = chosen.length === shown.length;
  const exportCsv = async () => {
    const ids = picked ? chosen : shown.map(({ person }) => person.id);
    if (!await confirm({ title: `匯出 ${ids.length} 位會員？`, body: '檔案裡有電話和 Email，請小心保管，不要傳到公開的群組。', confirm: '匯出' })) return;
    setBusy(true);
    try { await saveCsv((await api.post<{ csv: string }>('/api/manage/members/export', { ids })).csv, '會員名冊'); } catch (failure) { toast.error(failure); } finally { setBusy(false); }
  };
  const press = (id: string) => picked ? setPicked(picked.includes(id) ? picked.filter(item => item !== id) : [...picked, id]) : setOpen(id);
  const filter = (key: keyof Filters, label: string, items: readonly { value: string; label: string }[]) => (
    <Select aria-label={label} value={filters[key]} onChange={event => set(key, event.target.value)}>{key !== 'sort' && <option value="">{label}</option>}{items.map(item => <option key={item.value} value={item.value}>{key === 'sort' ? `排序：${item.label}` : item.label}</option>)}</Select>
  );
  const names = (list: readonly string[], suffix = '') => list.map(value => ({ value, label: value + suffix }));
  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex gap-2"><SearchBox value={q} onSearch={value => set('q', value)} label={owner ? '找姓名、電話、編號' : '找姓名'} />
        <Button variant={more ? 'soft' : 'outline'} icon={SlidersHorizontal} aria-expanded={more} className="px-4!" onClick={() => setMore(!more)}><span className="max-sm:sr-only">篩選</span>{active > 0 && <span className="tabular-nums">{active}</span>}</Button></div>
      {more && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {filter('state', '所有狀態', STATES)}
        {filter('rank', '所有獎銜', names(options.rank))}
        {filter('center', '所有中心', names(options.center))}
        {owner && filter('diamond', '所有上手鑽石', names(options.diamond))}
        {owner && filter('life', '所有命數', names(options.life, ' 號'))}
        {filter('sort', '排序', SORTS.filter(item => owner || !item.owner))}
      </div>}
      <div className="flex min-h-11 items-center gap-1"><p className="flex-1 font-semibold text-muted" role="status">{shown.length === data.length ? `共 ${data.length} 位` : `${shown.length}／${data.length} 位`}</p>
        {owner && <><Button size="sm" variant="ghost" icon={Download} className="min-h-11!" busy={busy} disabled={!(picked ? chosen : shown).length} onClick={() => void exportCsv()}>匯出</Button>
          <Button size="sm" variant={picked ? 'soft' : 'ghost'} icon={ListChecks} className="min-h-11!" onClick={() => setPicked(picked ? null : [])}>{picked ? '結束選取' : '選取多位'}</Button></>}</div>
      {shown.length ? <ul className="card divide-y divide-line overflow-hidden">{shown.map(row => (
        <li key={row.person.id}><Row row={row} owner={owner} picked={picked && picked.includes(row.person.id)} onPick={owner ? () => press(row.person.id) : undefined} /></li>
      ))}</ul> : <Empty icon={Users} title="沒有符合的會員" action={<Button variant="soft" onClick={() => setParams(new URLSearchParams())}>清除條件</Button>} />}
      {picked && <StickyBar>
        <span className="min-w-0 flex-1 truncate font-semibold tabular-nums">選了 {chosen.length} 位</span>
        <Button size="sm" variant="ghost" className="min-h-11!" onClick={() => setPicked(all ? [] : shown.map(({ person }) => person.id))}>{all ? '全部不選' : '全選'}</Button>
        <Button size="sm" icon={Pencil} className="min-h-11!" disabled={!chosen.length} onClick={() => setEditing(true)}>修改</Button>
      </StickyBar>}
      {editing && <BatchSheet ids={chosen} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setPicked(null); }} />}
      {open && <MemberSheet id={open} name={data.find(({ person }) => person.id === open)?.person.name || '會員'} onClose={() => setOpen('')} />}
    </div>
  );
}

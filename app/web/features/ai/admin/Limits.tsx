import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { GUEST, LIMIT_ROWS, type QaLimits, type QaPolicy } from '../../../../shared/ai';
import { api } from '../../../core/api';
import { queryClient } from '../../../core/query';
import { Button, Card, ErrorNote, Input, Spinner } from '../../../ui';
import { confirm, toast } from '../../../ui/feedback';
import { StickyBar } from '../../me/StickyBar';

const KEY = ['manage-qa-limits'];
/** 打到一半可能是空的，所以編輯時都用文字。 */
type Draft = Record<string, Record<keyof QaPolicy, string>>;
const toDraft = (limits: QaLimits): Draft => Object.fromEntries(LIMIT_ROWS.map(row => [row, { daily: String(limits[row].daily), cost: String(limits[row].cost) }]));
const labelOf = (row: string) => row === '無' ? '還沒有獎銜' : row;
const describe = ({ daily, cost }: QaPolicy) => daily ? `每天 ${daily} 次，${cost ? `每次 ${cost} 顆電池` : '不用電池'}` : '不能問';
const ok = ({ daily, cost }: Draft[string]) => /^\d+$/.test(daily) && Number(daily) <= 100 && cost !== '' && Number(cost) >= 0 && Number(cost) <= 100 && Math.abs(Number(cost) * 10 - Math.round(Number(cost) * 10)) < 1e-6;

function Pair({ label, value, onChange, free }: { label: string; value: Draft[string]; onChange: (value: Draft[string]) => void; /** 訪客沒有電池 */ free?: boolean }) {
  return <>
    <Input aria-label={`${label}每天幾次`} type="number" inputMode="numeric" min={0} max={100} step={1} className="px-2! text-center" value={value.daily} onChange={event => onChange({ ...value, daily: event.target.value })} />
    {free ? <span className="text-center text-muted">免費</span> : <Input aria-label={`${label}每次幾顆電池`} type="number" inputMode="decimal" min={0} max={100} step={.1} className="px-2! text-center" value={value.cost} onChange={event => onChange({ ...value, cost: event.target.value })} />}
  </>;
}
const ROW = 'grid grid-cols-[minmax(0,1fr)_5rem_5rem] items-center gap-2 py-2';

function Editor({ limits }: { limits: QaLimits }) {
  const [draft, setDraft] = useState(() => toDraft(limits));
  const [all, setAll] = useState({ daily: '1', cost: '0' });
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(toDraft(limits)), [limits]);
  const next = Object.fromEntries(LIMIT_ROWS.map(row => [row, { daily: Number(draft[row].daily), cost: Number(draft[row].cost) }])) as QaLimits;
  const changed = LIMIT_ROWS.filter(row => !ok(draft[row]) || next[row].daily !== limits[row].daily || next[row].cost !== limits[row].cost);
  const wrong = LIMIT_ROWS.find(row => !ok(draft[row]));
  const save = async () => {
    // 先列出「原本 → 改成」，按確認修改才送出
    if (!await confirm({ title: `修改 ${changed.length} 個獎銜？`, confirm: '確認修改', body: <ul className="grid gap-3">{changed.map(row => <li key={row}><b className="block text-ink">{labelOf(row)}</b>{describe(limits[row])}<br />→ <span className="font-semibold text-brand-ink">{describe(next[row])}</span></li>)}</ul> })) return;
    setBusy(true);
    try {
      queryClient.setQueryData(KEY, (await api.put<{ limits: QaLimits }>('/api/manage/qa/limits', { limits: next })).limits);
      void queryClient.invalidateQueries({ queryKey: ['qa'] });
      void queryClient.invalidateQueries({ queryKey: ['manage-qa'] });
      toast.ok('已經改好了');
    } catch (error) { toast.error(error); } finally { setBusy(false); }
  };
  return (
    <div className="grid grid-cols-1 gap-4">
      <Card title="全部獎銜改成一樣">
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid flex-1 basis-24 gap-1 font-semibold">每天幾次<Input type="number" inputMode="numeric" min={0} max={100} value={all.daily} onChange={event => setAll({ ...all, daily: event.target.value })} /></label>
          <label className="grid flex-1 basis-24 gap-1 font-semibold">每次幾顆電池<Input type="number" inputMode="decimal" min={0} max={100} step={.1} value={all.cost} onChange={event => setAll({ ...all, cost: event.target.value })} /></label>
          <Button variant="soft" className="flex-1 basis-28" disabled={!ok(all)} onClick={() => setDraft(current => Object.fromEntries(LIMIT_ROWS.map(row => [row, row === GUEST ? current[row] : all])))}>全部套用</Button>
        </div>
      </Card>
      <Card title="各獎銜分開設定" hint="每天早上 0 點重新計算。次數填 0 就是不能問。沒有得到回答的，次數和電池都會退還。你自己不受限制。">
        <div className={`${ROW} text-center text-sm font-semibold text-muted`} aria-hidden><span /><span>每天幾次</span><span>幾顆電池</span></div>
        <ul className="divide-y divide-line">{LIMIT_ROWS.map(row => (
          <li key={row} className={ROW}><span className="font-semibold wrap-anywhere">{labelOf(row)}</span><Pair label={labelOf(row)} free={row === GUEST} value={draft[row]} onChange={value => setDraft(current => ({ ...current, [row]: value }))} /></li>
        ))}</ul>
      </Card>
      {changed.length > 0 && <StickyBar><span className="min-w-0 flex-1 font-semibold">{wrong ? `「${labelOf(wrong)}」的數字不對` : `改了 ${changed.length} 個，還沒生效`}</span><Button variant="ghost" onClick={() => setDraft(toDraft(limits))}>取消</Button><Button busy={busy} disabled={Boolean(wrong)} onClick={save}>修改</Button></StickyBar>}
    </div>
  );
}

/** 後台「問 AI 次數與電池」：每一個獎銜每天能問幾次、每次要幾顆電池。由 features/manage 載入。 */
export default function Limits() {
  const { data, error, refetch } = useQuery({ queryKey: KEY, queryFn: () => api.get<{ limits: QaLimits }>('/api/manage/qa/limits').then(result => result.limits) });
  return data ? <Editor limits={data} /> : error ? <ErrorNote error={error} onRetry={refetch} /> : <Spinner />;
}

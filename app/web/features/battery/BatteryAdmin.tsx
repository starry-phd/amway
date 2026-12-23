import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Gift, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BATTERY_SETTINGS, type AdjustmentPage, type BatterySettings, type LockedMember } from '../../../shared/batteryApi';
import { formatBatteries } from '../../../shared/battery';
import { relativeTime } from '../../../shared/time';
import { api, url } from '../../core/api';
import { queryClient, refreshSession, useMe } from '../../core/query';
import { Avatar, Button, Card, Empty, ErrorNote, Field, Input, Spinner, cx } from '../../ui';
import { toast } from '../../ui/feedback';
import { StickyBar } from '../me/StickyBar';
import { GiftSheet } from './GiftSheet';
import { useBatteries } from './data';

/** 後台的「電池規則」區塊，由 features/manage 載入。 */
export default function BatteryAdmin() {
  const owner = useMe()?.role === 'owner';
  return <div className="grid grid-cols-1 gap-4"><Rules />{owner && <><Locked /><Adjustments /></>}</div>;
}

type Key = keyof BatterySettings;
function Rules() {
  const { data, error, refetch } = useQuery({ queryKey: ['battery-settings'], queryFn: () => api.get<{ settings: Partial<BatterySettings> }>('/api/batteries/settings').then(result => result.settings) });
  const [edited, setEdited] = useState<Partial<Record<Key, string>>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => setEdited({}), [data]);
  if (error) return <ErrorNote error={error} onRetry={refetch} />;
  if (!data) return <Spinner />;
  const changes = Object.fromEntries(Object.entries(edited).filter(([key, value]) => value !== '' && Number(value) !== data[key as Key]).map(([key, value]) => [key, Number(value)]));
  const save = async () => {
    setBusy(true);
    try {
      await api.put('/api/batteries/settings', changes);
      await Promise.all([refetch(), refreshSession(), queryClient.invalidateQueries({ queryKey: ['battery-rules'] })]);
      toast.ok('電池規則存好了，馬上生效');
    } catch (failure) { toast.error(failure); } finally { setBusy(false); }
  };
  return (
    <form className="grid grid-cols-1 gap-4" onSubmit={event => { event.preventDefault(); void save(); }}>
      {BATTERY_SETTINGS.filter(({ items }) => items[0].key in data).map(({ title, items }) => (
        <Card key={title} title={title}>
          <div className="grid gap-4 sm:grid-cols-2">
            {items.map(({ key, label, unit }) => (
              <Field key={key} label={label}>
                {props => <span className="flex items-center gap-3"><Input {...props} type="number" inputMode="decimal" required min={key === 'platinum_rank_multiplier_tenths' ? 1 : 0} max={10000} step={key === 'lucky_daily_limit_units' ? 1 : 0.1} value={edited[key] ?? String(data[key])} onChange={event => setEdited(all => ({ ...all, [key]: event.target.value }))} className="min-w-0 flex-1" /><span className="w-6 text-muted">{unit}</span></span>}
              </Field>
            ))}
          </div>
        </Card>
      ))}
      {Object.keys(changes).length > 0 && <StickyBar><span className="flex-1 font-semibold">改了 {Object.keys(changes).length} 項</span><Button type="submit" busy={busy}>儲存規則</Button></StickyBar>}
    </form>
  );
}

function Locked() {
  const { data, error, refetch } = useQuery({ queryKey: ['battery-locked'], queryFn: () => api.get<{ members: LockedMember[] }>('/api/batteries/locked').then(result => result.members) });
  return (
    <Card title="白金工具檢查">
      <p className="mb-2 text-muted">填了白金以上、審核還沒通過的會員。通過之前不能送電池，也不能邀請下線。</p>
      {error ? <ErrorNote error={error} onRetry={refetch} /> : !data ? <Spinner /> : !data.length ? <Empty icon={ShieldCheck} title="都審核完了" /> : (
        <ul className="divide-y divide-line">{data.map(({ person, claimedRank, pending }) => (
          <li key={person.id} className="flex min-h-16 items-center gap-3"><Avatar person={person} /><span className="min-w-0 flex-1 truncate font-semibold">{person.name}</span><span>{claimedRank}</span><span className={cx('text-sm font-semibold', pending ? 'text-brand-ink' : 'text-bad')}>{pending ? '等待審核' : '沒有通過'}</span></li>
        ))}</ul>
      )}
    </Card>
  );
}

function Adjustments() {
  const batteries = useBatteries().data;
  const [giving, setGiving] = useState(false);
  const history = useInfiniteQuery({
    queryKey: ['batteries', 'adjustments'], initialPageParam: '', queryFn: ({ pageParam }) => api.get<AdjustmentPage>(url`/api/batteries/adjustments?before=${pageParam}`), getNextPageParam: page => page.next || undefined
  });
  const entries = history.data?.pages.flatMap(page => page.entries) || [];
  return (
    <Card title="會員餘額調整紀錄" actions={<Button size="sm" variant="soft" icon={Gift} disabled={!batteries} onClick={() => setGiving(true)}>送電池</Button>}>
      {history.error ? <ErrorNote error={history.error} onRetry={history.refetch} /> : history.isPending ? <Spinner /> : !entries.length ? <Empty title="還沒有調整紀錄" /> : (
        <>
          <ul className="divide-y divide-line">{entries.map(({ id, to, by, amount, at, note }) => (
            <li key={id} className="flex items-center gap-3 py-3"><span className="min-w-0 flex-1"><b className="block font-semibold">{by} → {to}</b><span className="block text-sm text-muted">{note}</span><span className="block text-sm text-muted">{relativeTime(at)}</span></span><b className={cx('text-lg tabular-nums', amount > 0 && 'text-good')}>{amount > 0 ? '+' : ''}{formatBatteries(amount)}</b></li>
          ))}</ul>
          {history.hasNextPage && <Button block variant="soft" className="mt-3" busy={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>看更早的紀錄</Button>}
        </>
      )}
      {batteries && <GiftSheet open={giving} onClose={() => setGiving(false)} batteries={batteries} />}
    </Card>
  );
}

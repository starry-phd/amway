import { useQuery } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { BatteryOverview, GiftResult } from '../../../shared/batteryApi';
import { formatBatteries, toUnits } from '../../../shared/battery';
import type { Person } from '../../../shared/types';
import { api } from '../../core/api';
import { Avatar, Button, ConfirmHere, Empty, ErrorNote, Field, Input, Sheet, Spinner } from '../../ui';
import { toast } from '../../ui/feedback';
import { SearchBox } from '../shared/SearchBox';
import { refreshBatteries } from './data';

/** 送電池：先選人（person 已經指定就跳過），再填數量和原因，按送出後在原地確認。 */
export function GiftSheet({ open, onClose, person = null, batteries }: { open: boolean; onClose: () => void; person?: Person | null; batteries: BatteryOverview }) {
  const [picked, setPicked] = useState<Person | null>(null);
  const target = person || picked;
  useEffect(() => { if (!open) setPicked(null); }, [open]);
  return (
    <Sheet open={open} onClose={onClose} title={target ? `送電池給${target.name}` : '送電池給誰？'}>
      {open && (target ? <GiftForm key={target.id} person={target} batteries={batteries} onDone={onClose} onBack={person ? undefined : () => setPicked(null)} /> : <PickPerson onPick={setPicked} everyone={batteries.freeGift} />)}
    </Sheet>
  );
}

function PickPerson({ onPick, everyone }: { onPick: (person: Person) => void; everyone: boolean }) {
  const [q, setQ] = useState('');
  const { data, error, refetch } = useQuery({ queryKey: ['batteries', 'targets'], queryFn: () => api.get<{ people: Person[] }>('/api/batteries/targets').then(result => result.people) });
  if (error) return <ErrorNote error={error} onRetry={refetch} />;
  if (!data) return <Spinner />;
  if (!data.length) return <Empty title="還沒有下線">夥伴把你設成上手，或點你的邀請連結加入後，就會出現在這裡。</Empty>;
  const found = data.filter(person => person.name.toLowerCase().includes(q.toLowerCase())).slice(0, 50);
  return (
    <div className="grid gap-2">
      <SearchBox value={q} onSearch={setQ} label={everyone ? '用名字找會員' : '用名字找下線'} />
      {!found.length && <Empty title="沒有這個名字" />}
      <ul className="divide-y divide-line">{found.map(person => (
        <li key={person.id}><button type="button" className="flex min-h-16 w-full items-center gap-3 rounded-xl px-2 text-left hover:bg-tint" onClick={() => onPick(person)}><Avatar person={person} /><span className="min-w-0 flex-1 truncate font-semibold">{person.name}</span>{person.rank !== '無' && <span className="text-sm text-muted">{person.rank}</span>}</button></li>
      ))}</ul>
    </div>
  );
}

function GiftForm({ person, batteries, onDone, onBack }: { person: Person; batteries: BatteryOverview; onDone: () => void; onBack?: () => void }) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  // 同一張表單重送都用同一個代碼，網路不穩也不會送兩次
  const [operationId] = useState(() => crypto.randomUUID());
  const units = toUnits(amount);
  const short = !batteries.freeGift && units > toUnits(batteries.balance);
  const count = `${formatBatteries(units / 10)} 顆`;
  const send = async () => {
    setBusy(true);
    try {
      await api.post<GiftResult>('/api/batteries/gifts', { to: person.id, amount: units / 10, reason, operationId });
      onDone();
      toast.reward(`送了 ${count}電池給${person.name}`);
      await refreshBatteries();
    } catch (error) { toast.error(error); setBusy(false); setAsking(false); }
  };
  return (
    <form className="grid gap-4" onSubmit={event => { event.preventDefault(); setAsking(true); }}>
      <Field label="要送幾顆" note={batteries.freeGift ? undefined : `你有 ${formatBatteries(batteries.balance)} 顆`} error={short ? `電池不夠，你有 ${formatBatteries(batteries.balance)} 顆` : undefined}>
        {props => <Input {...props} type="number" inputMode="decimal" min={0.1} max={1000} step={0.1} required autoFocus value={amount} disabled={busy} onChange={event => { setAmount(event.target.value); setAsking(false); }} />}
      </Field>
      <Field label="想對他說的話">{props => <Input {...props} required maxLength={500} value={reason} placeholder="例：這週聽完三場，太棒了" disabled={busy} onChange={event => { setReason(event.target.value); setAsking(false); }} />}</Field>
      {asking && <ConfirmHere yes={`確定送 ${count}`} no="取消" busy={busy} onYes={() => void send()} onNo={() => setAsking(false)}>{batteries.freeGift ? '送出後不能收回' : `送出後你會剩 ${formatBatteries(batteries.balance - units / 10)} 顆，不能收回`}</ConfirmHere>}
      <div hidden={asking} className="flex gap-2">
        {onBack && <Button variant="outline" block onClick={onBack}>換一位</Button>}
        <Button type="submit" block icon={Send} disabled={units <= 0 || short || !reason.trim()}>送出</Button>
      </div>
    </form>
  );
}

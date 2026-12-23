import { useQuery } from '@tanstack/react-query';
import { Merge, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { UPLINE_LABELS, type UplineKind, type UplineRow } from '../../../shared/members';
import { api } from '../../core/api';
import { queryClient } from '../../core/query';
import { Button, Card, Empty, ErrorNote, Field, Input, Sheet, Spinner, Tabs } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { StickyBar } from '../me/StickyBar';
import { SearchBox } from '../shared/SearchBox';

/** 後台的「上手名單」區塊，由 features/manage 載入。會員打的上手姓名常有不同寫法，在這裡合併成一個。 */
export default function UplinesAdmin() {
  const { data, error, refetch } = useQuery({ queryKey: ['uplines'], queryFn: () => api.get<{ uplines: UplineRow[] }>('/api/uplines').then(result => result.uplines) });
  const [kind, setKind] = useState<UplineKind>('platinum');
  const [picked, setPicked] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorNote error={error} onRetry={refetch} />;
  if (!data) return <Spinner />;
  const rows = data.filter(row => row.kind === kind && row.name.includes(q));

  const save = async (names: string[], name: string, message: string) => {
    setBusy(true);
    try {
      await api.put('/api/uplines', { kind, names, target: name });
      await Promise.all([refetch(), queryClient.invalidateQueries({ queryKey: ['upline-names'] })]);
      setPicked([]);
      setTarget(null);
      toast.ok(message);
    } catch (failure) { toast.error(failure); } finally { setBusy(false); }
  };
  const remove = async () => {
    const used = data.filter(row => row.kind === kind && picked.includes(row.name)).reduce((sum, row) => sum + row.members, 0);
    if (await confirm({ title: `刪除 ${picked.length} 個名字？`, confirm: '刪除', danger: true, body: used ? `有 ${used} 位會員填了這些名字，他們的「${UPLINE_LABELS[kind]}」會變成空白。` : '沒有會員使用這些名字。' })) await save(picked, '', '刪除了');
  };

  return (
    <Card title="上手名單" actions={<Button size="sm" variant="soft" icon={Plus} onClick={() => { setPicked([]); setTarget(''); }}>新增</Button>}>
      <div className="grid grid-cols-1 gap-3">
        <Tabs label="上手類別" value={kind} onChange={value => { setKind(value); setPicked([]); }} options={[{ value: 'platinum', label: UPLINE_LABELS.platinum }, { value: 'diamond', label: UPLINE_LABELS.diamond }]} />
        <div className="flex"><SearchBox value={q} onSearch={setQ} label="找名字" /></div>
        {rows.length ? (
          <ul className="grid gap-x-4 sm:grid-cols-2">
            {rows.map(({ name, members }) => (
              <li key={name}><label className="flex min-h-12 items-center gap-3 border-b border-line">
                <input type="checkbox" className="size-5 accent-brand" checked={picked.includes(name)} onChange={event => setPicked(list => event.target.checked ? [...list, name] : list.filter(item => item !== name))} />
                <span className="min-w-0 flex-1 truncate font-semibold">{name}</span><span className="text-sm tabular-nums text-muted">{members} 人</span>
              </label></li>
            ))}
          </ul>
        ) : <Empty title="沒有名字" />}
        {picked.length > 0 && (
          <StickyBar>
            <span className="flex-1 font-semibold">選了 {picked.length} 個</span>
            <Button size="sm" variant="ghost" icon={Trash2} disabled={busy} onClick={remove}>刪除</Button>
            <Button size="sm" icon={Merge} disabled={busy} onClick={() => setTarget(picked[0])}>{picked.length > 1 ? '合併' : '改名'}</Button>
          </StickyBar>
        )}
      </div>
      <Sheet open={target !== null} onClose={() => setTarget(null)} title={picked.length > 1 ? `合併 ${picked.length} 個名字` : picked.length ? '改名' : `新增${UPLINE_LABELS[kind]}`}
        footer={<Button block busy={busy} disabled={!target?.trim()} onClick={() => save(picked, target!.trim(), '存好了')}>儲存</Button>}>
        <Field label={picked.length > 1 ? '合併後的名字' : '名字'} hint={picked.length > 1 ? picked.join('、') : undefined}>{props => <Input {...props} maxLength={100} value={target || ''} onChange={event => setTarget(event.target.value)} />}</Field>
      </Sheet>
    </Card>
  );
}

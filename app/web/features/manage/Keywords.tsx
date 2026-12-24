import { useQuery } from '@tanstack/react-query';
import { Merge, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { MAX_KEYWORD_LENGTH, plain } from '../../../shared/catalog';
import type { KeywordRow } from '../../../shared/manage';
import { api } from '../../core/api';
import { queryClient } from '../../core/query';
import { Button, Chip, Empty, ErrorNote, Field, Input, Sheet, Spinner, Tip } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { StickyBar } from '../me/StickyBar';
import { SearchBox } from '../shared/SearchBox';
import { refreshStudio } from '../studio/data';

/** 整理關鍵字：意思一樣、寫法不同的合併成一個。 */
export function Keywords() {
  const { data, error, refetch } = useQuery({ queryKey: ['manage', 'keywords'], queryFn: () => api.get<{ keywords: KeywordRow[] }>('/api/manage/keywords').then(result => result.keywords) });
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [target, setTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorNote error={error} onRetry={refetch} />;
  if (!data) return <Spinner />;
  const shown = data.filter(({ name }) => plain(name).includes(plain(q)));
  const save = async (name: string, message: string) => {
    setBusy(true);
    try {
      await api.put('/api/manage/keywords', { names: picked, target: name });
      await Promise.all([refetch(), refreshStudio(), queryClient.invalidateQueries({ queryKey: ['keywords'] })]);
      setPicked([]);
      setTarget(null);
      toast.ok(message);
    } catch (failure) { toast.error(failure); } finally { setBusy(false); }
  };
  const remove = async () => {
    const used = data.filter(({ name }) => picked.includes(name)).reduce((sum, { count }) => sum + count, 0);
    if (await confirm({ title: `刪除 ${picked.length} 個關鍵字？`, body: used ? `會從 ${used} 場錄音拿掉。` : '沒有錄音使用這些關鍵字。', confirm: '刪除', danger: true })) await save('', '刪除了');
  };
  return (
    <div className="grid grid-cols-1 gap-3">
      <SearchBox value={q} onSearch={setQ} label="找關鍵字" />
      <p className="font-semibold text-muted" role="status">共 {data.length} 個<Tip about="關鍵字">點選後可以改名、合併或刪除。</Tip></p>
      {shown.length ? <ul className="card grid gap-x-6 px-4 sm:grid-cols-2">{shown.map(({ name, count }) => (
        <li key={name}><label className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-line">
          <input type="checkbox" className="size-5 shrink-0 accent-brand" checked={picked.includes(name)} onChange={event => setPicked(list => event.target.checked ? [...list, name] : list.filter(item => item !== name))} />
          <span className="min-w-0 flex-1 truncate font-semibold">{name}</span><span className="text-sm text-muted tabular-nums">{count} 場</span>
        </label></li>
      ))}</ul> : <Empty title={q ? `沒有「${q}」` : '還沒有關鍵字'} />}
      {picked.length > 0 && <StickyBar>
        <span className="min-w-0 flex-1 truncate font-semibold">選了 {picked.length} 個</span>
        <Button size="sm" variant="ghost" icon={Trash2} className="min-h-11!" disabled={busy} onClick={() => void remove()}>刪除</Button>
        <Button size="sm" icon={Merge} className="min-h-11!" disabled={busy} onClick={() => setTarget(picked[0])}>{picked.length > 1 ? '合併' : '改名'}</Button>
      </StickyBar>}
      <Sheet open={target !== null} onClose={() => setTarget(null)} title={picked.length > 1 ? '合併關鍵字' : '關鍵字改名'} footer={<><Button block variant="outline" onClick={() => setTarget(null)}>取消</Button><Button block busy={busy} disabled={!target?.trim()} onClick={() => void save(target!, '所有錄音都改好了')}>儲存</Button></>}>
        <div className="grid gap-4">
          <Field label={picked.length > 1 ? '合併成' : '改成'}>{props => <Input {...props} maxLength={MAX_KEYWORD_LENGTH} value={target || ''} onChange={event => setTarget(event.target.value)} />}</Field>
          {picked.length > 1 && <div className="flex flex-wrap gap-2">{picked.map(name => <Chip key={name} active={name === target} className="min-h-11" onClick={() => setTarget(name)}>{name}</Chip>)}</div>}
        </div>
      </Sheet>
    </div>
  );
}

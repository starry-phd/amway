import { useQuery } from '@tanstack/react-query';
import { Check, PencilLine, SpellCheck, Undo2, Volume2 } from 'lucide-react';
import { useState } from 'react';
import { formatBatteries } from '../../../../shared/battery';
import { textChange, type Correction, type CorrectionAction } from '../../../../shared/transcripts';
import { clock, relativeTime } from '../../../../shared/time';
import { api, url } from '../../../core/api';
import { useTracks } from '../../../core/query';
import { play } from '../../../player/engine';
import { Button, Chip, Empty, ErrorNote, Field, Sheet, Spinner, Tabs, Textarea } from '../../../ui';
import { confirm, toast } from '../../../ui/feedback';
import { refresh } from './data';

const STATUS = { pending_review: '等待審核', accepted: '已通過', supplemented: '已補充', revoked: '已退回' } as const;

/** 前後對照：只標出不一樣的字。 */
function Diff({ before, after }: { before: string; after: string }) {
  const { head, removed, added, tail } = textChange(before, after);
  return <p className="break-words text-lg leading-relaxed">{head}{removed && <del className="rounded bg-bad/15 px-0.5 text-bad">{removed}</del>}{added && <ins className="rounded bg-good/15 px-0.5 font-bold text-good no-underline">{added}</ins>}{tail}</p>;
}

function Item({ item, onSupplement }: { item: Correction; onSupplement: () => void }) {
  const track = useTracks().data?.find(entry => entry.id === item.trackId);
  const [busy, setBusy] = useState<CorrectionAction | null>(null);
  const review = async (action: 'accept' | 'revoke') => {
    if (action === 'revoke' && !await confirm({ title: '退回這筆修正？', confirm: '退回', danger: true, body: `會恢復成修正前的內容${item.reward > 0 && !item.rewardReversed ? `，並收回 ${formatBatteries(item.reward)} 顆電池` : ''}，同時通知${item.member}。` })) return;
    setBusy(action);
    try { await api.post(url`/api/manage/transcripts/corrections/${item.id}`, { action }); toast.ok(action === 'accept' ? '已通過' : '已退回'); } catch (error) { toast.error(error); } finally { setBusy(null); void refresh(); }
  };
  return (
    <li className="card p-4">
      <p className="mb-2 flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-muted"><b className="text-ink">{item.member}</b> · {relativeTime(item.createdAt)} · {item.title}</span>{item.status !== 'pending_review' && <Chip>{STATUS[item.status]}</Chip>}</p>
      <Diff before={item.before} after={item.after} />
      {item.finalText !== item.after && <p className="mt-2 break-words rounded-2xl bg-sunken px-3 py-2">管理員補充：{item.finalText}</p>}
      {!item.current && item.status !== 'revoked' && <p className="mt-2 text-sm text-muted">這一段後來又有人修正，目前顯示的是比較新的那一筆。</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" icon={Volume2} disabled={!track} onClick={() => track && void play(track, Math.max(0, item.start - 1))}>聽 {clock(item.start)}</Button>
        {item.status === 'pending_review' && <Button size="sm" icon={Check} busy={busy === 'accept'} onClick={() => review('accept')}>通過</Button>}
        {item.status !== 'revoked' && <><Button size="sm" variant="outline" icon={PencilLine} onClick={onSupplement}>補充</Button><Button size="sm" variant="outline" icon={Undo2} busy={busy === 'revoke'} onClick={() => review('revoke')}>退回</Button></>}
      </div>
    </li>
  );
}

function Supplement({ item, onClose }: { item: Correction; onClose: () => void }) {
  const [text, setText] = useState(item.finalText);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api.post(url`/api/manage/transcripts/corrections/${item.id}`, { action: 'supplement', text }); toast.ok('已儲存'); onClose(); } catch (error) { toast.error(error); } finally { setBusy(false); void refresh(); }
  };
  return (
    <Sheet open onClose={onClose} title="補充修正" footer={<Button block busy={busy} disabled={!text.trim() || text.trim() === item.finalText} onClick={save}>儲存，改用這個內容</Button>}>
      <Field label="這一段正確的內容">{props => <Textarea {...props} rows={6} maxLength={1000} className="text-lg" value={text} onChange={event => setText(event.target.value)} />}</Field>
    </Sheet>
  );
}

export function Corrections() {
  const [view, setView] = useState<'pending' | 'done'>('pending');
  const [editing, setEditing] = useState<Correction | null>(null);
  const { data, error, refetch } = useQuery({ queryKey: ['manage-corrections', view], staleTime: 0, queryFn: () => api.get<{ corrections: Correction[] }>(url`/api/manage/transcripts/corrections?view=${view}`).then(result => result.corrections) });
  return (
    <div className="grid grid-cols-1 gap-4">
      <Tabs value={view} onChange={setView} label="審核狀態" options={[{ value: 'pending', label: '等待審核' }, { value: 'done', label: '審核過的' }]} />
      {error && !data ? <ErrorNote error={error} onRetry={refetch} /> : !data ? <Spinner /> : data.length ? <ul className="grid grid-cols-1 gap-3">{data.map(item => <Item key={item.id} item={item} onSupplement={() => setEditing(item)} />)}</ul>
        : <Empty icon={SpellCheck} title={view === 'pending' ? '都審核完了' : '還沒有審核過的修正'} />}
      {editing && <Supplement item={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

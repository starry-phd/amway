import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import type { Release } from '../../../shared/changelog';
import { taiwanDay } from '../../../shared/time';
import { api, url } from '../../core/api';
import { queryClient, useMe } from '../../core/query';
import { Button, Field, IconButton, Input, Page, Sheet, Textarea } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { RELEASES } from './releases';

const KEY = ['changelog'];
const dateLabel = (date: string) => { const [year, month, day] = date.split('-').map(Number); return `${year} 年 ${month} 月 ${day} 日`; };

function Editor({ release, edited, onClose }: { release: Release; edited: boolean; onClose: () => void }) {
  const [form, setForm] = useState({ title: release.title, date: release.date, notes: release.notes.join('\n') });
  const [busy, setBusy] = useState(false);
  const shipped = RELEASES.some(item => item.id === release.id);
  const run = async (send: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await send(); await queryClient.invalidateQueries({ queryKey: KEY }); toast.ok(done); onClose(); } catch (error) { toast.error(error); setBusy(false); }
  };
  const save = () => run(() => api.put(url`/api/changelog/${release.id}`, { ...form, notes: form.notes.split('\n').map(line => line.trim()).filter(Boolean) }), '更新紀錄已經儲存');
  const remove = async () => {
    if (!await confirm({ title: shipped ? '恢復成原本的內容？' : '刪除這次更新紀錄？', body: shipped ? '你改過的文字會換回網站原本寫的。' : '刪除後大家就看不到了。', confirm: shipped ? '恢復' : '刪除', danger: true })) return;
    await run(() => api.delete(url`/api/changelog/${release.id}`), shipped ? '已經恢復' : '已經刪除');
  };
  return (
    <Sheet open onClose={onClose} title={release.title ? '編輯更新紀錄' : '新增更新紀錄'} wide
      footer={<>{edited && <Button block variant="outline" disabled={busy} onClick={() => void remove()}>{shipped ? '恢復原本的' : '刪除'}</Button>}<Button block busy={busy} onClick={() => void save()}>儲存</Button></>}>
      <div className="grid gap-4">
        <Field label="標題" required>{props => <Input {...props} value={form.title} maxLength={60} onChange={event => setForm({ ...form, title: event.target.value })} />}</Field>
        <Field label="日期" required>{props => <Input {...props} type="date" value={form.date} onChange={event => setForm({ ...form, date: event.target.value })} />}</Field>
        <Field label="更新內容" hint="一行寫一項" required>{props => <Textarea {...props} rows={9} value={form.notes} onChange={event => setForm({ ...form, notes: event.target.value })} />}</Field>
      </div>
    </Sheet>
  );
}

export default function Changelog() {
  const owner = useMe()?.role === 'owner';
  // 讀不到也沒關係，網站本身就帶著一份
  const edits = useQuery({ queryKey: KEY, queryFn: () => api.get<{ releases: Release[] }>('/api/changelog').then(data => data.releases) }).data || [];
  const [editing, setEditing] = useState<Release | null>(null);
  const changed = new Set(edits.map(release => release.id));
  const releases = [...edits, ...RELEASES.filter(release => !changed.has(release.id))].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <Page title="更新紀錄" actions={owner && <Button size="sm" icon={Plus} onClick={() => setEditing({ id: `r-${Date.now().toString(36)}`, date: taiwanDay(), title: '', notes: [] })}>新增</Button>}>
      <ol className="relative grid gap-5 border-l-2 border-line pl-5 sm:pl-7">
        {releases.map((release, i) => (
          <li key={release.id} className="relative">
            <span aria-hidden className={`absolute -left-[calc(1.25rem+7px)] top-6 size-3 rounded-full ring-4 ring-page sm:-left-[calc(1.75rem+7px)] ${i ? 'bg-line' : 'bg-brand'}`} />
            <article className={`card p-4 sm:p-6 ${i ? '' : 'bg-gradient-to-br from-tint to-surface'}`}>
              <header className="flex items-start gap-2">
                <div className="min-w-0 flex-1"><h2 className={i ? 'text-lg font-bold' : 'text-2xl font-extrabold text-brand-ink'}>{release.title}</h2><p className="text-sm text-muted">{dateLabel(release.date)}</p></div>
                {owner && <IconButton label={`編輯：${release.title}`} icon={Pencil} onClick={() => setEditing(release)} />}
              </header>
              <ul className="mt-3 grid list-disc gap-2 pl-5 marker:text-brand">{release.notes.map(note => <li key={note}>{note}</li>)}</ul>
            </article>
          </li>
        ))}
      </ol>
      {editing && <Editor release={editing} edited={changed.has(editing.id)} onClose={() => setEditing(null)} />}
    </Page>
  );
}

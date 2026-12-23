import { useQuery } from '@tanstack/react-query';
import { Hash, Plus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cleanKeyword, MAX_KEYWORD_LENGTH, MAX_KEYWORDS, plain, type TrackKeyword } from '../../../shared/catalog';
import type { TrackDetail } from '../../../shared/types';
import { api, url } from '../../core/api';
import { askLogin } from '../../core/login';
import { patchTrack, queryClient, refreshSession, useMe, useTracks } from '../../core/query';
import { Button, Card, Chip, ErrorNote, Input, Sheet, Spinner } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { homeLink } from '../home/filters';

type Result = { keywords: TrackKeyword[]; reward?: number };

/** 大家替這場錄音加的關鍵字，點了會列出有同樣關鍵字的錄音。 */
export function Keywords({ track }: { track: TrackDetail }) {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const canAdd = track.access === 'play';
  if (!track.keywords.length && !canAdd) return null;
  return (
    <Card title="關鍵字">
      <div className="flex flex-wrap gap-2">
        {track.keywords.map(name => <Chip key={name} href={homeLink({ kw: [name] })} icon={Hash} className="min-h-11 max-w-full"><span className="truncate">{name}</span></Chip>)}
        {canAdd && <Button size="sm" variant="outline" icon={Plus} className="min-h-11!" onClick={() => me ? setOpen(true) : askLogin('登入後就能加關鍵字，讓大家更容易找到這場錄音。')}>{track.keywords.length ? '新增' : '加第一個關鍵字'}</Button>}
      </div>
      {open && <Editor track={track} onClose={() => setOpen(false)} />}
    </Card>
  );
}

function Editor({ track, onClose }: { track: TrackDetail; onClose: () => void }) {
  const path = url`/api/tracks/${track.id}/keywords`;
  const { data = [], isPending, error, refetch } = useQuery({ queryKey: ['keywords', track.id], queryFn: () => api.get<Result>(path).then(result => result.keywords), staleTime: 0 });
  const { data: tracks } = useTracks();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const popular = useMemo(() => {
    const counts = new Map<string, number>();
    for (const name of (tracks || []).flatMap(item => item.keywords)) counts.set(name, (counts.get(name) || 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  }, [tracks]);
  const typed = plain(text);
  // 先建議大家已經用過的，同一件事才不會出現好幾種寫法
  const suggestions = popular.filter(name => plain(name).includes(typed) && !track.keywords.includes(name)).slice(0, 10);

  async function submit(send: () => Promise<Result>) {
    setBusy(true);
    setProblem(null);
    try {
      const { keywords, reward } = await send();
      queryClient.setQueryData(['keywords', track.id], keywords);
      patchTrack(track.id, { keywords: keywords.map(item => item.name) });
      setText('');
      if (reward) { toast.reward(`獲得 ${reward} 顆電池`); void refreshSession(); }
    } catch (error) { setProblem(error); } finally { setBusy(false); }
  }
  const add = (name: string) => cleanKeyword(name) && void submit(() => api.post<Result>(path, { keyword: name }));
  async function remove(name: string) {
    if (await confirm({ title: `刪除「${name}」？`, body: '這場錄音就不會再出現在這個關鍵字底下。', confirm: '刪除', danger: true })) void submit(() => api.delete<Result>(path, { keyword: name }));
  }
  const full = data.length >= MAX_KEYWORDS;
  const removable = data.filter(item => item.removable);
  return (
    <Sheet open onClose={onClose} title="新增關鍵字">
      {error ? <ErrorNote error={error} onRetry={refetch} /> : isPending ? <Spinner /> : (
        <div className="grid grid-cols-1 gap-6">
          {problem ? <ErrorNote error={problem} /> : null}
          {full ? <p>這場已經有 {MAX_KEYWORDS} 個關鍵字，不能再加了。</p> : <>
            <form className="flex gap-2" onSubmit={event => { event.preventDefault(); add(text); }}>
              <Input aria-label="關鍵字" placeholder="例如：設定目標" value={text} maxLength={MAX_KEYWORD_LENGTH} enterKeyHint="done" autoComplete="off" onChange={event => { setText(event.target.value); setProblem(null); }} />
              <Button type="submit" busy={busy} disabled={!cleanKeyword(text)} className="shrink-0">新增</Button>
            </form>
            {suggestions.length > 0 && <section><h3 className="mb-2 font-semibold">大家常用的</h3><div className="flex flex-wrap gap-2">{suggestions.map(name => <Chip key={name} icon={Plus} className="min-h-11" onClick={() => busy || add(name)}>{name}</Chip>)}</div></section>}
          </>}
          {removable.length > 0 && <section>
            <h3 className="mb-2 font-semibold">{track.canEdit ? '這場的關鍵字' : '我加的關鍵字'}</h3>
            <ul className="grid gap-2">{removable.map(({ name }) => <li key={name} className="flex items-center gap-2 rounded-2xl bg-sunken py-1 pl-4 pr-1"><span className="min-w-0 flex-1 truncate font-medium">{name}</span><Button size="sm" variant="ghost" icon={X} aria-label={`刪除 ${name}`} disabled={busy} onClick={() => void remove(name)}>刪除</Button></li>)}</ul>
          </section>}
        </div>
      )}
    </Sheet>
  );
}

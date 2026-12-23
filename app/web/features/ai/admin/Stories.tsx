import { useQuery } from '@tanstack/react-query';
import { BookOpenText, Pause, Play, RotateCcw, Users, Volume2 } from 'lucide-react';
import { useState } from 'react';
import { SHARED_OWNER, UNKNOWN_OWNER, type StoryClaim, type StoryDetail, type StoryState, type StoryTrack } from '../../../../shared/ai';
import { clock } from '../../../../shared/time';
import { api, url } from '../../../core/api';
import { queryClient, useTracks } from '../../../core/query';
import { play } from '../../../player/engine';
import { Button, Chip, cx, Empty, ErrorNote, ScrollRow, Select, Sheet, Spinner } from '../../../ui';
import { confirm, toast } from '../../../ui/feedback';

const KEY = ['manage-stories'];
const STATES: Record<StoryState, string> = { idle: '還沒開始', running: '分析中', approved: '已完成', stale: '逐字稿更新過，要重新分析', failed: '失敗' };
const OWNERS: Record<string, string> = { [SHARED_OWNER]: '共同經歷', [UNKNOWN_OWNER]: '無法確認' };

function Story({ story, onOpen }: { story: StoryTrack; onOpen: () => void }) {
  const [busy, setBusy] = useState('');
  const { state, done } = story;
  const act = async (action: 'start' | 'pause' | 'reset', message: string) => {
    setBusy(action);
    try { await api.post(url`/api/manage/stories/${story.trackId}`, { action, ...(action === 'start' && { pay: true, usd: story.usd }) }); toast.ok(message); } catch (error) { toast.error(error); } finally { setBusy(''); void queryClient.invalidateQueries({ queryKey: KEY }); }
  };
  const start = async () => {
    if (await confirm({ title: '分析這場的故事？', confirm: '同意付費，開始分析', body: `最高 US$${story.usd.toFixed(2)}。會在背景一段一段分析，中途可以暫停。` })) await act('start', '開始分析了');
  };
  const reset = async () => {
    if (await confirm({ title: '清除這場的分析？', confirm: '清除', danger: true, body: '重新分析完成前，這場不能提問，講師介紹也不會用到這場。你改過的歸屬會留著。' })) await act('reset', '已清除');
  };
  return (
    <li className="card grid grid-cols-1 gap-3 p-4">
      <div className="min-w-0">
        <p className="text-lg font-bold">{story.title}</p>
        <p className="text-muted">{story.speakers.join('、')}</p>
        <p className={cx('font-semibold', state === 'failed' ? 'text-bad' : state === 'approved' ? 'text-good' : 'text-brand-ink')}>{STATES[state]}{done > 0 && state !== 'approved' && <span className="font-normal text-muted"> · 分析到第 {done} 句</span>}</p>
        {story.error && <p className="break-words text-sm text-muted">{story.error}</p>}
        {!story.ready && <p className="text-sm text-muted">逐字稿完成後才能分析</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {done > 0 && <Button size="sm" variant="soft" icon={BookOpenText} onClick={onOpen}>看故事</Button>}
        {state === 'running' ? <Button size="sm" variant="outline" icon={Pause} busy={busy === 'pause'} onClick={() => act('pause', '已暫停')}>暫停</Button>
          : state !== 'approved' && <Button size="sm" icon={Play} busy={busy === 'start'} disabled={!story.ready} onClick={start}>{done ? '繼續分析' : '開始分析'}（需付費）</Button>}
        {state !== 'running' && done > 0 && <Button size="sm" variant="outline" icon={RotateCcw} busy={busy === 'reset'} onClick={reset}>清除重來</Button>}
      </div>
    </li>
  );
}

function Claims({ story, onClose }: { story: StoryTrack; onClose: () => void }) {
  const key = [...KEY, story.trackId];
  const track = useTracks().data?.find(item => item.id === story.trackId);
  const [only, setOnly] = useState('');
  const [saving, setSaving] = useState('');
  const { data, error, refetch } = useQuery({ queryKey: key, queryFn: () => api.get<StoryDetail>(url`/api/manage/stories/${story.trackId}`) });
  const owners = [...story.speakers, SHARED_OWNER, UNKNOWN_OWNER];
  const nameOf = (owner: string) => OWNERS[owner] || owner;
  const assign = async (claim: StoryClaim, owner: string) => {
    setSaving(claim.id);
    try { queryClient.setQueryData(key, await api.put<StoryDetail>(url`/api/manage/stories/${story.trackId}/claims/${claim.id}`, { owner })); toast.ok('已更新'); } catch (reason) { toast.error(reason); } finally { setSaving(''); }
  };
  const claims = data?.claims.filter(claim => !only || claim.owner === only) || [];
  return (
    <Sheet open onClose={onClose} title={story.title} wide>
      {error && !data ? <ErrorNote error={error} onRetry={refetch} /> : !data ? <Spinner /> : <>
        <ScrollRow className="mb-4" row="gap-2">{['', ...owners].map(owner => <Chip key={owner} active={only === owner} className="min-h-11" onClick={() => setOnly(owner)}>{owner ? nameOf(owner) : '全部'} {data.claims.filter(claim => !owner || claim.owner === owner).length}</Chip>)}</ScrollRow>
        {data.state !== 'approved' && <p className="mb-4 rounded-2xl bg-sunken px-4 py-3">整場分析完成後，才能修改是誰的故事。</p>}
        {claims.length ? <ul className="divide-y divide-line">{claims.map(claim => (
          <li key={claim.id} className="grid grid-cols-1 gap-2 py-4 first:pt-0">
            <p className="text-lg font-semibold">{claim.summary}</p>
            <p className="line-clamp-3 text-muted">「{claim.evidence}」</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="ghost" icon={Volume2} disabled={!track} onClick={() => track && void play(track, Math.max(0, claim.start - 1))}>聽 {clock(claim.start)}</Button>
              <div className="min-w-44 flex-1 sm:max-w-64"><Select aria-label="這是誰的故事" value={claim.owner} disabled={data.state !== 'approved' || saving === claim.id} onChange={event => void assign(claim, event.target.value)}>{owners.map(owner => <option key={owner} value={owner}>{nameOf(owner)}</option>)}</Select></div>
              {claim.edited && <Chip>改過</Chip>}
            </div>
          </li>
        ))}</ul> : <Empty icon={BookOpenText} title="沒有故事" />}
      </>}
    </Sheet>
  );
}

/** 多人演講先弄清楚每個故事是誰的，才開放提問。 */
export function Stories() {
  const [opened, setOpened] = useState<StoryTrack | null>(null);
  const { data, error, refetch } = useQuery({
    queryKey: KEY, queryFn: () => api.get<{ stories: StoryTrack[] }>('/api/manage/stories').then(result => result.stories), staleTime: 0,
    refetchInterval: query => query.state.data?.some(story => story.state === 'running') ? 60_000 : false
  });
  if (!data) return error ? <ErrorNote error={error} onRetry={refetch} /> : <Spinner />;
  if (!data.length) return <Empty icon={Users} title="沒有需要分析的多人演講" />;
  return <>
    <ul className="grid grid-cols-1 gap-3">{data.map(story => <Story key={story.trackId} story={story} onOpen={() => setOpened(story)} />)}</ul>
    {opened && <Claims story={opened} onClose={() => setOpened(null)} />}
  </>;
}

import { Hash, Plus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { cleanKeyword, MAX_KEYWORD_LENGTH, MAX_KEYWORDS, plain } from '../../../shared/catalog';
import type { TrackDetail } from '../../../shared/types';
import { api, url } from '../../core/api';
import { askLogin } from '../../core/login';
import { patchTrack, refreshSession, useMe, useTracks } from '../../core/query';
import { Button, Card, Chip, ConfirmHere, cx, Input } from '../../ui';
import { toast } from '../../ui/feedback';
import { homeLink } from '../home/filters';

type Result = Pick<TrackDetail, 'keywords' | 'myKeywords'> & { reward?: number };

/** 大家替這場錄音加的關鍵字，點了會列出有同樣關鍵字的錄音。新增和刪除都直接在這一塊做，不另外開視窗。 */
export function Keywords({ track }: { track: TrackDetail }) {
  const me = useMe();
  const { data: tracks } = useTracks();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState('');
  const popular = useMemo(() => {
    const counts = new Map<string, number>();
    for (const name of (tracks || []).flatMap(item => item.keywords)) counts.set(name, (counts.get(name) || 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  }, [tracks]);
  const canAdd = track.access === 'play';
  if (!track.keywords.length && !canAdd) return null;
  const typed = plain(text);
  // 先建議大家已經用過的，同一件事才不會出現好幾種寫法
  const suggestions = popular.filter(name => plain(name).includes(typed) && !track.keywords.includes(name)).slice(0, 6);

  const path = url`/api/tracks/${track.id}/keywords`;
  async function save(sent: Promise<Result>) {
    setBusy(true);
    try {
      const { reward, ...now } = await sent;
      patchTrack(track.id, now);
      setText('');
      setRemoving('');
      if (reward) { toast.reward(`獲得 ${reward} 顆電池`); void refreshSession(); }
    } catch (error) { toast.error(error); } finally { setBusy(false); }
  }
  const add = (name: string) => { if (!busy && cleanKeyword(name)) void save(api.post<Result>(path, { keyword: name })); };
  return (
    <Card title="關鍵字">
      <div className="grid grid-cols-1 gap-4">
        {track.keywords.length > 0 && <div className="flex flex-wrap gap-2">{track.keywords.map(name => track.myKeywords.includes(name)
          ? <span key={name} className={cx('ui-chip inline-flex min-h-11 max-w-full items-center rounded-full bg-tint text-sm font-medium transition', removing === name ? 'text-bad outline-2 outline-offset-2 outline-bad' : 'text-brand-ink')}>
              <Link href={homeLink({ kw: [name] })} className="flex min-h-11 min-w-0 items-center gap-1.5 pl-3.5"><Hash className="size-4 shrink-0" aria-hidden /><span className="truncate">{name}</span></Link>
              <button type="button" aria-label={`刪除「${name}」`} aria-expanded={removing === name} disabled={busy} onClick={() => setRemoving(name)} className="grid size-11 shrink-0 place-items-center"><X className="size-4" aria-hidden /></button>
            </span>
          : <Chip key={name} href={homeLink({ kw: [name] })} icon={Hash} className="min-h-11 max-w-full"><span className="truncate">{name}</span></Chip>)}</div>}
        {removing && <ConfirmHere key={removing} danger yes="刪除" busy={busy} onYes={() => void save(api.delete<Result>(path, { keyword: removing }))} onNo={() => setRemoving('')}>刪除「{removing}」？</ConfirmHere>}
        {!canAdd ? null : !me ? <div><Button size="sm" variant="outline" icon={Plus} className="min-h-11!" onClick={() => askLogin('登入後就能加關鍵字，讓大家更容易找到這場錄音。')}>{track.keywords.length ? '新增' : '加第一個關鍵字'}</Button></div>
          : track.keywords.length >= MAX_KEYWORDS ? <p className="text-sm text-muted">已經有 {MAX_KEYWORDS} 個關鍵字，不能再加了</p> : <>
            <form className="flex gap-2" onSubmit={event => { event.preventDefault(); add(text); }}>
              <Input aria-label="加一個關鍵字" placeholder="加一個關鍵字" value={text} maxLength={MAX_KEYWORD_LENGTH} enterKeyHint="done" autoComplete="off" className="min-w-0" onChange={event => setText(event.target.value)} />
              <Button type="submit" busy={busy && !removing} disabled={!cleanKeyword(text)} className="shrink-0">新增</Button>
            </form>
            {suggestions.length > 0 && <div><h3 className="mb-2 text-sm text-muted">大家常用的</h3><div className="flex flex-wrap gap-2">{suggestions.map(name => <Chip key={name} icon={Plus} className="min-h-11 max-w-full" onClick={() => add(name)}><span className="truncate">{name}</span></Chip>)}</div></div>}
          </>}
      </div>
    </Card>
  );
}

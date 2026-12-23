import { BatteryCharging, MessageCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocationProperty } from 'wouter/use-browser-location';
import type { TrackDetail } from '../../../shared/types';
import { formatBatteries } from '../../../shared/battery';
import { useMe } from '../../core/query';
import { saved } from '../../core/store';
import { Card, Chip, Empty, ErrorNote, Skeleton } from '../../ui';
import { toast } from '../../ui/feedback';
import { CommentItem } from './CommentItem';
import { Composer } from './Composer';
import { useComments } from './data';
import { threads, type Sort } from './threads';

/** 網址指到某一則心得（#c-代碼）或心得區（#comments）時捲過去，並讓那一則亮一下。 */
function useHashTarget(ready: boolean) {
  const hash = useLocationProperty(() => location.hash);
  const [lit, setLit] = useState('');
  useEffect(() => {
    if (!ready || !hash) return;
    let id = hash.slice(1);
    try { id = decodeURIComponent(id); } catch { /* 網址不完整就照原樣找 */ }
    const isComment = id.startsWith('c-');
    if (!document.getElementById(id)) { if (isComment) toast.error('這則心得已經被刪除了'); return; }
    // 圖片和其他區塊晚一點才長高，會把位置推走，所以多捲幾次；使用者自己動了就不再搶
    let moved = false;
    const release = () => { moved = true; };
    const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
    events.forEach(name => addEventListener(name, release, { passive: true, once: true }));
    const timers = [0, 250, 700, 1400].map(ms => setTimeout(() => { if (!moved) document.getElementById(id)?.scrollIntoView({ block: isComment ? 'center' : 'start' }); }, ms));
    if (isComment) setLit(id.slice(2));
    timers.push(setTimeout(() => setLit(''), 3500));
    return () => { timers.forEach(clearTimeout); events.forEach(name => removeEventListener(name, release)); };
  }, [ready, hash]);
  return lit;
}

/** 心得與回覆。 */
export function Comments({ track }: { track: TrackDetail }) {
  const me = useMe();
  const { data, error, refetch } = useComments(track.id);
  const [sort, setSort] = useState<Sort>(() => saved.get('echo_comment_sort', 'new'));
  const lit = useHashTarget(Boolean(data));
  const list = useMemo(() => threads(data || [], sort), [data, sort]);
  const byId = useMemo(() => new Map(data?.map(comment => [comment.id, comment])), [data]);
  const names = useMemo(() => [...new Set([...track.speakers, ...(data || []).map(comment => comment.author.name)])].filter(name => name !== me?.name), [data, track.speakers, me?.name]);
  const choose = (value: Sort) => { saved.set('echo_comment_sort', value); setSort(value); };
  const canEarn = me && track.commentReward > 0 && track.access === 'play' && data && !data.some(comment => comment.mine && !comment.replyToId);
  return (
    <div id="comments" className="scroll-mt-20">
      <Card title={<span className="whitespace-nowrap">心得{data && data.length > 0 && <span className="ml-1.5 text-muted tabular-nums">{data.length}</span>}</span>}
        actions={list.length > 1 && <span className="flex gap-1.5">{([['new', '最新'], ['top', '最多讚']] as const).map(([value, label]) => <Chip key={value} active={sort === value} className="min-h-11" onClick={() => choose(value)}>{label}</Chip>)}</span>}>
        {track.access === 'play' && <div className="mb-5">
          {canEarn && <p className="mb-3 flex items-center gap-2 rounded-2xl bg-tint px-4 py-3 font-semibold text-brand-ink"><BatteryCharging className="size-6 shrink-0" aria-hidden />{track.listen?.completed ? '寫下心得' : '聽完並寫下心得'}，可以拿到 {formatBatteries(track.commentReward)} 顆電池</p>}
          <Composer key={track.id} track={track} names={names} />
        </div>}
        {error && !data ? <ErrorNote error={error} onRetry={refetch} />
          : !data ? <div className="grid grid-cols-1 gap-4"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
          : !list.length ? <Empty icon={MessageCircle} title="還沒有人留下心得">{track.access === 'play' ? '哪一句話最打動你？當第一個分享的人。' : undefined}</Empty>
          : <ul className="grid grid-cols-1 gap-3">
            {list.map(({ root, replies }) => (
              <li key={root.id} className="border-t border-line pt-3 first:border-0 first:pt-0">
                <CommentItem track={track} comment={root} names={names} lit={lit === root.id} />
                {replies.length > 0 && <ul className="ml-5 mt-1 grid grid-cols-1 gap-1 border-l-2 border-line pl-4 sm:ml-[1.4rem] sm:pl-6">
                  {replies.map(reply => <li key={reply.id}><CommentItem track={track} comment={reply} names={names} lit={lit === reply.id} replyingTo={reply.replyToId !== root.id ? byId.get(reply.replyToId!)?.author.name : undefined} /></li>)}
                </ul>}
              </li>
            ))}
          </ul>}
      </Card>
    </div>
  );
}

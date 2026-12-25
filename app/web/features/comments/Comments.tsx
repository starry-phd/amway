import { MessageCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { TrackDetail } from '../../../shared/types';
import { saved } from '../../core/store';
import { Chip, Empty, ErrorNote, Skeleton } from '../../ui';
import { useHashTarget } from '../shared/hashTarget';
import { CommentItem } from './CommentItem';
import { useComments } from './data';
import { threads, type Sort } from './threads';

/** 大家寫的心得與回覆。輸入的框在 talk/Talk.tsx，和問 AI 共用。 */
export function Comments({ track, names }: { track: TrackDetail; names: string[] }) {
  const { data, error, refetch } = useComments(track.id);
  const [sort, setSort] = useState<Sort>(() => saved.get('echo_comment_sort', 'new'));
  const lit = useHashTarget(Boolean(data), 'comments', '這則心得已經被刪除了');
  const list = useMemo(() => threads(data || [], sort), [data, sort]);
  const byId = useMemo(() => new Map(data?.map(comment => [comment.id, comment])), [data]);
  const choose = (value: Sort) => { saved.set('echo_comment_sort', value); setSort(value); };
  if (error && !data) return <ErrorNote error={error} onRetry={refetch} />;
  if (!data) return <div className="grid grid-cols-1 gap-4"><Skeleton className="h-24" /><Skeleton className="h-24" /></div>;
  if (!list.length) return <Empty icon={MessageCircle} title="還沒有人留下心得">{track.access === 'play' ? '哪一句話最打動你？當第一個分享的人。' : undefined}</Empty>;
  return (
    <>
      {list.length > 1 && <div className="mb-4 flex gap-1.5">{([['new', '最新'], ['top', '最多讚']] as const).map(([value, label]) => <Chip key={value} active={sort === value} className="min-h-11" onClick={() => choose(value)}>{label}</Chip>)}</div>}
      <ul className="grid grid-cols-1 gap-3">
        {list.map(({ root, replies }) => (
          <li key={root.id} className="border-t border-line pt-3 first:border-0 first:pt-0">
            <CommentItem track={track} comment={root} names={names} lit={lit === root.id} />
            {replies.length > 0 && <ul className="ml-5 mt-1 grid grid-cols-1 gap-1 border-l-2 border-line pl-4 sm:ml-[1.4rem] sm:pl-6">
              {replies.map(reply => <li key={reply.id}><CommentItem track={track} comment={reply} names={names} lit={lit === reply.id} replyingTo={reply.replyToId !== root.id ? byId.get(reply.replyToId!)?.author.name : undefined} /></li>)}
            </ul>}
          </li>
        ))}
      </ul>
    </>
  );
}

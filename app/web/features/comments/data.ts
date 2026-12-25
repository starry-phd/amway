import { useQuery } from '@tanstack/react-query';
import type { Comment, CommentSaved } from '../../../shared/discussion';
import type { Person, Track } from '../../../shared/types';
import { api, url } from '../../core/api';
import { keys, patchTrack, queryClient, refreshSession, useMe } from '../../core/query';
import { toast } from '../../ui/feedback';

export const useComments = (trackId: string, enabled = true) => useQuery({
  queryKey: keys.comments(trackId), enabled, staleTime: 30_000, queryFn: () => api.get<{ comments: Comment[] }>(url`/api/tracks/${trackId}/comments`).then(data => data.comments)
});
/** 可以 @ 的會員，開始打 @ 才去讀。 */
export function useMentions(enabled: boolean) {
  const me = useMe();
  return useQuery({ queryKey: ['mentions'], enabled: enabled && Boolean(me), staleTime: 10 * 60_000, queryFn: () => api.get<{ people: Person[] }>('/api/mentions').then(data => data.people) }).data || [];
}

/** 改快取裡的留言，錄音卡上的則數一起更新。 */
function change(trackId: string, update: (comments: Comment[]) => Comment[]) {
  const comments = queryClient.setQueryData<Comment[]>(keys.comments(trackId), list => list && update(list));
  if (comments) patchTrack(trackId, { comments: comments.length });
}
const patch = (trackId: string, id: string, next: Partial<Comment>) => change(trackId, list => list.map(comment => comment.id === id ? { ...comment, ...next } : comment));

export async function post(track: Track, content: string, replyToId: string | null, name?: string) {
  const { comment, reward, waiting } = await api.post<CommentSaved>(url`/api/tracks/${track.id}/comments`, { content, replyToId, name });
  change(track.id, list => [comment, ...list]);
  if (reward) { toast.reward(`謝謝分享，獲得 ${reward} 顆電池`); void refreshSession(); }
  else toast.ok(waiting ? `已送出。聽完這場錄音就會拿到 ${waiting} 顆電池` : '已送出');
  return comment;
}

export async function edit(trackId: string, id: string, content: string) {
  patch(trackId, id, await api.put<Partial<Comment>>(url`/api/comments/${id}`, { content }));
  toast.ok('已更新');
}

/** 刪掉了就回 true。 */
export async function remove(trackId: string, comment: Comment) {
  try {
    const { returned } = await api.delete<{ returned: number }>(url`/api/comments/${comment.id}`);
    change(trackId, list => list.filter(item => item.id !== comment.id).map(item => item.replyToId === comment.id ? { ...item, replyToId: comment.replyToId } : item));
    toast.ok(returned ? `已刪除，收回 ${returned} 顆電池` : '已刪除');
    if (returned) void refreshSession();
    return true;
  } catch (error) { toast.error(error); return false; }
}

export async function like(trackId: string, { id, liked, likes }: Comment) {
  patch(trackId, id, { liked: !liked, likes: likes + (liked ? -1 : 1) });
  try {
    const result = await api.put<{ likes: number; reward: number }>(url`/api/comments/${id}/like`, { on: !liked }, { trackId });
    patch(trackId, id, { likes: result.likes });
    if (result.reward) { toast.reward(`獲得 ${result.reward} 顆電池`); void refreshSession(); }
  } catch (error) { patch(trackId, id, { liked, likes }); toast.error(error); }
}

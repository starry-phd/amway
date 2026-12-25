import type { Track } from '../../../shared/types';
import { api, url } from '../../core/api';
import { askLogin } from '../../core/login';
import { keys, patchTrack, queryClient, refreshSession } from '../../core/query';
import type { SessionInfo } from '../../../shared/types';
import { cue } from '../../skins/cue';
import { toast } from '../../ui/feedback';

/** 按讚、收藏、評分：先改畫面再送出，失敗就改回來。reward 是這次拿到的電池。 */
type Reaction = { reward?: number };
export const signedIn = () => Boolean(queryClient.getQueryData<SessionInfo>(keys.session)?.me);

async function react(track: Track, change: Partial<Track>, send: () => Promise<Reaction>) {
  const before = Object.fromEntries(Object.keys(change).map(key => [key, track[key as keyof Track]])) as Partial<Track>;
  patchTrack(track.id, change);
  try {
    const { reward } = await send();
    if (reward) { toast.reward(`獲得 ${reward} 顆電池`); void refreshSession(); }
  } catch (error) { patchTrack(track.id, before); toast.error(error); }
}

export function toggleLike(track: Track) {
  cue(track.liked ? 'unlike' : 'like');
  return react(track, { liked: !track.liked, likes: track.likes + (track.liked ? -1 : 1) }, () => api.put<Reaction>(url`/api/tracks/${track.id}/like`, { on: !track.liked }));
}

export function toggleFavorite(track: Track) {
  if (!signedIn()) return askLogin('登入後就能收藏，換手機也找得到。');
  const on = !track.favorited;
  cue(on ? 'favorite' : 'unlike');
  // 收藏頁上的卡片一取消就不見了，按錯要能馬上放回來
  if (!on) toast.ok('已取消收藏', { label: '復原', run: () => void toggleFavorite({ ...track, favorited: false }) });
  return react(track, { favorited: on }, () => api.put<Reaction>(url`/api/tracks/${track.id}/favorite`, { on }));
}

export function rate(track: Track, score: number) {
  cue('rate', { level: score });
  const count = track.ratingCount + (track.myRating ? 0 : 1);
  const rating = Math.round((track.rating * track.ratingCount - track.myRating + score) / count * 10) / 10;
  return react(track, { myRating: score, ratingCount: count, rating }, () => api.put<Reaction>(url`/api/tracks/${track.id}/rating`, { score }));
}

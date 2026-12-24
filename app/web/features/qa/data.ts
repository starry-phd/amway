import { useQuery } from '@tanstack/react-query';
import type { QaAnswered, QaBoard, QaEntry, QaScope } from '../../../shared/ai';
import { api, RequestError, url } from '../../core/api';
import { queryClient, refreshSession, useMe } from '../../core/query';
import { toast } from '../../ui/feedback';
import { refreshBatteries } from '../battery/data';

/** 哪一位講師的留言板、從哪一場錄音打開的（講師頁是空的）。 */
export type Place = { speaker: string; trackId: string };
const key = ({ speaker, trackId }: Place) => ['qa', speaker, trackId];

/** 有問題還在回答時，每 15 秒看一次好了沒（換頁或斷線後回來也接得上）。 */
export function useBoard(place: Place, enabled: boolean) {
  const me = useMe();
  return useQuery({
    queryKey: [...key(place), me?.id ?? ''], enabled,
    queryFn: () => api.get<QaBoard>(url`/api/speakers/${place.speaker}/qa` + (place.trackId ? url`?track=${place.trackId}` : ''), { trackId: place.trackId }),
    refetchInterval: query => query.state.data?.entries.some(entry => entry.status === 'pending') ? 15_000 : false
  });
}

const change = (place: Place, update: (board: QaBoard) => QaBoard) => queryClient.setQueriesData<QaBoard>({ queryKey: key(place) }, board => board && update(board));
const patchAnswer = (place: Place, id: string, next: Partial<NonNullable<QaEntry['answer']>>) =>
  change(place, board => ({ ...board, entries: board.entries.map(entry => entry.answer?.id === id ? { ...entry, answer: { ...entry.answer, ...next } } : entry) }));

export type Question = { question: string; scope: QaScope; cost: number; follow?: string; again?: string; pay: boolean };

/** 送出問題並等回答。回答要十幾秒，這段時間斷線的話，伺服器還是會做完，所以改成重新讀取，回傳 null。 */
export async function ask(place: Place, question: Question): Promise<QaEntry | null> {
  try {
    const { entry, status } = await api.post<QaAnswered>(url`/api/speakers/${place.speaker}/qa`, { ...question, trackId: place.trackId || undefined }, { trackId: place.trackId });
    change(place, board => ({ ...board, status, entries: [entry, ...board.entries.filter(item => item.id !== entry.id)] }));
    return entry;
  } catch (error) {
    void queryClient.invalidateQueries({ queryKey: key(place) });
    if (error instanceof RequestError && error.status === 0 && navigator.onLine) return null;
    throw error;
  } finally {
    if (question.cost) void refreshBatteries();
  }
}

export async function like(place: Place, { id, liked, likes }: { id: string; liked: boolean; likes: number }) {
  patchAnswer(place, id, { liked: !liked, likes: likes + (liked ? -1 : 1) });
  try {
    const result = await api.put<{ likes: number; reward: number }>(url`/api/comments/${id}/like`, { on: !liked }, { trackId: place.trackId });
    patchAnswer(place, id, { likes: result.likes });
    if (result.reward) { toast.reward(`獲得 ${result.reward} 顆電池`); void refreshSession(); }
  } catch (error) { patchAnswer(place, id, { liked, likes }); toast.error(error); }
}

export async function remove(place: Place, id: string) {
  try {
    await api.delete(url`/api/comments/${id}`);
    change(place, board => ({ ...board, entries: board.entries.filter(entry => entry.id !== id).map(entry => entry.follows === id ? { ...entry, follows: null } : entry) }));
    toast.ok('已刪除');
  } catch (error) { toast.error(error); }
}

/** 追問接在原本的問題後面排成一串；整串照最後一次提問的時間排，新的在前。 */
export function conversations(entries: QaEntry[]): QaEntry[][] {
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const groups = new Map<string, QaEntry[]>();
  for (const entry of [...entries].sort((a, b) => a.at - b.at)) {
    let root = entry;
    for (let up = byId.get(root.follows || ''); up && up !== entry; up = byId.get(root.follows || '')) root = up;
    groups.set(root.id, [...groups.get(root.id) || [], entry]);
  }
  return [...groups.values()].sort((a, b) => b.at(-1)!.at - a.at(-1)!.at);
}

const STARTERS = ['新人第一步應該先做什麼？', '被拒絕的時候，怎麼調整心情？', '怎麼開口邀朋友來聽演講？', '忙碌的時候怎麼安排時間？', '想放棄的時候，是什麼讓你堅持下來？'];
/** 不知道問什麼的時候可以直接點的問題；有關鍵字就先問這場講的主題。 */
export const starters = (keywords: string[], here: boolean) => [...here ? ['這場演講最重要的三個重點是什麼？'] : [], ...keywords.slice(0, 2).map(word => `關於「${word}」，你最想提醒我們什麼？`), ...STARTERS].slice(0, 6);

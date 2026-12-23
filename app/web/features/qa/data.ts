import { useQuery } from '@tanstack/react-query';
import type { QaAnswered, QaScope, QaView } from '../../../shared/ai';
import { api, RequestError, url } from '../../core/api';
import { keys, queryClient, useMe } from '../../core/query';
import { refreshBatteries } from '../battery/data';

const key = (trackId: string) => ['qa', trackId];

/** 有我的問題還在回答時，每 15 秒看一次好了沒（換頁或斷線後回來也接得上）。 */
export function useQa(trackId: string, enabled: boolean) {
  const me = useMe();
  return useQuery({
    queryKey: [...key(trackId), me?.id ?? ''], enabled, queryFn: () => api.get<QaView>(url`/api/qa/${trackId}`),
    refetchInterval: query => query.state.data?.entries.some(entry => entry.mine && entry.status === 'pending') ? 15_000 : false
  });
}

export type Question = { question: string; scope: QaScope; speaker: string; cost: number; again?: string };

/** 送出問題並等回答。回答要十幾秒，這段時間斷線的話，伺服器還是會做完，所以改成重新讀取。 */
export async function ask(trackId: string, question: Question): Promise<QaAnswered | null> {
  try {
    return await api.post<QaAnswered>(url`/api/qa/${trackId}`, question);
  } catch (error) {
    if (error instanceof RequestError && error.status === 0 && navigator.onLine) return null;
    throw error;
  } finally {
    void Promise.all([queryClient.invalidateQueries({ queryKey: key(trackId) }), queryClient.invalidateQueries({ queryKey: keys.comments(trackId) })]);
    if (question.cost) void refreshBatteries();
  }
}

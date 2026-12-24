import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { BatteryFilter, BatteryHistory, BatteryOverview, BatteryRules } from '../../../shared/batteryApi';
import { api, url } from '../../core/api';
import { queryClient, refreshSession, useMe } from '../../core/query';

/** 電池規則的數字；任何人都讀得到，教學頁也可以用。 */
export const useRules = () => useQuery({ queryKey: ['battery-rules'], queryFn: () => api.get<BatteryRules>('/api/batteries/rules'), staleTime: 10 * 60_000 });

export const useBatteries = () => {
  const me = useMe();
  return useQuery({ queryKey: ['batteries', me?.id], queryFn: () => api.get<BatteryOverview>('/api/batteries'), enabled: Boolean(me), staleTime: 0 });
};

export const useBatteryHistory = (type: BatteryFilter) => useInfiniteQuery({
  queryKey: ['batteries', 'history', type], initialPageParam: '', staleTime: 0,
  queryFn: ({ pageParam }) => api.get<BatteryHistory>(url`/api/batteries/history?type=${type}&before=${pageParam}`), getNextPageParam: page => page.next || undefined
});

/** 餘額變動後，「我的」、電池頁、收支紀錄一起更新。 */
export const refreshBatteries = () => Promise.all([refreshSession(), queryClient.invalidateQueries({ queryKey: ['batteries'] })]);

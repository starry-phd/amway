import { useQuery } from '@tanstack/react-query';
import type { MemberDetail, MemberRow, Overview, RankRequest } from '../../../shared/manage';
import { taiwanDay } from '../../../shared/time';
import { api, url } from '../../core/api';
import { queryClient } from '../../core/query';

export const useOverview = () => useQuery({ queryKey: ['manage', 'overview'], queryFn: () => api.get<Overview>('/api/manage/overview') });
export const useRankRequests = () => useQuery({ queryKey: ['manage', 'ranks'], queryFn: () => api.get<{ requests: RankRequest[] }>('/api/manage/ranks').then(data => data.requests) });
export const useMembers = () => useQuery({ queryKey: ['manage', 'members'], queryFn: () => api.get<{ members: MemberRow[] }>('/api/manage/members').then(data => data.members) });
const memberKey = (id: string) => ['member', id];
export const useMember = (id: string) => useQuery({ queryKey: memberKey(id), queryFn: () => api.get<MemberDetail>(url`/api/manage/members/${id}`), gcTime: 0 });

/** 會員資料存好以後，直接用伺服器回來的內容更新畫面，不必整份名單重讀。 */
export function memberSaved(detail: MemberDetail) {
  queryClient.setQueryData(memberKey(detail.person.id), detail);
  queryClient.setQueryData<MemberRow[]>(['manage', 'members'], rows => rows?.map(row => row.person.id === detail.person.id ? { ...row, ...detail } : row));
  for (const key of ['overview', 'ranks']) void queryClient.invalidateQueries({ queryKey: ['manage', key] });
}
export const refreshManage = () => queryClient.invalidateQueries({ queryKey: ['manage'] });

/** 手機用系統的分享選單存檔或傳出去，電腦直接下載。 */
export async function saveCsv(csv: string, name: string) {
  const file = new File([csv], `繁星回聲_${name}_${taiwanDay()}.csv`, { type: 'text/csv' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }); } catch (error) { if ((error as Error).name === 'AbortError') return; }
  }
  const address = URL.createObjectURL(file);
  Object.assign(document.createElement('a'), { href: address, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}

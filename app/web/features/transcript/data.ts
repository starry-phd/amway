import { useQuery } from '@tanstack/react-query';
import type { TranscriptView } from '../../../shared/transcripts';
import { api, url } from '../../core/api';
import { queryClient, useMe } from '../../core/query';

const key = (trackId: string) => ['transcript', trackId];

/** 製作中的逐字稿每分鐘看一次好了沒。 */
export function useTranscript(trackId: string, enabled: boolean) {
  const me = useMe();
  return useQuery({
    queryKey: [...key(trackId), me?.id ?? ''], enabled, staleTime: 5 * 60_000, queryFn: () => api.get<TranscriptView>(url`/api/transcripts/${trackId}`),
    refetchInterval: query => query.state.data?.state === 'working' ? 60_000 : false
  });
}
export const refreshTranscript = (trackId: string) => queryClient.invalidateQueries({ queryKey: key(trackId) });

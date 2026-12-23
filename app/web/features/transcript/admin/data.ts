import { useQuery } from '@tanstack/react-query';
import type { TranscriptAdminData } from '../../../../shared/transcripts';
import { api } from '../../../core/api';
import { queryClient } from '../../../core/query';

const KEY = ['manage-transcripts'];
export const isActive = (status: string) => status === 'queued' || status === 'processing';

export const useTranscriptAdmin = () => useQuery({
  queryKey: KEY, queryFn: () => api.get<TranscriptAdminData>('/api/manage/transcripts'), staleTime: 0,
  refetchInterval: query => query.state.data?.rows.some(row => isActive(row.status)) ? 60_000 : false
});
export const refresh = () => Promise.all([KEY, ['manage-corrections'], ['transcript']].map(queryKey => queryClient.invalidateQueries({ queryKey })));

import { QueryClient, useQuery, type QueryKey } from '@tanstack/react-query';
import type { SessionInfo, Track, TrackDetail } from '../../shared/types';
import { api, RequestError, url } from './api';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, gcTime: 30 * 60_000, refetchOnWindowFocus: false, retry: (count, error) => count < 2 && !(error instanceof RequestError && error.status >= 400 && error.status < 500) } }
});

export const keys = { session: ['session'], tracks: ['tracks'], hiddenSpeakers: ['hidden-speakers'], track: (id: string) => ['track', id], comments: (id: string) => ['comments', id], notifications: ['notifications'] } satisfies Record<string, QueryKey | ((id: string) => QueryKey)>;

const session = { queryKey: keys.session, queryFn: () => api.get<SessionInfo>('/api/session'), staleTime: 5 * 60_000 };
const tracks = { queryKey: keys.tracks, queryFn: () => api.get<{ tracks: Track[] }>('/api/tracks').then(data => data.tracks) };
/** 打開網站時，不等介面下載好就先要資料。 */
export const warmUp = () => { void queryClient.prefetchQuery(session); void queryClient.prefetchQuery(tracks); };

export const useSession = () => useQuery(session);
/** 目前登入的會員；還在讀取或沒登入都是 null。 */
export const useMe = () => useSession().data?.me ?? null;

export const useTracks = () => useQuery(tracks);
export const useTrack = (id: string) => useQuery({
  queryKey: keys.track(id), queryFn: () => api.get<TrackDetail>(url`/api/tracks/${id}`), enabled: Boolean(id),
  placeholderData: () => {
    const track = queryClient.getQueryData<Track[]>(keys.tracks)?.find(item => item.id === id);
    return track && { ...track, myKeywords: [], description: '', videos: [], slides: [], files: [], socials: [], uploader: null };
  }
});

/** 按讚、收藏這類小改動：先改畫面，清單和詳細頁一起更新。 */
export function patchTrack(id: string, change: Partial<Track> | ((track: Track) => Partial<Track>)) {
  const apply = <T extends Track>(track: T): T => ({ ...track, ...(typeof change === 'function' ? change(track) : change) });
  queryClient.setQueryData<Track[]>(keys.tracks, list => list?.map(track => track.id === id ? apply(track) : track));
  queryClient.setQueryData<TrackDetail>(keys.track(id), track => track && apply(track));
}

/** 登入、登出、換角色後，所有資料都要重讀。 */
export const refreshAll = () => queryClient.invalidateQueries();
export const refreshSession = () => queryClient.invalidateQueries({ queryKey: keys.session });
export const refreshTracks = () => Promise.all([queryClient.invalidateQueries({ queryKey: keys.tracks }), queryClient.invalidateQueries({ queryKey: ['track'] })]);

import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { Category } from '../../../shared/catalog';
import type { EditableTrack, StudioOptions, StudioTrack, TrackInput } from '../../../shared/studio';
import type { LanguageHint } from '../../../shared/transcripts';
import type { Track } from '../../../shared/types';
import { api, url } from '../../core/api';
import { queryClient, refreshTracks, useTracks } from '../../core/query';
import { saved } from '../../core/store';
import type { NewCover } from './CoverPicker';

export const useStudioTracks = () => useQuery({ queryKey: ['studio', 'tracks'], queryFn: () => api.get<{ tracks: StudioTrack[] }>('/api/studio/tracks').then(data => data.tracks) });
export const useStudioOptions = () => useQuery({ queryKey: ['studio', 'options'], queryFn: () => api.get<StudioOptions>('/api/studio/options') });
export const useCategories = () => useQuery({ queryKey: ['categories'], queryFn: () => api.get<{ categories: Category[] }>('/api/categories').then(data => data.categories) });
/** 每次打開都重新讀，才不會用舊內容蓋掉別人剛改的。 */
export const useEditable = (id: string) => useQuery({ queryKey: ['studio', 'track', id], queryFn: () => api.get<EditableTrack>(url`/api/studio/tracks/${id}`), enabled: Boolean(id), gcTime: 0, staleTime: Infinity });
/** 錄音是什麼語言，轉錄逐字稿時參考。 */
export const useLanguage = (id: string) => useQuery({ queryKey: ['studio', 'language', id], queryFn: () => api.get<{ language: LanguageHint }>(url`/api/transcripts/${id}/language`).then(data => data.language), enabled: Boolean(id), gcTime: 0 });

export const refreshStudio = () => Promise.all([...['tracks', 'options'].map(key => queryClient.invalidateQueries({ queryKey: ['studio', key] })), queryClient.invalidateQueries({ queryKey: ['categories'] }), refreshTracks()]);

/** 輸入建議：現有的講師與關鍵字，用得多的排前面；順便記得每位講師最近一場的錄音，用來帶入獎銜和封面。 */
export function useSuggestions() {
  const { data } = useTracks();
  return useMemo(() => {
    const latest = new Map<string, Track>();
    const speakers = new Map<string, number>();
    const keywords = new Map<string, number>();
    for (const track of data || []) {
      for (const name of track.speakers) { speakers.set(name, (speakers.get(name) || 0) + 1); if (!latest.has(name)) latest.set(name, track); }
      for (const name of track.keywords) keywords.set(name, (keywords.get(name) || 0) + 1);
    }
    const ranked = (counts: Map<string, number>) => [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
    const series = [...new Set((data || []).map(track => track.series).filter(Boolean))];
    return { speakers: ranked(speakers), keywords: ranked(keywords), series, latest };
  }, [data]);
}

/** 填到一半的內容存在這台裝置，關掉再打開還在。operationId 固定，重送也只會建立一筆。 */
export type Draft = { operationId: string; input: TrackInput; cover: NewCover | null };
export const drafts = {
  key: (member: string, form: string) => `echo_draft:${member}:${form}`,
  read: (key: string) => saved.get<Draft | null>(key, null),
  write: (key: string, draft: Draft | null) => saved.set(key, draft)
};

export const rankLabel = (rank: string) => rank === '無' ? '公開' : rank === '鑽石級以上' ? rank : `${rank}以上`;

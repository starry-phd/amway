import { useQuery } from '@tanstack/react-query';
import { plain } from '../../../shared/catalog';
import { api } from '../../core/api';
import { askLogin } from '../../core/login';
import { keys, queryClient } from '../../core/query';
import { toast } from '../../ui/feedback';
import { signedIn } from './actions';

const KEY = keys.hiddenSpeakers;

/** 我隱藏的講師；訪客是空的。 */
export const useHiddenSpeakers = () => useQuery({ queryKey: KEY, queryFn: () => api.get<{ speakers: string[] }>('/api/hidden-speakers').then(data => data.speakers) });

export function isHiddenBy(speakers: string[]) {
  const names = new Set(speakers.map(plain));
  return (track: { speakers: string[] }) => names.size > 0 && track.speakers.some(name => names.has(plain(name)));
}

async function save(name: string, hidden: boolean) {
  try {
    const { speakers } = await api.put<{ speakers: string[] }>('/api/hidden-speakers', { name, hidden });
    queryClient.setQueryData(KEY, speakers);
    return true;
  } catch (error) { toast.error(error); return false; }
}

export async function showSpeaker(name: string) { if (await save(name, false)) toast.ok(`首頁會再出現${name}的錄音`); }
export async function hideSpeaker(name: string) {
  if (!signedIn()) return askLogin('登入後，可以把不想看到的講師從首頁隱藏。');
  if (await save(name, true)) toast.ok(`首頁不再出現${name}的錄音`, { label: '復原', run: () => void showSpeaker(name) });
}

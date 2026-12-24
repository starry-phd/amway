import { useQuery } from '@tanstack/react-query';
import type { SpeakerBioView } from '../../../shared/ai';
import { relativeTime } from '../../../shared/time';
import { api, url } from '../../core/api';
import { useMe } from '../../core/query';
import { Card } from '../../ui';

const WAITING: Partial<Record<SpeakerBioView['state'], string>> = {
  pending: '介紹正在排隊整理，之後再來看看。', processing: '正在整理介紹，幾分鐘後就會出現。', review_required: '他有多人合講的演講，正在確認哪些是他的故事，完成後就會有介紹。', waiting_sources: '他的公開演講還沒有逐字稿，完成後就會有介紹。'
};

/** 講師頁：AI 從公開演講整理的介紹。讀不到就不顯示，不影響整頁。 */
export function SpeakerBio({ name }: { name: string }) {
  const me = useMe();
  const { data } = useQuery({ queryKey: ['speaker-bio', name, me?.id ?? ''], queryFn: () => api.get<SpeakerBioView>(url`/api/speakers/${name}/bio`) });
  if (!data?.biography && !WAITING[data?.state || 'ready']) return null;
  const { biography, state, updatedAt } = data!;
  return (
    <Card title={`認識${name}`} className="mb-6">
      {biography ? <><p className="whitespace-pre-line break-words text-lg">{biography}</p><p className="mt-3 text-sm text-muted">AI 從公開演講整理，{relativeTime(updatedAt)}更新</p></> : <p className="text-muted">{WAITING[state]}</p>}
    </Card>
  );
}

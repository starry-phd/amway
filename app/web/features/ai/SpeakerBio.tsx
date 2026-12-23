import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'wouter';
import type { SpeakerBioView } from '../../../shared/ai';
import { relativeTime } from '../../../shared/time';
import { api, url } from '../../core/api';
import { to } from '../../core/links';
import { useMe } from '../../core/query';
import { Button, Card } from '../../ui';

const WAITING: Partial<Record<SpeakerBioView['state'], string>> = {
  pending: '介紹正在排隊整理，之後再來看看。', processing: '正在整理介紹，幾分鐘後就會出現。', review_required: '他有多人合講的演講，正在確認哪些是他的故事，完成後就會有介紹。', waiting_sources: '他的公開演講還沒有逐字稿，完成後就會有介紹。'
};
const SHOWN = 5;

/** 講師頁：AI 從公開演講整理的介紹，以及大家問過他的問題。讀不到就不顯示，不影響整頁。 */
export function SpeakerBio({ name }: { name: string }) {
  const me = useMe();
  const { data } = useQuery({ queryKey: ['speaker-bio', name, me?.id ?? ''], queryFn: () => api.get<SpeakerBioView>(url`/api/speakers/${name}/bio`) });
  const [all, setAll] = useState(false);
  if (!data) return null;
  const { biography, state, updatedAt, questions } = data;
  return (
    <>
      {(biography || WAITING[state]) && <Card title={`認識${name}`} className="mb-6">
        {biography ? <><p className="whitespace-pre-line break-words text-lg">{biography}</p><p className="mt-3 text-sm text-muted">AI 從公開演講整理，{relativeTime(updatedAt)}更新</p></> : <p className="text-muted">{WAITING[state]}</p>}
      </Card>}
      {questions.length > 0 && <Card title="大家問過的問題" className="mb-6">
        <ul className="grid grid-cols-1 gap-2">
          {(all ? questions : questions.slice(0, SHOWN)).map(({ id, trackId, title, asker, question, answer, at }) => (
            <li key={id}>
              <details className="group rounded-2xl border border-line">
                <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 text-lg font-semibold [&::-webkit-details-marker]:hidden"><span className="min-w-0 flex-1 break-words">{question}</span><ChevronDown className="size-5 shrink-0 text-muted transition group-open:rotate-180" aria-hidden /></summary>
                <div className="border-t border-line px-4 py-3">
                  <p className="whitespace-pre-line break-words">{answer}</p>
                  <p className="mt-3 text-sm text-muted">{asker} · {relativeTime(at)} · AI 依演講內容回答</p>
                  <Link href={to.track(trackId)} className="inline-flex min-h-11 items-center font-semibold text-brand-ink underline underline-offset-4">去聽《{title}》</Link>
                </div>
              </details>
            </li>
          ))}
        </ul>
        {!all && questions.length > SHOWN && <Button variant="soft" block className="mt-3" onClick={() => setAll(true)}>看全部 {questions.length} 個問題</Button>}
      </Card>}
    </>
  );
}

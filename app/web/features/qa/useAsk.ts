import { useMemo, useState } from 'react';
import { BatteryCharging, SendHorizontal } from 'lucide-react';
import { QA_OFF, type QaScope, type QaStatus } from '../../../shared/ai';
import { formatBatteries } from '../../../shared/battery';
import type { TrackDetail } from '../../../shared/types';
import { useMe, useTracks } from '../../core/query';
import { cue } from '../../skins/cue';
import { confirm, toast } from '../../ui/feedback';
import { groupSpeakers } from '../speakers/speakers';
import { ask, useBoard, type Place } from './data';

/** 這幾位講師裡，哪幾位有逐字稿可以問；photo 是他們的照片。 */
export function useAskable(speakers: string[], track?: TrackDetail) {
  const { data: tracks } = useTracks();
  const people = useMemo(() => new Map(groupSpeakers(tracks || []).map(item => [item.name, item])), [tracks]);
  const names = speakers.filter(name => track?.hasTranscript || people.get(name)?.tracks.some(item => item.hasTranscript));
  const photo = (name: string) => ({ ...(speakers.length === 1 && track || people.get(name)?.photo || track || { cover: '', thumb: '' }), speakers: [name] });
  return { names, photo };
}

export type Sending = { question: string; follow?: string; again?: string; at: number };

/** 問一位講師：留言板的資料、送出問題、正在等的那一題。輸入的框和列表都用它。speaker 是空的就什麼都不讀。 */
export function useAsk(place: Place, track?: TrackDetail) {
  const me = useMe();
  const { data, error, refetch } = useBoard(place, Boolean(place.speaker));
  const [scope, setScope] = useState<QaScope>('all');
  const [sending, setSending] = useState<Sending | null>(null);
  const [asked, setAsked] = useState(false);
  /** 剛收到的回答，一個字一個字出現。 */
  const [fresh, setFresh] = useState('');
  /** 展開的對話，記其中任何一題的代碼。 */
  const [opened, setOpened] = useState<string[]>([]);
  const unfold = (id: string) => setOpened(list => [...list, id]);
  const { status, talks = [], more = 0, entries = [] } = data || {};
  /** 可以選「只問這一場」。 */
  const here = Boolean(track && talks.length > 1 && talks.some(talk => talk.id === place.trackId));

  const send = async (question: string, { follow, again }: { follow?: string; again?: string }, start: () => void, back: () => void) => {
    if (!status || sending) return;
    const { cost, usd } = status;
    if (cost > 0 && !await confirm({ title: `用 ${formatBatteries(cost)} 顆電池提問？`, confirm: '送出問題', body: `你有 ${formatBatteries(me?.batteries ?? 0)} 顆電池，沒有得到回答就不會扣。` })) return;
    if (usd > 0 && !await confirm({ title: '送出這個問題？', confirm: '同意付費，送出', body: `AI 回答一題最高 US$${usd.toFixed(2)}。` })) return;
    start();
    if (matchMedia('(pointer: coarse)').matches) (document.activeElement as HTMLElement | null)?.blur();
    setAsked(true);
    setSending({ question, follow, again, at: Date.now() });
    try {
      const entry = await ask(place, { question, scope: here ? scope : 'all', cost, follow, again, pay: usd > 0 });
      if (entry) unfold(entry.id);
      if (entry?.answer) { setFresh(entry.id); cue('ok'); } else if (entry) toast.error(entry.error);
    } catch (reason) { back(); toast.error(reason); } finally { setSending(null); }
  };
  return { place, track, me, loaded: Boolean(data), error, refetch, status, talks, more, entries, here, scope, setScope, sending, asked, fresh, setFresh, opened, unfold, send, /** 問答關掉了，也沒有人問過 */ off: status?.reason === QA_OFF && !entries.length };
}
export type Asking = ReturnType<typeof useAsk>;

/** 送出鈕上寫清楚這一題要不要電池。 */
export const askButton = (status: QaStatus | undefined, text: string) => ({
  icon: status?.cost ? BatteryCharging : SendHorizontal, ready: Boolean(status?.open) && text.trim().length > 1,
  label: status?.cost ? `用 ${formatBatteries(status.cost)} 顆電池問` : status?.usd ? '送出（需付費）' : '送出問題'
});

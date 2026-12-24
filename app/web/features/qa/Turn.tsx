import { Heart, Play, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import type { Citation, QaEntry, QaStatus } from '../../../shared/ai';
import { clock, relativeTime } from '../../../shared/time';
import type { TrackDetail } from '../../../shared/types';
import { to } from '../../core/links';
import { useTracks } from '../../core/query';
import { play } from '../../player/engine';
import { Avatar, Button, cx, Tip } from '../../ui';
import { confirm } from '../../ui/feedback';
import { calm } from '../../skins/kit/prefs';
import { like, remove, type Place } from './data';

/** 回答根據的演講片段；點了直接從那一句開始聽，不離開這一頁。 */
function Citations({ track, citations, speaker }: { track?: TrackDetail; citations: Citation[]; speaker: string }) {
  const { data: tracks } = useTracks();
  const [, navigate] = useLocation();
  if (!citations.length) return null;
  const open = ({ trackId, start }: Citation) => {
    const target = trackId === track?.id ? track : tracks?.find(item => item.id === trackId);
    if (target) void play(target, start); else navigate(to.track(trackId));
  };
  return (
    <div className="ask-in mt-3">
      <p className="mb-1.5 text-sm font-semibold text-muted">聽{speaker}原本怎麼說</p>
      <ul className="grid grid-cols-1 gap-2">
        {citations.map(citation => (
          <li key={`${citation.trackId}:${citation.start}`}>
            <button type="button" onClick={() => open(citation)} className="grid w-full grid-cols-[2.75rem_1fr] items-center gap-3 rounded-2xl border border-line bg-surface p-2.5 text-left transition hover:border-brand active:scale-[.99]">
              <span className="grid size-11 place-items-center rounded-full bg-brand text-white"><Play className="ml-0.5 size-5" fill="currentColor" aria-hidden /></span>
              <span className="min-w-0"><span className="line-clamp-2">「{citation.text}」</span><span className="block truncate text-sm font-semibold text-brand-ink">{clock(citation.start)} · {citation.title}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 剛收到的回答一個字一個字出現；點一下就全部顯示。 */
function Typed({ text, onDone }: { text: string; onDone: () => void }) {
  const chars = [...text];
  const [shown, setShown] = useState(() => calm() ? chars.length : 0);
  const done = shown >= chars.length;
  useEffect(() => {
    if (done) { onDone(); return; }
    // 再長的回答也在五秒內寫完
    const timer = setTimeout(() => setShown(shown + Math.max(1, Math.ceil(chars.length / 160))), 30);
    return () => clearTimeout(timer);
  }, [shown, done]);
  return <span onClick={() => setShown(chars.length)}><span className="sr-only">{text}</span><span aria-hidden>{chars.slice(0, shown).join('')}</span></span>;
}

const STEPS: [number, (talks: number) => string][] = [[0, talks => `正在翻閱 ${talks} 場演講`], [3500, () => '找出講到這件事的段落'], [8000, () => '整理成給你的回答'], [20_000, () => '內容比較多，快好了']];
export function Thinking({ talks }: { talks: number }) {
  const [step, setStep] = useState(0);
  useEffect(() => { const timers = STEPS.slice(1).map(([after], i) => setTimeout(() => setStep(i + 1), after)); return () => timers.forEach(clearTimeout); }, []);
  return <p role="status" className="ask-said text-muted" data-who="ai"><span className="ask-dots" aria-hidden><i /><i /><i /></span>{STEPS[step][1](talks)}…</p>;
}

/** 一問一答的外觀：右邊是發問的人，左邊是 AI 模擬的講師。 */
export function Asked({ entry }: { entry: Pick<QaEntry, 'question' | 'asker' | 'mine' | 'at'> }) {
  return (
    <div className="ask-asked flex items-end justify-end gap-2.5 pl-10">
      <div className="min-w-0">
        <p className="mb-1 pr-1 text-right text-sm text-muted">{entry.mine ? '你' : entry.asker.name} · {relativeTime(entry.at)}</p>
        <p className="ask-said" data-who="member">{entry.question}</p>
      </div>
      <Avatar person={entry.asker} size={36} className="ask-side" />
    </div>
  );
}

export function Turn({ entry, place, track, face, status, talks, fresh, onShown, lit, onAgain, short }: {
  entry: QaEntry; place: Place; track?: TrackDetail; face: ReactNode; status?: QaStatus; talks: number; /** 剛剛才收到的回答 */ fresh: boolean; onShown: () => void; lit: boolean; onAgain: (entry: QaEntry) => void;
  /** 收合時只露出前幾行，按了才看完整的回答和出處。 */ short?: { label: string; open: () => void };
}) {
  const { answer } = entry;
  const askRemove = async () => { if (await confirm({ title: '刪除這一題？', confirm: '刪除', danger: true, body: '問題和 AI 的回答會一起刪除，用掉的次數和電池不會退。' })) void remove(place, entry.id); };
  const erase = entry.canDelete && <button type="button" onClick={() => void askRemove()} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3"><Trash2 className="size-5" aria-hidden />刪除</button>;
  return (
    <article id={answer ? `c-${answer.id}` : undefined} className="ask-turn grid grid-cols-1 gap-3" data-lit={lit || undefined}>
      <Asked entry={entry} />
      <div className="flex items-start gap-2.5">
        {face}
        <div className="min-w-0 flex-1">
          {answer ? <>
            <p className="mb-1 text-sm text-muted">AI 模擬 <b className="text-ink">{answer.speaker}</b> 的回答</p>
            {short ? <button type="button" aria-expanded={false} onClick={short.open} className="ask-said block text-left" data-who="ai"><span className="line-clamp-3">{answer.text.replace(/\n+/g, ' ')}</span><span className="mt-1 block text-base font-semibold text-brand-ink">{short.label}</span></button>
              : <p className="ask-said" data-who="ai">{fresh ? <Typed text={answer.text} onDone={onShown} /> : answer.text}</p>}
            {!fresh && !short && <Citations track={track} citations={answer.citations} speaker={answer.speaker} />}
            {!fresh && !short && <div className="-ml-2 mt-1 flex flex-wrap text-sm font-semibold text-muted">
              <button type="button" aria-pressed={answer.liked} aria-label={`這個回答有幫助，目前 ${answer.likes}`} onClick={() => void like(place, answer)} className={cx('inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 tabular-nums transition active:scale-90', answer.liked && 'text-brand-ink')}><Heart className="size-5" fill={answer.liked ? 'currentColor' : 'none'} aria-hidden />{answer.likes || '有幫助'}</button>
              {erase}
            </div>}
          </> : entry.status === 'pending' ? <Thinking talks={talks} /> : <>
            <p className="ask-said" data-who="ai">{entry.error}</p>
            <div className="-ml-2 mt-1 flex flex-wrap items-center text-sm font-semibold text-muted">
              {status?.open && <Button size="sm" variant="outline" icon={RotateCcw} className="ml-2" onClick={() => onAgain(entry)}>{status.usd ? '再問一次（需付費）' : '再問一次'}</Button>}
              {erase}
            </div>
          </>}
        </div>
      </div>
    </article>
  );
}

export const AskTip = ({ name }: { name: string }) => (
  <Tip about="問 AI 講師">AI 先讀完{name}的演講才回答，語氣是模擬的，不是本人。回答下面附上出處，點一下就從那一句開始聽。問題和回答大家都看得到；沒有得到回答就不會扣電池。</Tip>
);

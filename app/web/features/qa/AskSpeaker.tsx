import { BatteryCharging, LoaderCircle, Play, SendHorizontal, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useLocation } from 'wouter';
import { formatBatteries } from '../../../shared/battery';
import { QUESTION_MAX, type Citation, type QaEntry, type QaScope, type QaStatus } from '../../../shared/ai';
import { clock, relativeTime } from '../../../shared/time';
import type { TrackDetail } from '../../../shared/types';
import { to } from '../../core/links';
import { useMe, useTracks } from '../../core/query';
import { play } from '../../player/engine';
import { Button, Card, Chip, ErrorNote, Tabs, Textarea } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { ask, useQa } from './data';

/** 回答根據的演講片段；點了直接從那一句開始聽。 */
function Citations({ track, citations }: { track: TrackDetail; citations: Citation[] }) {
  const { data: tracks } = useTracks();
  const [, navigate] = useLocation();
  if (!citations.length) return null;
  const open = (citation: Citation) => {
    const here = citation.trackId === track.id;
    const target = here ? track : tracks?.find(item => item.id === citation.trackId);
    if (!target) return;
    void play(target, citation.start);
    if (!here) navigate(to.track(target.id));
  };
  return (
    <div className="mt-3">
      <p className="mb-1.5 text-sm font-semibold text-muted">聽他原本怎麼說</p>
      <ul className="grid grid-cols-1 gap-2">
        {citations.map(citation => (
          <li key={`${citation.trackId}:${citation.start}`}>
            <button type="button" onClick={() => open(citation)} className="grid w-full grid-cols-[2.75rem_1fr] items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left transition hover:border-brand active:scale-[.99]">
              <span className="grid size-11 place-items-center rounded-full bg-brand text-white"><Play className="ml-0.5 size-5" fill="currentColor" aria-hidden /></span>
              <span className="min-w-0"><span className="line-clamp-2">「{citation.text}」</span><span className="block truncate text-sm font-semibold text-brand-ink">{clock(citation.start)}{citation.trackId !== track.id && ` · ${citation.title}`}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Entry({ track, entry, status, onAgain }: { track: TrackDetail; entry: QaEntry; status: QaStatus; onAgain: (entry: QaEntry) => void }) {
  const { answer } = entry;
  return (
    <li className="border-t border-line pt-4 first:border-0 first:pt-0">
      <p className="text-sm text-muted">你問 · {relativeTime(entry.at)}</p>
      <p className="whitespace-pre-line break-words text-lg font-semibold">{entry.question}</p>
      {answer ? (
        <div className="mt-3 rounded-2xl bg-sunken p-4">
          <p className="mb-1.5 flex items-center gap-2 font-bold text-brand-ink"><Sparkles className="size-5 shrink-0" aria-hidden />AI 模擬{answer.speaker}的回答</p>
          <p className="whitespace-pre-line break-words text-lg">{answer.text}</p>
          <Citations track={track} citations={answer.citations} />
        </div>
      ) : entry.status === 'pending' ? <p role="status" className="mt-3 flex items-center gap-2 rounded-2xl bg-sunken p-4 text-muted"><LoaderCircle className="size-5 animate-spin" aria-hidden />正在翻找演講內容，大約需要 20 秒…</p>
        : <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-sunken p-4"><p className="min-w-0 flex-1 text-muted">{entry.error}</p>{status.open && <Button size="sm" variant="outline" onClick={() => onAgain(entry)}>{status.usd ? '再問一次（需付費）' : '再問一次'}</Button>}</div>}
    </li>
  );
}

const SHOWN = 3;

/** 問問講師：AI 依照演講內容回答。這裡只列自己問的，大家的問答都在心得區。 */
export function AskSpeaker({ track }: { track: TrackDetail }) {
  const me = useMe();
  const { data, error, refetch } = useQa(track.id, track.access === 'play');
  const [text, setText] = useState('');
  const [scope, setScope] = useState<QaScope>('current');
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState('');
  const [all, setAll] = useState(false);
  if (track.access !== 'play') return null;
  if (error && !data) return <Card title="問問講師"><ErrorNote error={error} onRetry={refetch} /></Card>;
  if (!data) return null;
  const { status, entries, others } = data;
  if (!status.open && !entries.length && status.reason === '問答功能目前無法使用') return null;
  const { cost, speakers, usd } = status;
  const speaker = speakers.includes(chosen) ? chosen : speakers[0] || '';
  const send = async (question: string, again?: string) => {
    if (cost > 0 && !await confirm({ title: `用 ${formatBatteries(cost)} 顆電池提問？`, confirm: '送出問題', body: `今天的免費次數用完了。你有 ${formatBatteries(me?.batteries ?? 0)} 顆電池，沒有得到回答就不會扣。` })) return;
    if (usd > 0 && !await confirm({ title: '送出這個問題？', confirm: '同意付費，送出', body: `AI 回答一題最高 US$${usd.toFixed(2)}。` })) return;
    setBusy(question);
    try {
      const result = await ask(track.id, { question, scope, speaker, cost, again, pay: usd > 0 });
      if (!again) setText('');
      if (result?.entry.status === 'failed') toast.error(result.entry.error);
    } catch (reason) { toast.error(reason); } finally { setBusy(''); }
  };
  return (
    <Card title="問問講師">
      {status.open ? (
        <form className="grid grid-cols-1 gap-3" onSubmit={event => { event.preventDefault(); void send(text.trim()); }}>
          <Textarea aria-label="你想問的問題" rows={3} maxLength={QUESTION_MAX} className="text-lg" placeholder="例如：列名單要怎麼開始？" value={text} onChange={event => setText(event.target.value)} />
          <Tabs value={scope} onChange={setScope} label="從哪裡找答案" options={[{ value: 'current', label: '這場演講' }, { value: 'all', label: '講師的所有演講' }]} />
          {speakers.length > 0 && <div role="group" aria-label="由誰回答" className="flex flex-wrap items-center gap-2"><span className="font-semibold">由誰回答</span>{speakers.map(name => <Chip key={name} active={name === speaker} className="min-h-11" onClick={() => setChosen(name)}>{name}</Chip>)}</div>}
          <Button type="submit" size="lg" block icon={cost ? BatteryCharging : SendHorizontal} busy={Boolean(busy)} disabled={text.trim().length < 2}>{busy ? '正在回答，大約 20 秒' : cost ? `用 ${formatBatteries(cost)} 顆電池提問` : usd ? '送出問題（需付費）' : '送出問題'}</Button>
          <p className="text-center text-muted">{status.unlimited ? 'AI 依演講內容回答，不是講師本人' : `${status.freeLeft ? `今天還能免費問 ${status.freeLeft} 題` : `今天還能問 ${status.left} 題`}。AI 依演講內容回答，不是講師本人`}</p>
        </form>
      ) : <p className="rounded-2xl bg-sunken px-4 py-3">{status.reason}</p>}
      {entries.length > 0 && <ul className="mt-6 grid grid-cols-1 gap-4">{(all ? entries : entries.slice(0, SHOWN)).map(entry => <Entry key={entry.id} track={track} entry={entry} status={status} onAgain={item => void send(item.question, item.id)} />)}</ul>}
      {!all && entries.length > SHOWN && <Button variant="soft" block className="mt-4" onClick={() => setAll(true)}>看其他 {entries.length - SHOWN} 個提問</Button>}
      {others && <p className="mt-3 text-center"><a href="#comments" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink underline underline-offset-4">大家問過的問題在下面的心得區</a></p>}
    </Card>
  );
}

import { LogIn } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { QA_OFF, type QaEntry, type QaScope } from '../../../shared/ai';
import { formatBatteries } from '../../../shared/battery';
import type { TrackDetail } from '../../../shared/types';
import { askLogin } from '../../core/login';
import { useMe, useTracks } from '../../core/query';
import { cue } from '../../skins/cue';
import { Button, Chip, Cover, cx, ErrorNote, ScrollRow, Skeleton, Tabs } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { useHash, useHashTarget } from '../shared/hashTarget';
import { groupSpeakers, hours } from '../speakers/speakers';
import { AskBox } from './AskBox';
import { ask, conversations, starters, useBoard, type Place } from './data';
import { AskTip, Asked, Thinking, Turn } from './Turn';
import './ask.css';

type Sending = { question: string; follow?: string; again?: string; at: number };

/**
 * 問 AI 講師：AI 讀完這位講師的所有演講再回答，問過的都公開列在下面，像一個留言板。
 * 錄音頁給 track，多位講師時可以選要問誰；講師頁只給一位講師。
 */
export function AskBoard({ speakers, track, className }: { speakers: string[]; track?: TrackDetail; className?: string }) {
  const { data: tracks } = useTracks();
  const people = useMemo(() => new Map(groupSpeakers(tracks || []).map(item => [item.name, item])), [tracks]);
  const written = (name: string) => Boolean(track?.hasTranscript || people.get(name)?.tracks.some(item => item.hasTranscript));
  const names = speakers.filter(written);
  const [chosen, setChosen] = useState('');
  const name = names.includes(chosen) ? chosen : names[0];
  if (!name) return null;
  const photo = (who: string) => ({ ...(speakers.length === 1 && track || people.get(who)?.photo || track || { cover: '', thumb: '' }), speakers: [who] });
  return (
    <section id="ask" aria-label={`問 AI ${name}`} className={cx('card ask-board scroll-mt-4 p-4 sm:p-5', className)}>
      <span className="ask-glow" aria-hidden />
      {names.length > 1 && <ScrollRow role="group" label="想問哪一位" className="mb-4" row="gap-2">
        {names.map(who => <button key={who} type="button" aria-pressed={who === name} onClick={() => { cue('select'); setChosen(who); }}
          className={cx('flex min-h-12 shrink-0 items-center gap-2 rounded-full border-2 py-1 pl-1 pr-4 font-semibold transition', who === name ? 'border-brand bg-tint text-brand-ink' : 'border-line text-muted')}><Cover track={photo(who)} className="size-10! rounded-full" />{who}</button>)}
      </ScrollRow>}
      <Board key={name} place={{ speaker: name, trackId: track?.id || '' }} track={track} photo={photo(name)} />
    </section>
  );
}

const FIRST = { track: 2, speaker: 5 };

function Board({ place, track, photo }: { place: Place; track?: TrackDetail; photo: Parameters<typeof Cover>[0]['track'] }) {
  const { speaker, trackId } = place;
  const me = useMe();
  const { data, error, refetch } = useBoard(place, true);
  const [text, setText] = useState('');
  const [scope, setScope] = useState<QaScope>('all');
  const [reply, setReply] = useState({ to: '', text: '' });
  const [sending, setSending] = useState<Sending | null>(null);
  const [asked, setAsked] = useState(false);
  const [fresh, setFresh] = useState('');
  /** 展開的對話，記其中任何一題的代碼。 */
  const [opened, setOpened] = useState<string[]>([]);
  const unfold = (id: string) => setOpened(list => [...list, id]);
  const [whose, setWhose] = useState<'all' | 'mine'>('all');
  const [limit, setLimit] = useState(track ? FIRST.track : FIRST.speaker);
  const box = useRef<HTMLTextAreaElement>(null), wait = useRef<HTMLDivElement>(null);
  // 送出後鍵盤收起來，畫面移到正在回答的地方
  useEffect(() => { if (sending) wait.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [sending]);
  const list = useMemo(() => conversations((data?.entries || []).filter(entry => whose === 'all' || entry.mine)), [data, whose]);
  // 從通知點進來的那一則可能還收在「看更多」裡，先展開才捲得到
  const target = useHash().replace(/^c-/, '');
  const hidden = list.findIndex(turns => turns.some(turn => turn.answer?.id === target)) >= limit;
  useEffect(() => { if (hidden) setLimit(Infinity); }, [hidden]);
  const lit = useHashTarget(Boolean(data) && !hidden, 'ask', '這一題已經被刪除了');

  const face = (busy = false) => <span className="ask-face ask-side" data-busy={busy || undefined}><Cover track={photo} className="size-9! text-base!" /></span>;
  if (error && !data) return <ErrorNote error={error} onRetry={refetch} />;
  const { status, talks = [], more = 0, entries = [] } = data || {};
  if (status?.reason === QA_OFF && !entries.length) return null;
  const here = Boolean(track && talks.length > 1 && talks.some(talk => talk.id === trackId));
  const mine = entries.filter(entry => entry.mine).length;

  const send = async (question: string, { follow, again }: { follow?: string; again?: string }, start: () => void, back: () => void) => {
    if (!status || sending) return;
    const { cost, usd } = status;
    if (cost > 0 && !await confirm({ title: `用 ${formatBatteries(cost)} 顆電池提問？`, confirm: '送出問題', body: `今天的免費次數用完了。你有 ${formatBatteries(me?.batteries ?? 0)} 顆電池，沒有得到回答就不會扣。` })) return;
    if (usd > 0 && !await confirm({ title: '送出這個問題？', confirm: '同意付費，送出', body: `AI 回答一題最高 US$${usd.toFixed(2)}。` })) return;
    start();
    if (matchMedia('(pointer: coarse)').matches) (document.activeElement as HTMLElement | null)?.blur();
    setAsked(true);
    setWhose('all');
    setSending({ question, follow, again, at: Date.now() });
    try {
      const entry = await ask(place, { question, scope: here ? scope : 'all', cost, follow, again, pay: usd > 0 });
      if (entry) unfold(entry.id);
      if (entry?.answer) { setFresh(entry.id); cue('ok'); } else if (entry) toast.error(entry.error);
    } catch (reason) { back(); toast.error(reason); } finally { setSending(null); }
  };
  const begin = () => { const question = text.trim(); void send(question, {}, () => setText(''), () => setText(question)); };
  const waiting = sending && <><Asked entry={{ question: sending.question, mine: true, at: sending.at, asker: me || { id: '', name: '訪客', avatar: '', rank: '無' } }} /><div ref={wait} className="flex items-start gap-2.5">{face(true)}<Thinking talks={here && scope === 'current' ? 1 : talks.length} /></div></>;
  const allowance = !status || status.unlimited ? '' : status.freeLeft ? `今天還能免費問 ${status.freeLeft} 題` : `今天還能問 ${status.left} 題`;

  return (
    <div className="ask-wide">
      <header className="ask-head mb-4 flex items-center gap-4">
        <span className="ask-face" data-busy={sending ? true : undefined}><Cover track={photo} eager className="size-16!" /><span className="ask-badge">AI</span></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-extrabold leading-snug">問 AI {speaker}<AskTip name={speaker} /></h2>
          <p className="text-muted">{talks.length ? `讀完 ${talks.length} 場演講（${hours(talks.reduce((sum, talk) => sum + talk.seconds, 0))}）才回答` : '讀完演講才回答'}</p>
        </div>
      </header>
      {!data ? <Skeleton className="h-28" /> : status!.open ? <>
        <AskBox box={box} value={text} onChange={setText} onSend={begin} status={status!} label={`想問${speaker}的問題`} placeholder={`想問${speaker}什麼？`} busy={Boolean(sending)}>
          {here && <span role="group" aria-label="根據哪些演講回答" className="flex flex-wrap gap-1.5">{([['all', '全部演講'], ['current', '只問這一場']] as const).map(([value, label]) => <Chip key={value} active={scope === value} className="min-h-11" onClick={() => setScope(value)}>{label}</Chip>)}</span>}
        </AskBox>
        {!text && !asked && <ScrollRow role="group" label="可以這樣問" className="mt-3" row="gap-2">
          {starters(track?.keywords || [], Boolean(track?.hasTranscript)).map(line => <Chip key={line} className="min-h-11 text-base!" onClick={() => { setText(line); if (line.startsWith('這場演講') && here) setScope('current'); box.current?.focus(); }}>{line}</Chip>)}
        </ScrollRow>}
        {(allowance || more > 0) && <p className="mt-3 text-sm text-muted">{[allowance, more > 0 && (me ? `再解鎖 ${more} 場演講，回答會更完整` : `登入會員，可以多讀 ${more} 場`)].filter(Boolean).join('。')}</p>}
      </> : <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-sunken px-4 py-3">
        <p className="min-w-0 flex-1 basis-48 font-semibold">{status!.reason}</p>
        {!me && <Button icon={LogIn} onClick={() => askLogin('登入會員，就可以問 AI 講師。')}>登入</Button>}
      </div>}

      {(entries.length > 0 || sending) && <div className="mt-5 border-t border-line pt-4">
        {mine > 0 && mine < entries.length && <div className="mb-4"><Tabs value={whose} onChange={setWhose} label="看誰的問題" options={[{ value: 'all', label: `大家問的 ${entries.length}` }, { value: 'mine', label: `我問的 ${mine}` }]} /></div>}
        <ul className="grid grid-cols-1 gap-6">
          {sending && !sending.follow && !sending.again && <li className="ask-in grid grid-cols-1 gap-3">{waiting}</li>}
          {list.slice(0, limit).map(turns => {
            const last = turns.at(-1)!;
            const open = turns.some(turn => opened.includes(turn.id) || turn.status !== 'done' || turn.answer?.id === target);
            const chat = open && last.mine && last.answer && status!.open && !sending && fresh !== last.id;
            return (
              <li key={turns[0].id} className="grid grid-cols-1 gap-5">
                {(open ? turns : turns.slice(0, 1)).map(entry => <Turn key={entry.id} short={open ? undefined : { label: turns.length > 1 ? `看完整對話（${turns.length} 題）` : '看完整回答和出處', open: () => unfold(last.id) }} entry={sending?.again === entry.id ? { ...entry, status: 'pending' } as QaEntry : entry} place={place} track={track} face={face(sending?.again === entry.id || entry.status === 'pending')} status={status} talks={talks.length}
                  fresh={fresh === entry.id} onShown={() => setFresh('')} lit={lit !== '' && lit === entry.answer?.id} onAgain={item => void send(item.question, { again: item.id }, () => {}, () => {})} />)}
                {sending?.follow === last.id && <div className="ask-in grid grid-cols-1 gap-3">{waiting}</div>}
                {chat && (reply.to === last.id
                  ? <div className="ask-in"><AskBox autoFocus value={reply.text} onChange={value => setReply({ to: last.id, text: value })} status={status!} busy={false} label="接著聊" placeholder="回答他，或接著問…"
                      onSend={() => { const question = reply.text.trim(); void send(question, { follow: last.id }, () => setReply({ to: '', text: '' }), () => setReply({ to: last.id, text: question })); }} /></div>
                  : <button type="button" onClick={() => setReply({ to: last.id, text: '' })} className="min-h-12 rounded-full border border-line bg-surface px-5 text-left text-lg text-muted transition hover:border-brand">回答他，或接著問…</button>)}
              </li>
            );
          })}
        </ul>
        {list.length > limit && <Button variant="soft" block className="mt-5" onClick={() => setLimit(limit + 10)}>看更多（還有 {list.length - limit} 題）</Button>}
      </div>}
    </div>
  );
}

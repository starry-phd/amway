import { useEffect, useMemo, useRef, useState } from 'react';
import { QUESTION_MAX, type QaEntry } from '../../../shared/ai';
import { Button, Cover, ErrorNote, Tabs } from '../../ui';
import { useHash, useHashTarget } from '../shared/hashTarget';
import { Box } from '../talk/Box';
import { conversations } from './data';
import { Asked, Thinking, Turn } from './Turn';
import { askButton, type Asking } from './useAsk';

type Photo = Parameters<typeof Cover>[0]['track'];

/** 大家問過的問題和回答，新的在前；正在等的那一題排最上面。 */
export function Answers({ asking, photo, first }: { asking: Asking; photo: Photo; /** 一開始列幾題 */ first: number }) {
  const { place, track, me, loaded, error, refetch, status, talks, entries, here, scope, sending, fresh, setFresh, opened, unfold, send } = asking;
  const [reply, setReply] = useState({ to: '', text: '' });
  const [whose, setWhose] = useState<'all' | 'mine'>('all');
  const [limit, setLimit] = useState(first);
  const wait = useRef<HTMLDivElement>(null);
  // 送出後鍵盤收起來，畫面移到正在回答的地方
  useEffect(() => { if (!sending) return; setWhose('all'); wait.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [sending]);
  const list = useMemo(() => conversations(entries.filter(entry => whose === 'all' || entry.mine)), [entries, whose]);
  // 從通知點進來的那一則可能還收在「看更多」裡，先展開才捲得到
  const target = useHash().replace(/^c-/, '');
  const hidden = list.findIndex(turns => turns.some(turn => turn.answer?.id === target)) >= limit;
  useEffect(() => { if (hidden) setLimit(Infinity); }, [hidden]);
  const lit = useHashTarget(loaded && !hidden, 'ask', '這一題已經被刪除了');

  if (error && !loaded) return <ErrorNote error={error} onRetry={refetch} />;
  if (!status || !entries.length && !sending) return null;
  const mine = entries.filter(entry => entry.mine).length;
  const face = (busy = false) => <span className="ask-face ask-side" data-busy={busy || undefined}><Cover track={photo} className="size-9! text-base!" /></span>;
  const waiting = sending && <><Asked entry={{ question: sending.question, mine: true, at: sending.at, asker: me || { id: '', name: '訪客', avatar: '', rank: '無' } }} /><div ref={wait} className="flex items-start gap-2.5">{face(true)}<Thinking talks={here && scope === 'current' ? 1 : talks.length} /></div></>;
  return (
    <div className="ask-wide mt-5 border-t border-line pt-4">
      {mine > 0 && mine < entries.length && <div className="mb-4"><Tabs value={whose} onChange={setWhose} label="看誰的問題" options={[{ value: 'all', label: `大家問的 ${entries.length}` }, { value: 'mine', label: `我問的 ${mine}` }]} /></div>}
      <ul className="grid grid-cols-1 gap-6">
        {sending && !sending.follow && !sending.again && <li className="ask-in grid grid-cols-1 gap-3">{waiting}</li>}
        {list.slice(0, limit).map(turns => {
          const last = turns.at(-1)!;
          const open = turns.some(turn => opened.includes(turn.id) || turn.status !== 'done' || turn.answer?.id === target);
          const chat = open && last.mine && last.answer && status.open && !sending && fresh !== last.id;
          return (
            <li key={turns[0].id} className="grid grid-cols-1 gap-5">
              {(open ? turns : turns.slice(0, 1)).map(entry => <Turn key={entry.id} short={open ? undefined : { label: turns.length > 1 ? `看完整對話（${turns.length} 題）` : '看完整回答和出處', open: () => unfold(last.id) }} entry={sending?.again === entry.id ? { ...entry, status: 'pending' } as QaEntry : entry} place={place} track={track} face={face(sending?.again === entry.id || entry.status === 'pending')} status={status} talks={talks.length}
                fresh={fresh === entry.id} onShown={() => setFresh('')} lit={lit !== '' && lit === entry.answer?.id} onAgain={item => void send(item.question, { again: item.id }, () => {}, () => {})} />)}
              {sending?.follow === last.id && <div className="ask-in grid grid-cols-1 gap-3">{waiting}</div>}
              {chat && (reply.to === last.id
                ? <div className="ask-in"><Box autoFocus enter value={reply.text} onChange={value => setReply({ to: last.id, text: value })} max={QUESTION_MAX} send={askButton(status, reply.text)} busy={false} label="接著聊" placeholder="回答他，或接著問…"
                    onSend={() => { const question = reply.text.trim(); void send(question, { follow: last.id }, () => setReply({ to: '', text: '' }), () => setReply({ to: last.id, text: question })); }} /></div>
                : <button type="button" onClick={() => setReply({ to: last.id, text: '' })} className="min-h-12 rounded-full border border-line bg-surface px-5 text-left text-lg text-muted transition hover:border-brand">回答他，或接著問…</button>)}
            </li>
          );
        })}
      </ul>
      {list.length > limit && <Button variant="soft" block className="mt-5" onClick={() => setLimit(limit + 10)}>看更多（還有 {list.length - limit} 題）</Button>}
    </div>
  );
}

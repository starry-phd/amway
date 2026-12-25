import { PencilLine, Send, Sparkles } from 'lucide-react';
import { useMemo, useState, type RefObject } from 'react';
import { QUESTION_MAX } from '../../../shared/ai';
import { formatBatteries } from '../../../shared/battery';
import { COMMENT_MAX } from '../../../shared/discussion';
import type { TrackDetail } from '../../../shared/types';
import { useMe } from '../../core/query';
import { cue } from '../../skins/cue';
import { Avatar, Cover, cx, ScrollRow } from '../../ui';
import { Comments } from '../comments/Comments';
import { useDraft, useNickname, useSubmit } from '../comments/Composer';
import { post, useComments } from '../comments/data';
import { Answers } from '../qa/Answers';
import { AskHead, Closed, Head, Hints, Scope } from '../qa/AskParts';
import { askButton, useAsk, useAskable } from '../qa/useAsk';
import { Box } from './Box';
import '../qa/ask.css';

export type Mode = 'ask' | 'note';

/** 框裡最上面的切換：問 AI，或寫心得。 */
function Modes({ mode, onMode, notes }: { mode: Mode; onMode: (mode: Mode) => void; notes: number }) {
  return (
    <div role="group" aria-label="要做什麼" className="talk-modes">
      {([['ask', Sparkles, '問 AI 講師', 0], ['note', PencilLine, '寫心得', notes]] as const).map(([value, Icon, label, count]) => (
        <button key={value} type="button" aria-pressed={mode === value} onClick={() => { if (mode !== value) cue('select'); onMode(value); }}><Icon aria-hidden />{label}{count > 0 && <small>{count}</small>}</button>
      ))}
    </div>
  );
}

/**
 * 錄音頁的留言板：同一個框可以問 AI 講師，也可以寫心得，預設是問 AI（擁有者 2026-12-25 指定）。
 * 打到一半切換，寫好的字會留著；下面的列表跟著換。
 */
export function Talk({ track, mode, onMode, box }: { track: TrackDetail; mode: Mode; onMode: (mode: Mode) => void; box: RefObject<HTMLTextAreaElement | null> }) {
  const { names, photo } = useAskable(track.speakers, track);
  const [chosen, setChosen] = useState('');
  const speaker = names.includes(chosen) ? chosen : names[0] || '';
  return <Board key={speaker} {...{ track, mode, onMode, box, speaker, photo }} choose={names.length > 1 && <ScrollRow role="group" label="想問哪一位" className="mb-4" row="gap-2">
    {names.map(name => <button key={name} type="button" aria-pressed={name === speaker} onClick={() => { cue('select'); setChosen(name); }}
      className={cx('flex min-h-12 shrink-0 items-center gap-2 rounded-full border-2 py-1 pl-1 pr-4 font-semibold transition', name === speaker ? 'border-brand bg-tint text-brand-ink' : 'border-line text-muted')}><Cover track={photo(name)} className="size-10! rounded-full" />{name}</button>)}
  </ScrollRow>} />;
}

function Board({ track, mode, onMode, box, speaker, photo, choose }: Parameters<typeof Talk>[0] & { speaker: string; photo: ReturnType<typeof useAskable>['photo']; choose: React.ReactNode }) {
  const me = useMe();
  const asking = useAsk({ speaker, trackId: track.id }, track);
  const canAsk = Boolean(speaker) && !asking.off, ask = canAsk && mode === 'ask', listens = track.access === 'play';
  const [text, write] = useDraft(track.id);
  const nickname = useNickname();
  // 心得切過去才讀
  const { data: comments } = useComments(track.id, !ask);
  const names = useMemo(() => [...new Set([...track.speakers, ...(comments || []).map(comment => comment.author.name)])].filter(name => name !== me?.name), [comments, track.speakers, me?.name]);
  const [posting, share] = useSubmit(async () => { await post(track, text.trim(), null, nickname.name); write(''); });
  const { status, sending, send } = asking;
  const begin = () => { const question = text.trim(); void send(question, {}, () => write(''), () => write(question)); };
  const canEarn = me && track.commentReward > 0 && listens && comments && !comments.some(comment => comment.mine && !comment.replyToId);
  const top = <>{canAsk && <Modes mode={mode} onMode={onMode} notes={track.comments} />}{!ask && listens && nickname.field}</>;
  return (
    <section id={ask ? 'ask' : 'comments'} aria-label={ask ? `問 AI ${speaker}` : '心得'} className="card ask-board scroll-mt-4 p-4 sm:p-5">
      <span className="ask-glow" aria-hidden />
      <div className="ask-wide">
        {ask && choose}
        {ask ? <AskHead asking={asking} photo={photo(speaker)} /> : <Head face={<Avatar person={me || { name: '訪客', avatar: '' }} size={70} />} title={track.comments ? `心得 ${track.comments}` : '心得'}>
          {canEarn ? <span className="font-semibold text-brand-ink">{track.listen?.completed ? '寫下心得' : '聽完並寫下心得'}，可以拿到 {formatBatteries(track.commentReward)} 顆電池</span> : '哪一句話最打動你？'}
        </Head>}
        <Box box={box} value={text} onChange={write} top={top} {...ask ? {
          enter: true, max: QUESTION_MAX, label: `想問${speaker}的問題`, placeholder: `想問${speaker}什麼？`, onSend: begin, busy: Boolean(sending), send: askButton(status, text),
          closed: status && !status.open && <Closed status={status} />, children: <Scope asking={asking} />
        } : {
          max: COMMENT_MAX, names, label: '寫下你的心得', onSend: share, busy: posting, send: { icon: Send, label: '送出心得', ready: Boolean(text.trim()) && nickname.valid },
          closed: !listens && <p className="px-3 py-3 font-semibold">聽得到這場錄音，才能寫心得</p>
        }} />
        {ask ? <><Hints asking={asking} text={text} onPick={line => { write(line); box.current?.focus(); }} /><Answers asking={asking} photo={photo(speaker)} first={2} /></>
          : <div className="mt-5 border-t border-line pt-4"><Comments track={track} names={names} /></div>}
      </div>
    </section>
  );
}

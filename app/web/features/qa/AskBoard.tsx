import { useRef, useState } from 'react';
import { QUESTION_MAX } from '../../../shared/ai';
import { cx, ErrorNote } from '../../ui';
import { Box } from '../talk/Box';
import { Answers } from './Answers';
import { AskHead, Closed, Hints } from './AskParts';
import { askButton, useAsk, useAskable } from './useAsk';
import './ask.css';

/**
 * 講師頁的「問 AI 講師」：AI 讀完這位講師的所有演講再回答，問過的都公開列在下面，像一個留言板。
 * 錄音頁的在 talk/Talk.tsx，和寫心得共用同一個框。
 */
export function AskBoard({ speaker, className }: { speaker: string; className?: string }) {
  const { names, photo } = useAskable([speaker]);
  const asking = useAsk({ speaker: names[0] || '', trackId: '' });
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  if (!names.length || asking.off) return null;
  const { status, error, loaded, refetch, sending, send } = asking;
  const begin = () => { const question = text.trim(); void send(question, {}, () => setText(''), () => setText(question)); };
  return (
    <section id="ask" aria-label={`問 AI ${speaker}`} className={cx('card ask-board scroll-mt-4 p-4 sm:p-5', className)}>
      <span className="ask-glow" aria-hidden />
      <div className="ask-wide">
        <AskHead asking={asking} photo={photo(speaker)} />
        {error && !loaded ? <ErrorNote error={error} onRetry={refetch} /> : <>
          <Box enter box={box} value={text} onChange={setText} onSend={begin} max={QUESTION_MAX} label={`想問${speaker}的問題`} placeholder={`想問${speaker}什麼？`} busy={Boolean(sending)} send={askButton(status, text)} closed={status && !status.open && <Closed status={status} />} />
          <Hints asking={asking} text={text} onPick={line => { setText(line); box.current?.focus(); }} />
          <Answers asking={asking} photo={photo(speaker)} first={5} />
        </>}
      </div>
    </section>
  );
}

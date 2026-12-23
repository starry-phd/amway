import { LocateFixed } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Sentence } from '../../../shared/transcripts';
import { clock } from '../../../shared/time';
import { Button, cx, Empty } from '../../ui';

function highlight(text: string, word: string): ReactNode {
  const at = word ? text.toLowerCase().indexOf(word.toLowerCase()) : -1;
  return at < 0 ? text : <>{text.slice(0, at)}<mark className="rounded bg-star/45 text-inherit">{text.slice(at, at + word.length)}</mark>{text.slice(at + word.length)}</>;
}

/** 一場可能有兩千多句：每一列獨立記住，換句時只重畫兩列；看不到的由瀏覽器略過排版。 */
const Line = memo(function Line({ sentence, active, word, showTime, long, onPick }: { sentence: Sentence; active: boolean; word: string; showTime: boolean; long: boolean; onPick: (sentence: Sentence) => void }) {
  return (
    <li data-key={sentence.key} className="[contain-intrinsic-size:auto_3rem] [content-visibility:auto]">
      <button type="button" aria-current={active || undefined} onClick={() => onPick(sentence)}
        className={cx('grid min-h-11 w-full items-baseline gap-2 rounded-xl px-2 py-2 text-left text-lg leading-relaxed transition-colors', long ? 'grid-cols-[3.6rem_1fr]' : 'grid-cols-[2.6rem_1fr]', active ? 'bg-tint font-bold text-brand-ink' : 'hover:bg-tint/60')}>
        <span className="text-right text-sm font-normal text-muted tabular-nums">{showTime && clock(sentence.start)}</span>
        <span className="min-w-0 break-words">{highlight(sentence.text, word)}</span>
      </button>
    </li>
  );
});

/** 逐字稿內文。播放時跟著捲動；使用者自己捲動就先停下來，按「回到目前位置」才繼續跟。 */
export function Lines({ sentences, active, word, onPick }: { sentences: Sentence[]; active: number; word: string; onPick: (sentence: Sentence) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);
  const shown = useMemo(() => word ? sentences.filter(sentence => sentence.text.toLowerCase().includes(word.toLowerCase())) : sentences, [sentences, word]);
  const activeKey = sentences[active]?.key;
  const long = (sentences.at(-1)?.start ?? 0) >= 3600;

  useEffect(() => {
    const list = box.current;
    const line = activeKey && !word && following && list?.querySelector<HTMLElement>(`[data-key="${CSS.escape(activeKey)}"]`);
    if (!line || !list) return;
    const top = line.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - list.clientHeight * .35;
    // 差很遠（剛打開、跳到別的地方）就直接到，慢慢捲反而頭暈
    const near = Math.abs(top - list.scrollTop) < list.clientHeight && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    list.scrollTo({ top, behavior: near ? 'smooth' : 'instant' });
  }, [activeKey, following, word]);

  const release = () => { if (activeKey) setFollowing(false); };
  const pick = useCallback((sentence: Sentence) => { setFollowing(true); onPick(sentence); }, [onPick]);
  return (
    <div className="relative">
      <div ref={box} tabIndex={0} aria-label="逐字稿內文" onWheel={release} onTouchMove={release} onKeyDown={event => { if (/^(Arrow|Page|Home|End)/.test(event.key)) release(); }}
        // 拖捲軸時，點到的是外框本身
        onPointerDown={event => { if (event.target === event.currentTarget) release(); }}
        className="h-[min(60dvh,34rem)] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-sunken p-1.5">
        {shown.length ? <ul>{shown.map((sentence, i) => <Line key={sentence.key} sentence={sentence} active={sentence.key === activeKey} word={word} long={long} onPick={pick}
          showTime={Boolean(word) || sentence.segmentId !== shown[i - 1]?.segmentId} />)}</ul> : <Empty title={`沒有提到「${word}」`}>換個說法，或只打一兩個字試試。</Empty>}
      </div>
      {activeKey && !following && !word && <Button size="sm" icon={LocateFixed} className="absolute! bottom-3 left-1/2 -translate-x-1/2 animate-rise shadow-float" onClick={() => setFollowing(true)}>回到目前位置</Button>}
    </div>
  );
}

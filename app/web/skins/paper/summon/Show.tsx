import { useEffect, useRef, useState } from 'react';
import type { LuckyDraw } from '../../../../shared/catalog';
import { Names } from '../../../features/lucky/Title';
import { RankBadge } from '../../../features/speakers/RankBadge';
import { Cover, cx } from '../../../ui';
import { burst } from '../../kit/burst';
import { gemOf, gemStyle } from '../../kit/gems';
import { ShowRoom, useShow } from '../../kit/show';
import { Village } from '../art';
import { showSounds } from '../sounds';
import './summon.css';

type Phase = 'wish' | 'warm' | 'fly' | 'near' | 'open';
const WISHES = ['夢想', '勇氣', '平安', '成長', '健康', '感恩'];
/** 天上的天燈：左、上（%）、大小。 */
const LONE = [[4, 5, .5], [56, 3, .42], [27, 11, .72], [80, 13, .86], [8, 26, .95], [50, 20, .5], [87, 33, .6], [24, 38, .55], [68, 29, .8], [4, 47, .5], [83, 50, 1], [36, 54, .46], [60, 46, .4]];
/** 烤暖一盞天燈要幾秒。 */
const WARM = 1.5;

/** 放天燈：選一個心願 → 按住烤暖 → 放手飛過雲層 → 星空裡有一盞回應你 → 打開是一張立體卡片。 */
export default function Show({ onClose }: { onClose: () => void }) {
  const show = useShow<Phase>(onClose, 'wish'), { phase, setPhase, draw, wait } = show;
  const [wish, setWish] = useState(''), [hot, setHot] = useState(false), open = useRef<() => void>(() => undefined);
  useEffect(() => { showSounds.enter(); }, []);

  function choose(word: string) { setWish(word); setHot(false); setPhase('warm'); showSounds.write(); }
  async function fly() {
    setPhase('fly'); showSounds.fly();
    const result = await show.call(wait(3.3));
    if (!result) return;
    const { glow, main, pair } = gemOf(result.track.speakerRank);
    setPhase('near'); showSounds.near(glow);
    await wait(1.5);
    await new Promise<void>(resolve => { const late = setTimeout(resolve, 8000); open.current = () => { clearTimeout(late); resolve(); }; });
    if (!show.alive()) return;
    setPhase('open'); showSounds.unfold();
    await wait(1.35);
    const x = innerWidth / 2, y = innerHeight * .34;
    showSounds.reveal(glow);
    burst({ x, y, kind: 'star5', count: 18 + glow * 8, colors: ['#ffd05a', '#fff8e6', main], power: 1.1 });
    burst({ x, y, kind: 'lantern', count: 10 + glow * 3, colors: ['#ff9a3d', '#e8542f', '#ffd05a'], power: 1.2, up: 1.1 });
    burst({ x, y, kind: 'confetti', count: 24 + glow * 14, colors: ['#ffe5d6', '#7fb3c9', '#2f9a7f', '#d13b5c', main, pair], power: 1.3, up: .7 });
    show.reveal();
  }
  const hint = phase === 'wish' ? { text: '選一個心願，寫在天燈上' } : phase === 'warm' ? hot ? { text: '放手，讓它飛！' } : { text: '按住天燈，把它烤暖', small: '暖了就放手，讓它帶著心願飛上去' } : phase === 'fly' ? { text: '帶著你的心願，飛上去…' } : phase === 'near' ? { text: '有一盞天燈回應你', small: '點一下，打開它' } : null;
  return (
    <ShowRoom show={show} look="pa-summon" hint={hint}>
      <div className={cx('pa-wide', hot && 'pa-hot')} key={show.round} data-phase={phase}>
        <span className="pa-night" /><span className="pa-stars" />
        {LONE.map(([left, top, z], i) => <i key={i} className="pa-lone" style={{ '--i': i, left: `${left}%`, top: `${top}%`, '--z': z } as React.CSSProperties} />)}
        <span className="pa-pass pa-pass-1" /><span className="pa-pass pa-pass-2" /><span className="pa-pass pa-pass-3" />
        <span className="pa-ground pa-ground-1"><span className="pa-hill pa-hill-1"><i /></span></span><span className="pa-ground pa-ground-2"><span className="pa-hill pa-hill-2"><i /></span></span>
        <span className="pa-ground pa-ground-3"><span className="pa-hill pa-hill-3"><Village /><i /></span></span>
        {phase !== 'near' && phase !== 'open' && phase !== 'answer' && <WishLamp word={wish} ready={phase === 'warm'} onHot={() => { setHot(true); showSounds.hot(); }} onLeave={() => void fly()} />}
        <span className="pa-ground pa-ground-4"><span className="pa-hill pa-hill-4"><i /></span></span>
        {phase === 'wish' && <Wishes onChoose={choose} />}
        {(phase === 'near' || phase === 'open' || phase === 'answer') && draw && <Reply draw={draw} open={phase !== 'near'} onOpen={() => open.current()} />}
      </div>
    </ShowRoom>
  );
}

function Wishes({ onChoose }: { onChoose: (word: string) => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  return <div className="pa-wishes">{WISHES.map((word, i) => <button key={word} ref={i ? undefined : first} type="button" data-silent onClick={() => onChoose(word)} style={{ '--i': i } as React.CSSProperties}>{word}</button>)}</div>;
}

/** 手裡的天燈。按住愈久愈亮；點一下也可以，會自己很快烤暖再飛。 */
function WishLamp({ word, ready, onHot, onLeave }: { word: string; ready: boolean; onHot: () => void; onLeave: () => void }) {
  const button = useRef<HTMLButtonElement>(null), my = useRef({ heat: 0, step: 0, frame: 0, last: 0, held: false, gone: false });
  const burn = (now: number) => {
    const state = my.current, pace = state.held ? WARM : .45;
    state.heat = Math.min(1, state.heat + Math.min(.05, (now - state.last) / 1000) / pace); state.last = now;
    button.current?.style.setProperty('--heat', state.heat.toFixed(3));
    const step = Math.floor(state.heat * 8);
    if (step > state.step) { state.step = step; if (step < 8) showSounds.warm(step); else onHot(); }
    if (state.heat < 1) state.frame = requestAnimationFrame(burn);
    else { state.frame = 0; if (!state.held) leave(); }
  };
  const light = () => { const state = my.current; if (!state.frame && state.heat < 1) { state.last = performance.now(); state.frame = requestAnimationFrame(burn); } };
  const leave = () => { if (my.current.gone) return; my.current.gone = true; onLeave(); };
  const down = () => { if (!ready || my.current.gone) return; my.current.held = true; light(); };
  const up = () => { const state = my.current; if (!state.held) return; state.held = false; if (state.heat >= 1) leave(); else light(); };
  useEffect(() => () => cancelAnimationFrame(my.current.frame), []);
  useEffect(() => { if (ready) button.current?.focus({ preventScroll: true }); }, [ready]);
  return (
    <div className="pa-hold">
      <button ref={button} type="button" data-silent disabled={!ready} aria-label="按住天燈烤暖，放手讓它飛" className="pa-wish-lamp" onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); down(); }} onPointerUp={up} onPointerCancel={up} onClick={event => { if (!event.detail && !my.current.held) light(); }} onContextMenu={event => event.preventDefault()}>
        <span className="pa-wish-halo" /><span className="pa-wish-cold" /><span className="pa-wish-warm" /><span className="pa-wish-ribs" />
        {word && <b key={word}>{[...word].map((letter, i) => <i key={i} style={{ '--i': i } as React.CSSProperties}>{letter}</i>)}</b>}
        <span className="pa-wish-flame" />
      </button>
      <svg viewBox="0 0 390 230" className="pa-hands" aria-hidden>{[0, 1].map(side => <g key={side} transform={side ? 'translate(390 0) scale(-1 1)' : undefined}><g className="pa-hand"><path d="M40 230C54 150 88 96 114 52Q124 38 134 48 140 58 128 76L112 108Q146 92 158 108 164 122 144 132 124 168 112 230Z" fill="#f3c199" /><path d="M112 108Q146 92 158 108 164 122 144 132L128 160Q136 128 112 108Z" fill="#a4553c" opacity=".2" /><path d="M22 236L44 168 126 182 112 236Z" fill="#d13b5c" /><path d="M42 174L46 160 130 174 127 189Z" fill="#ff8a6b" /></g></g>)}</svg>
    </div>
  );
}

/** 回來的那盞天燈。打開後是一張 90 度站起來的立體卡片，一層一層立起。 */
function Reply({ draw: { track }, open, onOpen }: { draw: LuckyDraw; open: boolean; onOpen: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => { button.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className={cx('pa-reply', open && 'pa-reply-open')} style={gemStyle(track.speakerRank)}>
      <button ref={button} type="button" data-silent disabled={open} aria-label="打開天燈" onClick={onOpen} className="pa-reply-lamp"><i /></button>
      <div data-prize className="pa-book" aria-hidden={!open}>
        <span data-prize-part className="pa-book-back"><i className="pa-book-sun" /></span><span className="pa-book-floor" />
        <span className="pa-book-layer pa-book-far"><i /></span>
        <span className="pa-book-layer pa-book-lamps"><i /><i /><i /><i /></span>
        <span className="pa-book-layer pa-book-photo"><span><Cover track={track} full eager /></span></span>
        <span className="pa-book-layer pa-book-near"><i /></span>
        <span data-prize-part className="pa-book-layer pa-book-name"><b><Names>{track.speakers}</Names></b><small><RankBadge rank={track.speakerRank} size={30} />{track.speakerRank}</small></span>
      </div>
    </div>
  );
}

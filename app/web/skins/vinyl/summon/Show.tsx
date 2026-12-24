import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { LuckyDraw } from '../../../../shared/catalog';
import { Names } from '../../../features/lucky/Title';
import { RankBadge } from '../../../features/speakers/RankBadge';
import { Cover, cx } from '../../../ui';
import { starText } from '../../kit/art';
import { burst } from '../../kit/burst';
import { gemOf, gemStyle } from '../../kit/gems';
import { ShowRoom, useShow } from '../../kit/show';
import { printStyle } from '../art';
import { showSounds } from '../sounds';
import './summon.css';

type Phase = 'coin' | 'lights' | 'pick' | 'drop' | 'open';
const HINTS = { coin: { text: '投一枚星幣，選一首', small: '拖進投幣孔，或點一下' }, lights: { text: '點唱機醒過來了…' }, pick: { text: '選一首今天想聽的', small: '憑感覺，點一張唱片' }, drop: { text: '唱針落下…' } } as const;
const never = () => new Promise<never>(() => undefined);

/** 點唱機：投幣 → 燈管一條條亮起來 → 選一張唱片 → 唱針落下 → 唱片飛到眼前，揭曉。 */
export default function Show({ onClose }: { onClose: () => void }) {
  const show = useShow<Phase>(onClose, 'coin'), { phase, setPhase, draw, wait } = show;
  const [lit, setLit] = useState(0), [picked, setPicked] = useState(2), choose = useRef<(index: number) => void>(() => undefined);
  useEffect(() => { showSounds.enter(); }, []);

  async function insert() {
    let going = true; // 斷線回到詢問畫面後，這一輪的開場就不要再往下演
    const next = async (seconds: number) => { await wait(seconds); if (!going) await never(); };
    setLit(0); setPhase('lights'); showSounds.coin();
    const opening = (async () => {
      await next(.7);
      for (const n of [1, 2, 3, 4]) { setLit(n); showSounds.tube(n - 1); await next(.24); }
      await next(.3); setPhase('pick');
      const index = await new Promise<number>(resolve => { const late = setTimeout(() => resolve(2), 8000); choose.current = i => { clearTimeout(late); resolve(i); }; });
      await next(0); setPicked(index); setPhase('drop'); showSounds.pick();
      await next(1.3); showSounds.needle();
      await next(1.2);
    })();
    const result = await show.call(opening);
    if (!result) { going = false; return; }
    setPhase('open'); showSounds.rise();
    await wait(1.05);
    const { glow, main, pair } = gemOf(result.track.speakerRank), x = innerWidth / 2, y = innerHeight * .3;
    showSounds.reveal(glow);
    burst({ x, y, kind: 'note', count: 26 + glow * 6, colors: ['#e0692a', '#e3a72f', '#2fd0b4', '#ffe3b0', main], power: 1.3 + glow * .1, up: .5 });
    burst({ x, y, kind: glow > 2 ? 'star5' : 'confetti', count: 26 + glow * 10, colors: ['#ffd98a', '#e3a72f', main, pair, '#e0692a'], power: 1.2, up: .6 });
    show.reveal();
  }
  const on = phase === 'coin' || phase === 'ask' ? 0 : lit, playing = phase === 'drop' || phase === 'open' || phase === 'answer';
  return (
    <ShowRoom show={show} look="vi-summon" hint={phase in HINTS ? HINTS[phase as keyof typeof HINTS] : null}>
      <div className="vi-bar" key={show.round} data-phase={phase}>
        <span className="vi-bar-glow" data-on={on === 4 || undefined} />
        <div className="vi-juke">
          <Cabinet lit={on} />
          {playing && <span className="vi-served" aria-hidden style={{ '--from': picked - 2, ...printStyle(picked) } as React.CSSProperties}><span className="vi-served-turn"><span className="vi-grooves" /><i /></span><span className="vi-sheen" /></span>}
          <svg viewBox="0 0 390 860" className="vi-juke-arm" data-on={playing || undefined} aria-hidden><g><path d="M284 262V176L276 160" fill="none" stroke="#6e675d" strokeWidth="8" strokeLinejoin="round" /><path d="M284 262V176L276 160" fill="none" stroke="#fffaf0" strokeWidth="4" strokeLinejoin="round" /><rect x="266" y="150" width="17" height="22" rx="3" fill="#1f1812" transform="rotate(-27 274 161)" /></g><circle cx="284" cy="262" r="13" fill="#d8cfbf" stroke="#4a4039" strokeWidth="5" /></svg>
          <div className="vi-rack">{[0, 1, 2, 3, 4].map(i => <button key={i} type="button" data-silent disabled={phase !== 'pick'} data-gone={playing && i === picked || undefined} aria-label={`選第 ${i + 1} 張唱片`} onClick={() => choose.current(i)} style={{ '--i': i, ...printStyle(i) } as React.CSSProperties}><span>★</span><i /></button>)}</div>
          <p className="vi-sign" aria-hidden><b>{phase === 'pick' ? '選一首' : playing ? '♪ 播放中' : '召喚繁星'}</b><span data-run={on === 4 || undefined}>{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}</span></p>
          {phase === 'coin' && <Coin onInsert={() => void insert()} />}
        </div>
        {(phase === 'open' || phase === 'answer') && draw && <Winner draw={draw} />}
      </div>
    </ShowRoom>
  );
}

const TUBES = [['#ff5a2a', 128], ['#2fd0b4', 144], ['#ffc53d', 160], ['#ff5a2a', 176]] as const;
const arch = (r: number) => `M${195 - r} 612V222A${r} ${r} 0 0 1 ${195 + r} 222V612`;
/** 機身：胡桃木、四條霓虹管、玻璃窗、喇叭布、投幣孔。 */
const Cabinet = ({ lit }: { lit: number }) => (
  <svg viewBox="0 0 390 860" className="vi-cabinet" aria-hidden>
    <defs>
      <linearGradient id="vi-jw"><stop stopColor="#3b1a0a" /><stop offset=".5" stopColor="#a55a28" /><stop offset="1" stopColor="#3b1a0a" /></linearGradient>
      <linearGradient id="vi-jc" x2="0" y2="1"><stop stopColor="#fffaf0" /><stop offset=".5" stopColor="#9b9283" /><stop offset="1" stopColor="#efe7d8" /></linearGradient>
      <radialGradient id="vi-ji" cy=".35"><stop stopColor="#fff0c4" /><stop offset="1" stopColor="#d9791f" /></radialGradient>
      <radialGradient id="vi-jo" cy=".35"><stop stopColor="#8a6a48" /><stop offset="1" stopColor="#3f220f" /></radialGradient>
      <filter id="vi-jg" x="-30%" y="-20%" width="160%" height="140%"><feGaussianBlur stdDeviation="9" /></filter>
    </defs>
    <ellipse cx="195" cy="800" rx="196" ry="22" fill="#000" opacity=".5" />
    <path d="M6 796V222A189 189 0 0 1 384 222V796Z" fill="url(#vi-jw)" stroke="#230d03" strokeWidth="3" /><path d="M18 780V222A177 177 0 0 1 372 222V780" fill="none" stroke="#d9a04a" strokeOpacity=".5" strokeWidth="2" />
    {TUBES.map(([color, r], i) => <g key={r} className="vi-tube-line" data-lit={i < lit || undefined} fill="none"><path d={arch(r)} stroke="#2a1006" strokeWidth="13" /><path d={arch(r)} stroke={color} strokeWidth="13" filter="url(#vi-jg)" className="vi-tube-halo" /><path d={arch(r)} stroke={color} strokeWidth="11" className="vi-tube-color" /><path d={arch(r + 2)} stroke="#fff" strokeOpacity=".75" strokeWidth="3" className="vi-tube-shine" /><path d={arch(r)} stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeDasharray="26 330" className="vi-tube-run" style={{ animationDelay: `${i * -.7}s` }} /></g>)}
    <path d="M85 420V222A110 110 0 0 1 305 222V420Z" fill="url(#vi-jo)" /><path d="M85 420V222A110 110 0 0 1 305 222V420Z" fill="url(#vi-ji)" className="vi-window" data-lit={lit > 3 || undefined} /><path d="M85 420V222A110 110 0 0 1 305 222V420Z" fill="none" stroke="url(#vi-jc)" strokeWidth="8" />
    <circle cx="195" cy="214" r="86" fill="#5d564e" opacity=".55" /><circle cx="195" cy="214" r="84" fill="url(#vi-jc)" /><circle cx="195" cy="214" r="77" fill="#3a302a" /><circle cx="195" cy="214" r="6" fill="#d8cfbf" />
    {Array.from({ length: 15 }, (_, i) => <path key={i} d={`M${83 + i * 16} 536V650`} stroke={i % 2 ? '#d9a04a' : '#4e230c'} strokeWidth="9" />)}{['#e0692a', '#e3a72f', '#1f8a80'].map((color, i) => <path key={color} d={`M19 ${688 + i * 15}H371`} stroke={color} strokeWidth="11" opacity=".85" />)}<circle cx="195" cy="703" r="38" fill="url(#vi-jc)" /><circle cx="195" cy="703" r="32" fill="#4a240e" /><polygon points={starText(195, 705, 21)} fill="#e3a72f" /><path d="M40 760H350" stroke="url(#vi-jc)" strokeWidth="7" strokeLinecap="round" /><path d="M68 652H322M68 534H322" stroke="url(#vi-jc)" strokeWidth="8" strokeLinecap="round" />
    <circle cx="195" cy="592" r="54" fill="url(#vi-jc)" /><circle cx="195" cy="592" r="46" fill="#c94a14" /><circle cx="195" cy="592" r="46" fill="none" stroke="#ffd98a" strokeWidth="3" strokeDasharray="2 7" /><rect x="189" y="567" width="12" height="50" rx="4" fill="#1b0c05" stroke="#ffd98a" strokeWidth="1.5" className="vi-coin-slot" />
  </svg>
);

/** 星幣：拖到投幣孔，或點一下。放手就會自己滾進去。 */
function Coin({ onInsert }: { onInsert: () => void }) {
  const button = useRef<HTMLButtonElement>(null), my = useRef({ x: 0, y: 0, on: false, moved: false, done: false });
  const set = (x: number, y: number) => { button.current!.style.setProperty('--dx', `${x}px`); button.current!.style.setProperty('--dy', `${y}px`); };
  const finish = () => { if (my.current.done) return; my.current.done = true; button.current!.classList.add('vi-coin-go'); setTimeout(onInsert, 620); };
  const down = (event: PointerEvent) => { if (my.current.done) return; event.currentTarget.setPointerCapture(event.pointerId); Object.assign(my.current, { x: event.clientX, y: event.clientY, on: true, moved: false }); showSounds.lift(); };
  const move = (event: PointerEvent) => {
    const state = my.current;
    if (!state.on || state.done) return;
    const x = event.clientX - state.x, y = event.clientY - state.y;
    set(x, y);
    if (y < innerHeight * -.11 && Math.abs(x) < 60) { state.on = false; finish(); } // 已經拖到孔邊了
  };
  const up = () => { if (!my.current.on) return; my.current.on = false; finish(); };
  useEffect(() => button.current?.focus({ preventScroll: true }), []);
  return (
    <button ref={button} type="button" data-silent aria-label="投入星幣，召喚繁星" className="vi-coin" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={event => { if (!event.detail) finish(); }} onContextMenu={event => event.preventDefault()}>
      <svg viewBox="0 0 80 80" aria-hidden><defs><radialGradient id="vi-co" cx=".35" cy=".28" r=".85"><stop stopColor="#fff2c2" /><stop offset=".5" stopColor="#f1b83a" /><stop offset="1" stopColor="#a8650f" /></radialGradient></defs><circle cx="40" cy="40" r="38" fill="url(#vi-co)" stroke="#8a530c" strokeWidth="3" /><circle cx="40" cy="40" r="30" fill="none" stroke="#9c6410" strokeWidth="2" /><polygon points={starText(40, 41, 21)} fill="#9c6410" /><polygon points={starText(39, 40, 19)} fill="#ffe08c" /></svg>
    </button>
  );
}

/** 答案：唱片飛到眼前。獎銜高的是金唱片。 */
function Winner({ draw: { track } }: { draw: LuckyDraw }) {
  const gold = gemOf(track.speakerRank).glow > 3;
  return (
    <div data-prize className={cx('vi-winner', gold && 'vi-winner-gold')} style={gemStyle(track.speakerRank)}>
      <span className="vi-winner-rays" />
      <div data-prize-part className="vi-winner-disc"><span className="vi-winner-turn">{gold ? <span className="vi-metal" /> : <span className="vi-grooves" />}</span><span className="vi-winner-photo"><Cover track={track} full eager /></span><span className="vi-sheen" /></div>
      <div data-prize-part className="vi-winner-plate"><b><Names>{track.speakers}</Names></b><span><RankBadge rank={track.speakerRank} size={36} />{track.speakerRank}</span></div>
    </div>
  );
}

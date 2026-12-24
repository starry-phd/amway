import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { deal, dealt, turns } from '../../core/shuffle';
import { saved } from '../../core/store';
import { toast } from '../../ui/feedback';
import { useFullscreen } from '../lucky/summon';
import { openStage, type Dragon } from './stage';
import './credit.css';

const KEY = 'echo_dragons';
/** ground：龍還沒出來前的底色；how：怎麼玩，寫在畫面下方；tone：那行字的顏色。 */
const LOOKS: Record<Dragon, { ground: string; how: string; tone: string }> = {
  gold: { ground: '#a51419', how: '拖著龍珠跑，龍會追', tone: '#ffe3a0' },
  ink: { ground: '#f2e8d3', how: '點一下龍的眼睛，牠就飛起來', tone: '#5b4d38' },
  dust: { ground: '#101a45', how: '點一下，星星變成一條龍', tone: '#d7e2ff' },
  baby: { ground: '#ffd043', how: '摸牠、抓牠、放開牠', tone: '#6b2f0c' },
  solid: { ground: '#0d4f42', how: '拖著轉一圈，點一下噴火', tone: '#d9f3e8' }
};
const DRAGONS = Object.keys(LOOKS) as Dragon[];

/** App 作者資訊：「系統設計 杜杜龍」的全螢幕動畫，每次打開都換一條龍。from：從手指按的地方展開。 */
export default function Author({ from, onClose }: { from: { x: number; y: number }; onClose: () => void }) {
  const dialog = useFullscreen(onClose), stage = useRef<HTMLDivElement>(null);
  const [dragon, setDragon] = useState(() => deal(DRAGONS, turns(KEY)));
  useEffect(() => {
    let over = false, shut = () => {};
    openStage(stage.current!, dragon, () => over).then(close => {
      if (over) return close();
      shut = close;
      stage.current!.dataset.on = '';
      saved.set(KEY, dealt(DRAGONS, turns(KEY), dragon));
    }).catch(() => {
      if (over) return;
      // 沒有 WebGL 的裝置畫不出星塵和立體的，改用金龍
      if (dragon !== 'gold') return setDragon('gold');
      toast.error('動畫沒有下載成功，請檢查網路後再試一次');
      onClose();
    });
    return () => { over = true; shut(); };
  }, [dragon]);
  return (
    <dialog ref={dialog} aria-label="App 作者資訊" className="author" data-dragon={dragon} onCancel={event => { event.preventDefault(); onClose(); }}
      style={{ '--credit': LOOKS[dragon].ground, '--tone': LOOKS[dragon].tone, '--x': `${from.x}px`, '--y': `${from.y}px` } as React.CSSProperties}>
      <p className="sr-only">系統設計 杜杜龍</p>
      <div ref={stage} className="credit-stage" aria-hidden />
      {/* 放不下一行時，換在標點後面 */}
      <p className="author-how">{LOOKS[dragon].how.match(/[^，、]+[，、]?/g)!.map(part => <span key={part}>{part}</span>)}</p>
      <button type="button" aria-label="關閉" onClick={onClose} className="author-close"><X className="size-6" aria-hidden /></button>
    </dialog>
  );
}

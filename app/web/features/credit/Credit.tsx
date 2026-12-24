import { useEffect, useRef, useState } from 'react';
import { saved } from '../../core/store';
import { Tip } from '../../ui';
import { nextDragon, remember, type Dragon } from './pick';
import './credit.css';

const KEY = 'echo_dragons';
/** ground：龍還沒出來前的底色。 */
const LOOKS: Record<Dragon, { ground: string; how: string }> = {
  gold: { ground: '#a51419', how: '拖著龍珠跑，金龍會追過來。' },
  ink: { ground: '#f2e8d3', how: '點一下龍的眼睛，牠就飛起來；再按著畫面，牠會跟著你的手指。' },
  dust: { ground: '#101a45', how: '點一下，名字散成星星，再聚成一條龍。' },
  baby: { ground: '#ffd043', how: '摸摸牠、把牠抓起來再放開；沒人理牠就會睡著。' },
  solid: { ground: '#0d4f42', how: '左右拖著可以轉一圈，點一下會噴火。' }
};

/** 頁面最底下的署名「系統設計 杜杜龍」。每次進來都換一條龍；快捲到了才下載，不拖慢頁面。 */
export function Credit() {
  const [dragon, setDragon] = useState<Dragon | null>(() => nextDragon(saved.get<string[]>(KEY, [])));
  const box = useRef<HTMLElement>(null), stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!dragon) return;
    let over = false, close = () => {};
    const open = async () => {
      const { openStage } = await import('./stage');
      if (over) return;
      const shut = await openStage(stage.current!, dragon, () => over);
      if (over) { shut(); return; }
      close = shut;
      stage.current!.dataset.on = '';
      saved.set(KEY, remember(saved.get<string[]>(KEY, []), dragon));
    };
    const near = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      near.disconnect();
      // 沒有 WebGL 的裝置畫不出星塵和立體的，改用金龍；連金龍都不行就不放
      open().catch(() => { if (!over) setDragon(dragon === 'gold' ? null : 'gold'); });
    }, { rootMargin: '300px' });
    near.observe(box.current!);
    return () => { over = true; near.disconnect(); close(); };
  }, [dragon]);
  if (!dragon) return null;
  return (
    <footer ref={box} className="credit" data-dragon={dragon} style={{ '--credit': LOOKS[dragon].ground } as React.CSSProperties}>
      <p className="sr-only">系統設計 杜杜龍</p>
      <div ref={stage} className="credit-stage" aria-hidden />
      <span className="credit-tip"><Tip about="怎麼和龍玩">{LOOKS[dragon].how}</Tip></span>
    </footer>
  );
}

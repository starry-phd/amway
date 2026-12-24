import { BookOpen } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { theme } from '../../core/theme';
import { Button } from '../../ui';
import { calm } from '../kit/prefs';
import { Safe } from '../Safe';
import { paintCrown } from './paint/crown';
import { Album, albumFailed } from './Seal';
import { sealColor } from './stage';

/** 皇冠大使頁：一頂用泥金一筆一筆畫出來的皇冠，旁邊可以翻印譜。點一下重畫一次。 */
export function CrownArt() {
  const canvas = useRef<HTMLCanvasElement>(null), again = useRef<() => void>(() => undefined);
  const dark = theme.use(state => state.dark);
  const [album, setAlbum] = useState(false);
  useEffect(() => {
    const pen = canvas.current!.getContext('2d')!;
    let frame = 0;
    again.current = () => {
      cancelAnimationFrame(frame);
      const begin = performance.now();
      const draw = (now: number) => { const t = calm() ? 1 : Math.min(1, (now - begin) / 2300); pen.clearRect(0, 0, 720, 440); paintCrown(pen, 720, 440, t, dark, sealColor()); if (t < 1) frame = requestAnimationFrame(draw); };
      frame = requestAnimationFrame(draw);
    };
    again.current();
    return () => cancelAnimationFrame(frame);
  }, [dark]);
  return (
    <>
      <canvas ref={canvas} width={720} height={440} className="ink-crown" aria-hidden onClick={() => again.current()} />
      <Button variant="outline" icon={BookOpen} className="order-last mt-3" onClick={() => setAlbum(true)}>翻開 24 枚獎章的印譜</Button>
      {album && <Safe onFail={albumFailed(() => setAlbum(false))}><Album rank="創辦人皇冠大使" onClose={() => setAlbum(false)} /></Safe>}
    </>
  );
}

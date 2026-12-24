import { useEffect, useRef, useState } from 'react';
import { Names } from '../../../features/lucky/Title';
import { RankBadge } from '../../../features/speakers/RankBadge';
import type { Track } from '../../../../shared/types';
import { Cover, cx } from '../../../ui';
import { burst } from '../../kit/burst';
import { gemOf } from '../../kit/gems';
import { ShowRoom, useShow } from '../../kit/show';
import { showSounds } from '../sounds';
import './summon.css';

type Phase = 'draw' | 'close';
const FACES = 7;
/** 線繞一圈的秒數；換一張臉的秒數。 */
const ROUND = 3.2, EACH = ROUND / FACES;

/** 一條線慢慢繞成一圈，圈裡的講師一位一位換過去；線接起來的那一刻，就是回應你的那一位。急的人點一下就直接接起來。 */
export default function Show({ onClose }: { onClose: () => void }) {
  const show = useShow<Phase>(onClose, 'draw'), { phase, setPhase, draw, wait, summon } = show;
  const [faces, setFaces] = useState<Track[]>([]), [at, setAt] = useState(0);
  const line = useRef<SVGCircleElement>(null), hurry = useRef<() => void>(() => undefined);
  useEffect(() => { showSounds.enter(); }, []);
  useEffect(() => { if (phase === 'draw') void run(); }, [phase]);

  async function run() {
    setFaces(summon.faces(FACES)); setAt(0);
    let step = 0;
    const timer = setInterval(() => { step += 1; if (!show.alive() || step >= FACES) return clearInterval(timer); setAt(step); showSounds.step(step); }, EACH * 1000);
    const result = await show.call(Promise.race([wait(ROUND), new Promise<void>(resolve => { hurry.current = resolve; })])).finally(() => clearInterval(timer));
    if (!result) return;
    // 線從現在走到的地方接完最後一段
    line.current?.style.setProperty('--from', getComputedStyle(line.current).strokeDashoffset);
    setPhase('close'); showSounds.close();
    await wait(.75);
    const { glow } = gemOf(result.track.speakerRank), brand = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#b52a18';
    showSounds.reveal(glow);
    burst({ x: innerWidth / 2, y: innerHeight * .32, kind: 'star5', count: 10 + glow * 3, colors: [brand], power: 1.1, up: .7 });
    show.reveal();
  }
  const found = (phase === 'close' || phase === 'answer') && draw;
  return (
    <ShowRoom show={show} look="si-summon" hint={phase === 'draw' ? { text: '正在為你挑選…', small: '點一下畫面可以快一點' } : null}>
      <div className="si-scene" key={show.round} data-phase={phase} onClick={() => hurry.current()}>
        <div className="si-circle" data-prize>
          <span className="si-circle-photo" data-prize-part>
            {found ? <Cover track={found.track} full eager className="si-found" /> : faces.slice(0, at + 1).slice(-2).map(track => <Cover key={track.id} track={track} eager className="si-face" />)}
            <svg viewBox="0 0 120 120" aria-hidden><circle cx="60" cy="60" r="56" /><circle ref={line} cx="60" cy="60" r="56" pathLength="100" className={cx('si-round', found && 'si-round-done')} /></svg>
          </span>
          {found && <span className="si-circle-name" data-prize-part><b><Names>{found.track.speakers}</Names></b>{found.track.speakerRank && <small><RankBadge rank={found.track.speakerRank} size={34} />{found.track.speakerRank}</small>}</span>}
        </div>
      </div>
    </ShowRoom>
  );
}

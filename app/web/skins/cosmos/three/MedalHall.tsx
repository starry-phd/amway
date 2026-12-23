import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { navigate } from 'wouter/use-browser-location';
import { Group } from 'three';
import { to } from '../../../core/links';
import { useTracks } from '../../../core/query';
import { useFullscreen } from '../../../features/lucky/summon';
import { BADGES, badgeUrl } from '../../../features/speakers/RankBadge';
import { afterSheet } from '../../../features/shared/urlState';
import { groupSpeakers, plainRank } from '../../../features/speakers/speakers';
import { cx } from '../../../ui';
import { gemOf, gemStyle } from '../../kit/gems';
import { medalSounds } from '../sounds';
import { particles, rays } from './effects';
import { createWorld, loadImage, near, noiseTexture, screenColor } from './kit';
import { light, spinner, strike } from './metal';
import './medal.css';

const SIZE = 3.5;

/** 獎章館：一枚一枚拿起來轉。左右滑獎章會轉動，下面那排換另一枚。 */
export default function MedalHall({ rank, onClose }: { rank: string; onClose: () => void }) {
  const dialog = useFullscreen(onClose);
  const canvas = useRef<HTMLCanvasElement>(null), strip = useRef<HTMLDivElement>(null), area = useRef<HTMLDivElement>(null);
  const show = useRef<(rank: string) => void>(() => undefined);
  const [name, setName] = useState(rank);
  const index = BADGES.indexOf(name), go = (step: number) => { const next = BADGES[(index + step + BADGES.length) % BADGES.length]; setName(next); medalSounds.flick(); };
  const { data: tracks = [] } = useTracks();
  const speakers = useMemo(() => groupSpeakers(tracks).filter(speaker => plainRank(speaker.rank) === name).sort((a, b) => b.tracks.length - a.tracks.length), [tracks, name]);

  useEffect(() => {
    const world = createWorld(canvas.current!, 30, 9), { scene, view } = world, holder = new Group(), beams = rays(noiseTexture(64)), dust = particles(160), turn = spinner(canvas.current!, medalSounds.flick, true);
    light(world);
    beams.mesh.position.z = -2.5;
    scene.add(beams.mesh, holder, dust.points);
    // 畫布鋪滿整個視窗，獎章放在上面那一塊的正中間
    const middle = () => { const box = area.current!.getBoundingClientRect(); return { y: (.5 - (box.top + box.height / 2) / innerHeight) * view.h, h: box.height / innerHeight * view.h }; };
    let home = { y: 0, h: 1 };
    world.onFit(() => { home = middle(); beams.mesh.position.y = home.y * 1.25; });
    let coming: Group | null = null, going: Group | null = null, wanted = '', pop = 0, colors = ['#ffffff'], power = 0;
    show.current = async next => {
      wanted = next;
      const image = await loadImage(badgeUrl(next) || '');
      if (!image || wanted !== next || !canvas.current) return;
      const medal = strike(image, next), gem = gemOf(next);
      if (going) drop(going);
      going = coming; coming = medal; holder.add(medal); medal.scale.setScalar(.01);
      colors = [gem.main, gem.pair, '#ffffff']; beams.set.tint.value.copy(screenColor(gem.aura));
      pop = 1; power = 1.8; turn.from(-5.2, 13); medalSounds.open();
      dust.burst(0, home.y, .6, 60, colors, 3.4);
    };
    const drop = (medal: Group) => { holder.remove(medal); medal.traverse((item: any) => { item.geometry?.dispose(); for (const key of ['map', 'bumpMap', 'emissiveMap']) item.material?.[key]?.dispose(); item.material?.dispose(); }); };
    world.onUpdate((step, time) => {
      const { angle, tilt } = turn.step(step), size = Math.min(SIZE, view.w * 1.35, home.h * .82);
      if (coming) { coming.rotation.set(tilt + Math.sin(time * .9) * .05, angle, 0); coming.position.y = home.y + Math.sin(time * 1.3) * .06; coming.scale.setScalar(coming.scale.x + (size - coming.scale.x) * near(7, step)); }
      if (going) { going.position.z -= step * 9; going.position.x -= step * 6; going.rotation.y += step * 9; going.scale.multiplyScalar(1 - near(7, step)); if (going.scale.x < .05) { drop(going); going = null; } }
      power += (.62 - power) * near(2, step); pop -= step;
      beams.set.time.value = time; beams.set.power.value = power; beams.mesh.scale.setScalar(Math.max(view.w, view.h) * 1.9);
      if (Math.random() < step * 9) dust.burst((Math.random() - .5) * 2.4, home.y + (Math.random() - .5) * 3.4, .5, 1, colors, .3);
      dust.update(step, canvas.current?.height || 1);
    });
    world.start();
    return () => { wanted = ''; turn.stop(); world.destroy(); };
  }, []);
  useEffect(() => { show.current(name); strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); }, [name]);

  return (
    <dialog ref={dialog} aria-label="獎章館" className="hall dark" style={gemStyle(name)} onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={event => { if (event.key === 'ArrowLeft') go(-1); if (event.key === 'ArrowRight') go(1); }}>
      <canvas ref={canvas} className="hall-canvas" aria-label={`${name}獎章，左右滑可以轉動`} role="img" />
      <div ref={area} className="hall-stage">
        <button type="button" aria-label="上一枚" className="hall-arrow left-2" onClick={() => go(-1)}><ChevronLeft className="size-7" aria-hidden /></button>
        <button type="button" aria-label="下一枚" className="hall-arrow right-2" onClick={() => go(1)}><ChevronRight className="size-7" aria-hidden /></button>
      </div>
      <div className="hall-text" aria-live="polite">
        <h1 key={name} className="hall-name">{name}</h1>
        {speakers.length
          ? <><p className="text-white/80">有 {speakers.length} 位講師</p><p className="flex max-h-24 flex-wrap justify-center gap-2 overflow-y-auto">{speakers.slice(0, 8).map(speaker => <button key={speaker.name} type="button" onClick={() => { onClose(); afterSheet(() => navigate(to.speaker(speaker.name))); }} className="hall-chip">{speaker.name}</button>)}</p></>
          : <p className="text-white/80">還沒有這個獎銜的講師錄音</p>}
      </div>
      <div ref={strip} className="hall-strip">
        {BADGES.map(item => <button key={item} type="button" aria-label={item} aria-pressed={item === name} onClick={() => setName(item)} className={cx('hall-pin', item === name && 'hall-on')}><img src={badgeUrl(item)} alt="" loading="lazy" decoding="async" /></button>)}
      </div>
      <button type="button" aria-label="關閉" onClick={onClose} className="hall-close"><X className="size-6" aria-hidden /></button>
    </dialog>
  );
}

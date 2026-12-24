import { Color, Euler, Quaternion, Raycaster, Vector2, Vector3 } from 'three';
import type { Track } from '../../../../shared/types';
import { gemOf, type Gem } from '../../kit/gems';
import { prefs } from '../../kit/prefs';
import { summonSounds } from '../sounds';
import { cardFactory, CARD_H, paintBack, paintFront, toTexture, type Card } from './cards';
import { particles, rays, wormhole } from './effects';
import { back as overshoot, brandColor, clamp, createWorld, easeInOut, easeOut, lerp, near, noiseTexture } from './kit';

const DECK = 15, FAN = 5;
/** 展示的卡片比較靠近鏡頭，所以要縮一點才會剛好是排版的大小。 */
const CLOSE = 1.2, FRONT = (12 - CLOSE) / 12;
type Mode = 'orbit' | 'cyclone' | 'fan' | 'focus' | 'show' | 'gone';
type Actor = Card & { mode: Mode; index: number; spin: number; lift: number; dressed: boolean };

/** 每個姿勢都只算「應該在哪裡」，卡片自己平滑地飛過去，所以隨時可以切換、略過。 */
const place = new Vector3(), turn = new Quaternion(), euler = new Euler(), WHITE = new Color('#cfd6ff');

/** 抽卡的 3D 舞台。順序由 SummonShow 決定：蓄力 → 旋風 → 發牌 → 翻牌 → 展示。 */
export function createSummonScene(canvas: HTMLCanvasElement) {
  const world = createWorld(canvas, 40, 12), { scene, camera, view } = world, lite = prefs.get().motion === 'lite';
  const noise = noiseTexture(), brand = brandColor(), brandCss = `#${brand.getHexString('')}`;
  const hole = wormhole(noise, brand), beams = rays(noise), dust = particles(lite ? 160 : 460);
  const backArt = paintBack(brandCss), backMap = toTexture(backArt), plain = document.createElement('canvas');
  plain.width = plain.height = 4; const pen = plain.getContext('2d')!; pen.fillStyle = '#999'; pen.fillRect(0, 0, 4, 4);
  const make = cardFactory(backMap, toTexture(plain)), base = gemOf('');
  const cards: Actor[] = Array.from({ length: DECK }, (_, index) => ({ ...make(base), mode: 'gone', index, spin: 0, lift: 0, dressed: false }));
  scene.add(hole.mesh, beams.mesh, ...cards.map(card => card.group), dust.points);
  beams.mesh.position.z = -2.2;

  let rise = .1, wide = 1, asking = false;
  const room = { top: 0, bottom: .4 }; // 詢問時整圈牌可以用的地方（畫面高度的幾分之幾）
  const coreY = () => view.h * rise;
  const center = { y: 0, size: 1 }; // 展示時卡片的位置和大小，由畫面排版決定
  let charge = 0, power = 0, turning = 0, spin = 0, hover = -1, chosen: Actor | null = null, gem: Gem = base, beam = 0, beamGoal = 0, shake = 0, falling = false;
  let lean = { x: 0, y: 0 }, leaning = { x: 0, y: 0 }, held = 0, fling = 0;
  const tint = new Color().copy(brand), tintGoal = new Color().copy(brand);
  let hurry = 1, dragging = false, hush = () => {};
  type Tween = { from: number; seconds: number; run: (t: number) => void; done: () => void; at: number };
  let tweens: Tween[] = [];
  const over = (seconds: number, run: (t: number) => void = () => {}) => new Promise<void>(done => { tweens.push({ from: 0, seconds, run, done, at: 0 }); });

  /** 詢問時整圈牌剛好放進文字上方的空間。前排的牌比較近、看起來比較大，所以上下要分開算透視。 */
  function ring() {
    const full = Math.min(view.w * .5, view.h * .3);
    if (!asking) return { y: .1, size: 1 };
    const top = (.5 - room.top) * view.h, bottom = (.5 - room.bottom) * view.h, half = .32 + .22 * CARD_H, deep = .774 / 12;
    const unit = clamp((top - bottom) / (2 * half + deep * (top + bottom)), .1, full);
    return { y: (top * (1 - deep * unit) + bottom * (1 + deep * unit)) / 2 / view.h, size: unit / full };
  }

  function pose(card: Actor, time: number): number {
    const { index } = card, unit = Math.min(view.w * .5, view.h * .3) * (card.mode === 'orbit' ? wide : 1);
    if (card.mode === 'orbit') {
      const a = index / DECK * 6.283 + spin, r = unit * lerp(.86, .42, easeInOut(charge));
      place.set(Math.cos(a) * r, coreY() + Math.sin(a * 2 + time) * .1 + Math.sin(a) * r * .28, Math.sin(a) * r * .9);
      euler.set(.16 + charge * .4, Math.PI / 2 - a + charge * 1.1, Math.sin(a + time) * .12); turn.setFromEuler(euler);
      return unit * .44;
    }
    if (card.mode === 'cyclone') {
      const t = (index / DECK + time * .07) % 1, a = index * 2.4 + spin * (1.3 - t * .5), r = unit * (.35 + t * .95);
      place.set(Math.cos(a) * r, coreY() + (t - .5) * view.h * .78, Math.sin(a) * r);
      euler.set(Math.sin(time * 3 + index) * .5, Math.PI / 2 - a + .5, Math.cos(time * 2.6 + index * 2) * .6); turn.setFromEuler(euler);
      return unit * .5;
    }
    if (card.mode === 'fan') {
      const slot = index - (FAN - 1) / 2, wide = Math.min(view.w * .87, view.h * .72), size = wide * .3, up = card.lift;
      place.set(slot * wide * .172, coreY() * .6 - slot * slot * wide * .022 + Math.sin(time * 1.6 + index) * .05 + up * size * .28, index * .14 + up * 1.2);
      euler.set(-.06, Math.PI + Math.sin(time * 1.1) * .06 + leaning.x * .2, slot * .115 * (1 - up)); turn.setFromEuler(euler);
      return size * (1 + up * .12);
    }
    if (card.mode === 'focus' || card.mode === 'show') {
      const tremble = card.mode === 'focus' ? shake : 0, calm = card.mode === 'show' ? 1 : 0;
      place.set(Math.sin(time * 71) * tremble * .07, center.y + Math.cos(time * 63) * tremble * .07 + calm * Math.sin(time * 1.3) * .05, CLOSE);
      euler.set((-leaning.y * .5 + Math.sin(time * .9) * .05) * calm + Math.sin(time * 47) * tremble * .03, Math.PI + card.spin + held + (leaning.x * .6 + Math.sin(time * .7) * .13) * calm, Math.sin(time * 59) * tremble * .04); turn.setFromEuler(euler);
      return center.size;
    }
    place.set(0, coreY(), -3); euler.set(0, spin * 2, 0); turn.setFromEuler(euler);
    return .001;
  }

  world.onUpdate((step, time) => {
    for (const tween of [...tweens]) { tween.at += step * hurry; const t = clamp(tween.at / tween.seconds); tween.run(t); if (t === 1) { tweens = tweens.filter(item => item !== tween); tween.done(); } }
    power += ((cards.some(card => card.mode === 'cyclone') ? 1 : charge * .85) - power) * near(5, step);
    turning += step * (.35 + power * 5.5); spin += step * (.55 + power * 7.5);
    const goal = ring(); rise += (goal.y - rise) * near(4, step); wide += (goal.size - wide) * near(4, step);
    leaning.x += (lean.x - leaning.x) * near(7, step); leaning.y += (lean.y - leaning.y) * near(7, step);
    if (fling) { held += fling * step; fling *= .94 ** (step * 60); if (Math.abs(fling) < 1.2) { fling = 0; } }
    else if (!dragging) { const rest = Math.round(held / 6.283) * 6.283; held += (rest - held) * near(4, step); }
    tint.lerp(tintGoal, near(3.5, step)); beam += (beamGoal - beam) * near(5, step);
    const { set } = hole;
    set.time.value = time; set.turn.value = turning; set.power.value = power; set.aspect.value = view.w / view.h; set.core.value.set(0, coreY() / view.h * 2); set.a.value.copy(tint); set.dim.value += ((beamGoal ? .45 : 0) - set.dim.value) * near(3, step);
    beams.set.time.value = time; beams.set.power.value = beam; beams.mesh.position.y = center.y; beams.mesh.scale.setScalar(Math.max(view.w, view.h) * 1.7); beams.mesh.visible = beam > .01;
    const rate = lite ? 14 : 42;
    if (Math.random() < step * rate * (.25 + power * 2.5) && !beamGoal) dust.suck(0, coreY(), Math.max(view.w, view.h) * .5, power, Math.random() < .5 ? tint : WHITE);
    if (falling && Math.random() < step * (lite ? 5 : 15)) dust.drift(view.w, view.h, [gem.main, gem.pair, '#ffffff', '#ffe08a']);
    dust.update(step, canvas.height * .95);
    camera.position.x = leaning.x * .35 + Math.sin(time * 53) * power ** 3 * .05; camera.position.y = leaning.y * .25 + Math.cos(time * 47) * power ** 3 * .05; camera.lookAt(0, 0, 0);
    for (const card of cards) {
      card.lift += ((card.mode === 'fan' && hover === card.index ? 1 : 0) - card.lift) * near(12, step);
      const size = pose(card, time), quick = near(card.mode === 'cyclone' ? 9 : card.mode === 'show' ? 14 : 7 * hurry, step);
      card.group.position.lerp(place, quick);
      card.group.quaternion.slerp(turn, card === chosen && card.spin % 6.283 ? 1 : quick);
      card.group.scale.setScalar(lerp(card.group.scale.x, size, quick)); card.group.visible = card.group.scale.x > .02;
      const glow = card.mode === 'focus' ? .5 + shake * .8 : card.mode === 'show' ? .12 : card.lift * .5 + power * .25;
      card.front.glow.value += (glow - card.front.glow.value) * near(8, step); card.back.glow.value = card.front.glow.value;
      card.front.foil.value = card.mode === 'show' ? .85 : .35; card.back.foil.value = .5;
    }
  });

  const ray = new Raycaster(), spot = new Vector2();
  const at = (x: number, y: number) => { const box = canvas.getBoundingClientRect(); ray.setFromCamera(spot.set((x - box.left) / box.width * 2 - 1, 1 - (y - box.top) / box.height * 2), camera); const hit = ray.intersectObjects(cards.filter(({ mode }) => mode === 'fan').map(({ group }) => group))[0]; return hit ? cards.findIndex(({ group }) => group === hit.object.parent) : -1; };
  let deal = 0;

  world.start();
  return {
    /** 畫面排好後告訴舞台：卡片放在哪裡（0 上緣到 1 下緣）、占多高。 */
    arrange(middle: number, tall: number) { center.y = (.5 - middle) * view.h * FRONT; center.size = Math.min(tall * view.h / CARD_H, view.w * .72) * FRONT; },
    onFit: world.onFit,
    /** 詢問時，文字上方留給牌的地方（0 上緣到 1 下緣）。 */
    askRoom(top: number, bottom: number) { Object.assign(room, { top, bottom }); },
    /** 等待召喚：整副牌繞著蟲洞。 */
    idle(ask = false) { hurry = 1; asking = ask; charge = 0; chosen = null; beamGoal = 0; shake = 0; falling = false; hover = -1; held = 0; fling = 0; tintGoal.copy(brand); cards.forEach(card => { card.spin = 0; card.mode = 'orbit'; card.dress(card.dressed ? card.front.map.value : backMap, card.front.mask.value, base); }); },
    charge(level: number) { charge = clamp(level); },
    /** 旋風裡閃過的講師。下載好一張換一張，不等。 */
    async faces(tracks: Track[]) { for (const [i, track] of tracks.slice(0, 8).entries()) { const [map, mask] = await paintFront(track, false); if (!cards[i * 2 % DECK]) return; const card = cards[i * 2 % DECK]; card.dressed = true; card.dress(toTexture(map, 1), toTexture(mask, 1), gemOf(track.speakerRank)); } },
    cyclone() { cards.forEach(card => { card.mode = 'cyclone'; }); dust.burst(0, coreY(), 0, lite ? 40 : 130, ['#ffffff', brandCss, '#ffe08a'], 5.5); },
    wait: (seconds: number) => over(seconds),
    /** 發五張牌面朝下的牌。 */
    async deal() {
      charge = 0;
      const mine = ++deal;
      cards.forEach(card => { if (card.index >= FAN) card.mode = 'gone'; });
      for (const card of cards.slice(0, FAN)) { if (mine !== deal) return; card.mode = 'fan'; summonSounds.deal(card.index); await over(.16); }
      await over(.35);
    },
    hover(x: number, y: number) { hover = at(x, y); return hover; },
    pick: at,
    /** 選到的牌換上結果，飛到中間，震動、發光、翻面。 */
    async reveal(index: number, track: Track, art: [HTMLCanvasElement, HTMLCanvasElement]) {
      hurry = 1; gem = gemOf(track.speakerRank); hover = -1;
      chosen = cards[index];
      chosen.dress(toTexture(art[0]), toTexture(art[1]), gem);
      cards.forEach(card => { if (card !== chosen) card.mode = 'gone'; });
      chosen.mode = 'focus'; summonSounds.pick();
      await over(.55);
      tintGoal.setStyle(gem.aura, ''); beams.set.tint.value.setStyle(gem.aura, ''); beamGoal = .5;
      hush = summonSounds.suspense(gem.glow);
      const seconds = .75 + gem.glow * .2;
      await over(seconds, t => { shake = t * t; beamGoal = .35 + t * .5; });
      const card = chosen, turns = Math.PI * (gem.glow > 2 ? 5 : 3);
      summonSounds.reveal(gem.glow); shake = 0; beamGoal = 1.5;
      dust.burst(0, center.y, 1.4, (lite ? 60 : 150) + gem.glow * (lite ? 12 : 45), [gem.main, gem.pair, '#ffffff', '#ffe08a'], 6 + gem.glow);
      const size = center.size;
      await over(.95, t => { card.spin = turns * easeOut(t); center.size = size * (.72 + .28 * overshoot(t)); });
      center.size = size;
      card.spin = Math.PI; card.group.quaternion.setFromEuler(euler.set(0, 0, 0)); card.mode = 'show'; beamGoal = .55; falling = true;
    },
    lean(x: number, y: number) { lean = { x, y }; },
    /** 展示時用手指轉卡片。 */
    grab() { dragging = true; fling = 0; }, drag(by: number) { held += by; }, release(speed: number) { dragging = false; fling = clamp(speed, -22, 22); },
    /** 點一下就加快。 */
    hurry() { hurry = 5; },
    destroy() { deal += 1; tweens = []; hush(); world.destroy(); }
  };
}
export type SummonScene = ReturnType<typeof createSummonScene>;

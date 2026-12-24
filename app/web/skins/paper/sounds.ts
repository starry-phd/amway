import { applause, effect, pluck, reactor, sample, tone, wind } from '../kit/sound';

/** 五聲音階，怎麼按都不會不和諧。 */
const SCALE = [0, 2, 4, 7, 9];
const note = (step: number, base = 261.63) => base * 2 ** ((SCALE[(step % 5 + 5) % 5] + Math.floor(step / 5) * 12) / 12);
/** 拇指琴：木頭的「咚」加上短短的金屬尾音。 */
const thumb = (step: number, at = 0, gain = .16, decay = .7) => { tone({ hz: note(step, 392), at, decay, gain, bell: [5.4, .22], space: .5 }); tone({ hz: note(step, 392) * 2, at, decay: decay * .25, gain: gain * .25, space: .4 }); tone({ hz: 210, to: 130, at, decay: .035, gain: gain * .5, space: .1 }); };
/** 風鈴：天燈在高處的聲音。 */
const chime = (step: number, at = 0, gain = .06, decay = 1.6, pan = 0) => tone({ hz: note(step, 1046.5), at, decay, gain, pan, bell: [2.76, .35], space: .85 });
/** 紙張摩擦：一次算好一小段沙沙聲，放快就是翻頁，放慢就是攤開一大張。 */
const rustle = (at = 0, gain = .3, rate = 1, long = .22) => sample({ name: 'paper-rustle', seconds: 1.2, at, attack: .02, decay: long, gain, rate, space: .18, make(data, hz) {
  let low = 0, last = 0;
  for (let i = 0; i < data.length; i += 1) { const t = i / hz, raw = Math.random() * 2 - 1; low += (raw - low) * .55; const high = low - last; last = low; data[i] = high * (.35 + .65 * Math.max(0, Math.sin(t * 61) * Math.sin(t * 23 + 1))); }
  for (let n = 0; n < 90; n += 1) { const from = Math.floor(Math.random() * (data.length - 200)), loud = .2 + Math.random() ** 3 * .8; for (let i = 0; i < 120; i += 1) data[from + i] += loud * (Math.random() * 2 - 1) * Math.exp(-i / 18); }
} });
/** 剪刀剪一下、紙卡放下。 */
const snip = (at = 0, gain = .12) => { wind({ from: 5200, to: 2600, attack: .008, decay: .035, gain, sharp: 2, at, space: .1 }); tone({ hz: 1900, to: 1200, at: at + .02, decay: .02, gain: gain * .4, space: .1 }); };
const flap = (at = 0, gain = .22) => { tone({ hz: 170, to: 92, at, decay: .07, gain, space: .25 }); rustle(at, gain, 1.5, .07); };
const whoosh = (up: boolean, gain = .15, long = .7) => wind({ from: up ? 320 : 1300, to: up ? 1500 : 260, attack: long * .45, decay: long, gain, sharp: .6, space: .6 });

export const react = reactor({
  tap: () => { rustle(0, .1, 1.7, .05); thumb(5 + Math.floor(Math.random() * 3), 0, .04, .14); },
  select: () => { snip(0, .08); thumb(5, .02, .1, .45); },
  tick: ({ level = 0 }) => thumb(Math.round(level * 7), 0, .07, .2),
  'toggle-on': () => { thumb(2, 0, .11, .3); thumb(5, .08, .13, .6); },
  'toggle-off': () => { thumb(5, 0, .1, .25); thumb(2, .08, .09, .4); },
  open: () => { rustle(0, .3, .8, .32); thumb(4, .1, .08, .7); },
  close: () => { rustle(0, .22, 1.1, .2); flap(.12, .14); },
  travel: () => { rustle(0, .3, .7, .36); whoosh(true, .1, .4); [0, 2, 4].forEach((step, i) => thumb(step, .3 + i * .07, .08, .7)); },
  like: () => { flap(0, .16); [3, 5, 7].forEach((step, i) => thumb(step, .04 + i * .08, .13, .7)); chime(4, .26, .04); },
  unlike: () => { thumb(5, 0, .09, .2); thumb(1, .1, .08, .35); },
  favorite: () => { rustle(0, .16, 1.3, .12); [2, 4, 5, 7].forEach((step, i) => thumb(step, i * .08, .12, .9)); },
  rate: ({ level = 3 }) => { for (let i = 0; i < level; i += 1) thumb(i + 2, i * .1, .13, .7); if (level === 5) { [5, 7, 9].forEach((step, i) => chime(step, .55 + i * .09)); } },
  reward: () => { [0, 2, 4, 5, 7].forEach((step, i) => thumb(step, i * .09, .15, 1)); [5, 7, 9, 10].forEach((step, i) => chime(step, .5 + i * .1, .05, 2, i % 2 ? .5 : -.5)); applause(1.2, .12, .5); },
  ok: () => { thumb(4, 0, .13, .3); thumb(7, .11, .15, .8); },
  error: () => { rustle(0, .25, .8, .14); thumb(-3, .02, .16, .3); thumb(-4, .16, .16, .5); },
  play: () => { wind({ from: 300, to: 900, attack: .05, decay: .3, gain: .12, kind: 'lowpass', space: .3 }); [0, 4, 7].forEach((step, i) => thumb(step, .04 + i * .05, .13, .8)); chime(5, .2, .04); },
  pause: () => { wind({ from: 900, to: 300, attack: .01, decay: .16, gain: .1, space: .2 }); thumb(0, .03, .12, .4); }
}, { tap: 6, select: 10, tick: 5, 'toggle-on': [8, 40, 12], 'toggle-off': 10, open: 8, travel: [8, 50, 14], like: [18, 50, 14], favorite: [12, 40, 14], rate: [9, 40, 9, 40, 14], reward: [24, 60, 24, 60, 60], ok: [16, 50, 22], error: [40, 60, 40], play: 16, pause: 10 });

export const showSounds = {
  enter: () => effect(10, () => { whoosh(false, .08, 1); [7, 5, 9].forEach((step, i) => chime(step, .2 + i * .3, .04, 2.2, i - 1)); }),
  /** 毛筆寫字，紙輕輕響。 */
  write: () => effect([8, 40, 8], () => { rustle(0, .2, 1.4, .14); rustle(.18, .16, 1.7, .1); thumb(4, .1, .12, .6); }),
  /** 火愈來愈旺，一格一格往上。 */
  warm: (step: number) => effect(5 + step * 2, () => { thumb(step, 0, .07 + step * .008, .3); wind({ from: 260 + step * 40, to: 420 + step * 60, attack: .04, decay: .16, gain: .06 + step * .008, kind: 'lowpass', space: .3 }); }),
  hot: () => effect([20, 40, 20], () => { [5, 7, 9].forEach((step, i) => thumb(step, i * .06, .13, .8)); chime(5, .16, .05); }),
  fly: () => effect([14, 60, 20, 120, 10, 160, 8], () => { flap(0, .3); whoosh(true, .22, 2.2); [0, 2, 4, 5, 7, 9, 10, 12].forEach((step, i) => pluck({ hz: note(step, 196), at: .1 + i * .19, gain: .16, space: .5, pan: i % 2 ? .3 : -.3 })); [1.1, 1.8, 2.4].forEach((at, i) => rustle(at, .16 - i * .03, .7, .2)); }),
  near: (glow: number) => effect([10, 90, 14], () => { whoosh(false, .13, 1.1); for (let i = 0; i < 4 + glow; i += 1) chime(9 - i, .15 + i * .13, .045, 1.8, i % 2 ? .6 : -.6); }),
  unfold: () => effect([16, 60, 12, 60, 12, 60, 20], () => { rustle(0, .4, .7, .4); [.3, .48, .66, .82].forEach((at, i) => { flap(at, .24); thumb(i * 2, at, .1, .4); }); }),
  reveal: (glow: number) => effect(glow > 3 ? [40, 40, 40, 40, 120] : [30, 50, 80], () => { [0, 2, 4, 5, 7].forEach((step, i) => { thumb(step, i * .08, .17, 1.2); pluck({ hz: note(step, 196), at: i * .08, gain: .16, space: .5 }); }); for (let i = 0; i < 6 + glow; i += 1) chime(5 + i, .4 + i * .07, .05, 2, i % 2 ? .5 : -.5); applause(1.8 + glow * .15, .12 + glow * .035, .4); })
};
export const hallSounds = {
  open: () => effect(12, () => { rustle(0, .34, .7, .4); [.12, .24, .36].forEach((at, i) => flap(at, .14 + i * .03)); chime(5, .4, .05); }),
  turn: () => effect(8, () => rustle(0, .26, 1.2, .16)),
  land: (glow: number) => effect(12, () => { flap(0, .2); thumb(glow + 2, .02, .13, 1); chime(glow + 4, .1, .05); })
};

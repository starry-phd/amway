import { applause, effect, reactor, sample, tone, wind } from '../kit/sound';

/** C 大調，開場、頒獎、按鈕都在同一個和弦裡。 */
const SCALE = [0, 2, 4, 5, 7, 9, 11];
const note = (step: number, base = 261.63) => base * 2 ** ((SCALE[(step % 7 + 7) % 7] + Math.floor(step / 7) * 12) / 12);
/** 三角鐵、鐘琴。 */
const ding = (step: number, at = 0, gain = .1, decay = .9) => { tone({ hz: note(step, 1046.5), at, decay, gain, bell: [3.52, .5], space: .7 }); tone({ hz: note(step, 2093), at, decay: decay * .4, gain: gain * .3, space: .6 }); };
/** 銅管：兩把稍微不準的喇叭疊在一起，用鐘聲調變做出「叭」的開頭。 */
const brass = (step: number, at = 0, long = .3, gain = .07) => { for (const off of [.997, 1.003]) tone({ hz: note(step) * off, type: 'sawtooth', at, attack: .035, decay: long, gain, space: .5, pan: off < 1 ? -.3 : .3 }); tone({ hz: note(step), at, attack: .02, decay: long, gain: gain * 1.5, bell: [1, 1.4], space: .5 }); };
const timpani = (at = 0, gain = .5, hz = 82) => { tone({ hz: hz * 1.12, to: hz, decay: .9, gain, at, space: .6 }); wind({ from: 420, to: 110, decay: .1, gain: gain * .5, kind: 'lowpass', at, space: .4 }); };
const knock = (hz = 300, at = 0, gain = .2) => { tone({ hz, to: hz * .7, decay: .06, gain, at, space: .3 }); wind({ from: 1800, to: 500, decay: .03, gain: gain * .5, at, space: .2 }); };
/** 絨布滑過軌道。 */
const drape = (open: boolean, gain = .2, long = .55) => { wind({ from: open ? 500 : 1500, to: open ? 1900 : 420, attack: long * .4, decay: long, gain, sharp: .5, space: .5 }); for (let i = 0; i < 5; i += 1) tone({ hz: 2600 + Math.random() * 900, at: i * long / 6, decay: .025, gain: .018, space: .4, pan: open ? (i % 2 ? .6 : -.6) : 0 }); };
const paper = (at = 0, gain = .16) => { wind({ from: 2200, to: 6200, attack: .03, decay: .16, gain, sharp: .8, at, space: .2 }); };
/** 小鼓滾奏：一次算好兩秒半，愈來愈密、愈來愈大聲。 */
const roll = (seconds: number, gain = .34) => sample({ name: 'snare-roll', seconds: 2.6, attack: .02, decay: seconds, gain, space: .45, make(data, rate) {
  for (let t = 0; t < 2.55; t += .052 - t * .009) { const start = Math.floor((t + Math.random() * .006) * rate), loud = .22 + .7 * (t / 2.6) ** 1.6; for (let i = 0; i < rate * .06 && start + i < data.length; i += 1) data[start + i] += loud * ((Math.random() * 2 - 1) * Math.exp(-i / rate / .016) * .8 + Math.sin(i / rate * 2 * Math.PI * 190) * Math.exp(-i / rate / .02) * .5); }
} });

export const react = reactor({
  tap: () => ding(4 + Math.floor(Math.random() * 3), 0, .035, .16),
  select: () => { knock(420); ding(4, .02, .06, .4); },
  tick: ({ level = 0 }) => ding(Math.round(level * 7), 0, .045, .2),
  'toggle-on': () => { ding(2, 0, .07, .3); ding(4, .08, .08, .6); },
  'toggle-off': () => { ding(4, 0, .06, .25); ding(2, .08, .06, .4); },
  open: () => { drape(true, .13, .35); ding(4, .12, .05, .7); },
  close: () => drape(false, .11, .3),
  travel: () => { drape(false, .22, .36); timpani(.3, .2); [0, 2, 4].forEach((step, i) => brass(step, .42 + i * .05, .35, .028)); },
  like: () => { knock(520); [4, 6, 7].forEach((step, i) => ding(step, .05 + i * .07, .08, .7)); },
  unlike: () => { ding(4, 0, .06, .2); ding(1, .09, .05, .3); },
  favorite: () => [0, 2, 4, 7].forEach((step, i) => ding(step, i * .07, .08, 1)),
  rate: ({ level = 3 }) => { for (let i = 0; i < level; i += 1) ding(i, i * .1, .09, .7); if (level === 5) { brass(7, .55, .5); applause(1.2, .22, .55); } },
  reward: () => { [0, 0, 0, 4].forEach((step, i) => brass(step, [0, .13, .26, .4][i], i === 3 ? .8 : .12)); ding(7, .42, .1, 1.6); applause(1.6, .2, .4); },
  ok: () => { brass(2, 0, .12); brass(4, .13, .4); ding(7, .14, .07, 1); },
  error: () => { tone({ hz: 139, to: 131, type: 'sawtooth', decay: .32, gain: .08 }); tone({ hz: 98, type: 'sawtooth', at: .2, decay: .42, gain: .08 }); },
  play: () => { knock(260, 0, .24); [0, 2, 4].forEach((step, i) => brass(step, .05 + i * .02, .45, .034)); ding(7, .12, .06, 1); },
  pause: () => { knock(220, 0, .2); ding(2, .02, .05, .3); }
}, { tap: 7, select: 10, tick: 5, 'toggle-on': [8, 40, 12], 'toggle-off': 10, open: 8, travel: [10, 40, 18], like: [20, 50, 14], favorite: [14, 40, 14], rate: [9, 40, 9, 40, 14], reward: [30, 60, 30, 60, 80], ok: [18, 50, 24], error: [45, 60, 45], play: 18, pause: 10 });

export const showSounds = {
  enter: () => effect(12, () => { drape(false, .24, .8); timpani(.3, .3, 65); }),
  /** 拉繩子，一格一格喀喀響。 */
  rope: (step: number) => effect(6 + step, () => { knock(180 + step * 26, 0, .13); wind({ from: 900, to: 1500, decay: .05, gain: .05 }); }),
  roll: () => effect([10, 60, 10, 60, 14, 60, 18, 50, 24, 40, 30], () => roll(2.5)),
  count: (n: number) => effect(16, () => { timpani(0, .4, 74 + (3 - n) * 8); ding(3 - n, 0, .06, .4); }),
  open: () => effect([30, 40, 60], () => { drape(true, .36, 1); timpani(0, .7); [0, 4, 7].forEach((step, i) => brass(step, .08 + i * .09, .9, .05)); applause(1.4, .2, .3); }),
  crack: () => effect([24, 30, 40], () => { knock(700, 0, .4); knock(520, .05, .3); paper(.12, .2); }),
  card: () => effect(12, () => { paper(0, .2); wind({ from: 500, to: 2600, attack: .3, decay: .3, gain: .14, space: .6 }); }),
  reveal: (glow: number) => effect(glow > 3 ? [50, 40, 50, 40, 140] : [40, 50, 90], () => { timpani(0, .8); [[0, 0, .14], [0, .16, .14], [0, .32, .14], [4, .48, 1.2]].forEach(([step, at, long]) => { brass(step, at, long, .07); brass(step + 2, at, long, .05); brass(step + 4, at, long, .045); }); if (glow > 2) brass(7, .48, 1.4, .06); for (let i = 0; i < 5 + glow; i += 1) ding(i, .5 + i * .06, .06, 1.2); applause(2.4 + glow * .1, .3 + glow * .03, .35); })
};
export const hallSounds = {
  open: () => effect(12, () => { drape(true, .16, .5); ding(4, .2, .07, 1.4); }),
  turn: () => effect(9, () => drape(true, .09, .24)),
  land: (glow: number) => effect(14, () => { knock(240, 0, .2); ding(glow, .02, .08, 1.2); ding(glow + 2, .1, .05, 1.2); })
};

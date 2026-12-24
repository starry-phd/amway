import { effect, reactor, tone, wind } from '../kit/sound';

/** 五聲音階，怎麼按都不會不和諧。都落在 260 到 1100 Hz：年紀大的人聽不清楚很高的聲音。 */
const SCALE = [0, 2, 4, 7, 9];
const note = (step: number) => 261.63 * 2 ** ((SCALE[(step % 5 + 5) % 5] + Math.floor(step / 5) * 12) / 12);
/** 一台琴，一次一個音：琴槌輕輕一碰，加上柔和的尾音。 */
const key = (step: number, at = 0, gain = .16, decay = .7) => {
  tone({ hz: note(step), at, decay, gain, bell: [2, .16], space: .3 });
  tone({ hz: note(step) * 2, at, decay: decay * .45, gain: gain * .22, space: .3 });
  wind({ from: 1500, to: 500, at, attack: .002, decay: .018, gain: gain * .5, kind: 'lowpass', space: .1 });
};
const keys = (steps: number[], gap: number, gain = .15, decay = .8, at = 0) => steps.forEach((step, i) => key(step, at + i * gap, gain, decay));

export const react = reactor({
  tap: () => key(5, 0, .07, .16),
  select: () => key(5, 0, .13, .4),
  tick: ({ level = 0 }) => key(Math.round(level * 6), 0, .09, .2),
  'toggle-on': () => keys([2, 5], .09, .13, .4),
  'toggle-off': () => keys([5, 2], .09, .11, .35),
  open: () => keys([2, 4], .06, .11, .5),
  close: () => keys([4, 2], .06, .1, .35),
  travel: () => keys([0, 4], .12, .12, .6),
  like: () => keys([4, 6], .1, .15, .6),
  unlike: () => key(2, 0, .1, .3),
  favorite: () => keys([2, 4, 5], .1, .14, .7),
  rate: ({ level = 3 }) => keys(Array.from({ length: level }, (_, i) => i + 1), .11, .14, .6),
  reward: () => { keys([0, 2, 4, 5], .11, .16, 1); keys([5, 7], 0, .1, 1.4, .5); },
  ok: () => keys([3, 5], .12, .15, .7),
  error: () => keys([-2, -3], .18, .18, .45),
  play: () => keys([0, 2, 4], .06, .14, .8),
  pause: () => keys([4, 0], .1, .12, .45)
}, { tap: 7, select: 10, tick: 5, 'toggle-on': [8, 40, 12], 'toggle-off': 10, open: 8, travel: 10, like: [18, 50, 12], favorite: [12, 40, 12], rate: [9, 40, 9, 40, 14], reward: [24, 60, 24, 60, 50], ok: [16, 50, 20], error: [40, 60, 40], play: 16, pause: 10 });

export const showSounds = {
  enter: () => effect(10, () => keys([0, 2], .14, .13, .9)),
  /** 線每走過一段，換一張臉，音往上一格。 */
  step: (step: number) => effect(5, () => key(step, 0, .09, .45)),
  close: () => effect([12, 40, 18], () => keys([5, 7], .1, .16, 1)),
  reveal: (glow: number) => effect([24, 50, 60], () => { keys([0, 2, 4, 5], .08, .17, 1.4); keys([4, 5, 7].slice(0, 1 + Math.min(2, glow)), .1, .09, 1.6, .45); })
};
export const hallSounds = {
  open: () => effect(10, () => keys([0, 4], .1, .13, .9)),
  turn: () => effect(8, () => key(4, 0, .1, .3)),
  land: (glow: number) => effect(12, () => key(glow + 2, 0, .13, .9))
};

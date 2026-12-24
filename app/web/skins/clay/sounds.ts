import { effect, pluck, reactor, tone, wind } from '../kit/sound';

/** C 大調五聲，怎麼湊都好聽。 */
const SCALE = [0, 2, 4, 7, 9];
const note = (step: number, base = 523.25) => base * 2 ** ((SCALE[(step % 5 + 5) % 5] + Math.floor(step / 5) * 12) / 12);
/** 木琴。 */
const wood = (step: number, at = 0, gain = .16, decay = .22) => { tone({ hz: note(step), at, decay, gain, bell: [3.93, .55], space: .3 }); tone({ hz: note(step) * 2, at, decay: decay * .3, gain: gain * .3, space: .2 }); };
/** 「啵」：捏起來又放開的一小聲。 */
const pop = (hz = 420, at = 0, gain = .18) => { tone({ hz: hz * .62, to: hz * 1.5, at, attack: .003, decay: .065, gain, space: .18 }); };
/** 軟軟地壓下去。 */
const squish = (at = 0, gain = .16, down = true) => { wind({ from: down ? 900 : 260, to: down ? 220 : 1100, attack: .02, decay: .11, gain, sharp: 1.6, at, space: .1 }); tone({ hz: down ? 210 : 130, to: down ? 105 : 230, at, attack: .01, decay: .12, gain: gain * .9, space: .1 }); };
const thud = (at = 0, gain = .3, hz = 120) => { tone({ hz, to: hz * .55, at, decay: .14, gain, space: .2 }); wind({ from: 600, to: 160, at, decay: .06, gain: gain * .5, kind: 'lowpass', space: .1 }); };
/** 烏克麗麗刷一下和弦。 */
const strum = (steps: number[], at = 0, gain = .16) => steps.forEach((step, i) => pluck({ hz: note(step, 261.63), at: at + i * .022, decay: 1.1, gain, space: .3, pan: (i - 1.5) * .15 }));

export const react = reactor({
  tap: () => { squish(0, .08); pop(420 + Math.random() * 160, .03, .09); },
  select: () => { pop(520); wood(4, .03, .08); },
  tick: ({ level = 0 }) => wood(Math.round(level * 6), 0, .1, .12),
  'toggle-on': () => { squish(0, .1); wood(2, .04, .12); wood(5, .12, .14); },
  'toggle-off': () => { squish(0, .1); wood(4, .03, .1); wood(1, .11, .1); },
  open: () => { squish(0, .12, false); wood(3, .08, .08); wood(5, .14, .08); },
  close: () => squish(0, .12),
  travel: () => { for (let i = 0; i < 5; i += 1) thud(i * .05, .1, 110 + i * 22); wind({ from: 300, to: 900, attack: .18, decay: .2, gain: .1, space: .2 }); [0, 2, 4].forEach((step, i) => wood(step, .36 + i * .06, .09)); },
  like: () => { squish(0, .1); [3, 5, 7].forEach((step, i) => { pop(500 + i * 160, .04 + i * .07, .12); wood(step, .05 + i * .07, .12); }); },
  unlike: () => { squish(0, .1); wood(1, .05, .09); },
  favorite: () => { squish(0, .08); strum([0, 2, 5, 7], .03, .13); },
  rate: ({ level = 3 }) => { for (let i = 0; i < level; i += 1) { pop(440 + i * 90, i * .1, .12); wood(i + 1, i * .1, .14); } if (level === 5) strum([0, 3, 5, 7], .55, .16); },
  reward: () => { strum([0, 2, 5, 7], 0, .17); [5, 7, 8, 10].forEach((step, i) => wood(step, .14 + i * .09, .15, .4)); for (let i = 0; i < 5; i += 1) pop(400 + Math.random() * 500, .2 + i * .08, .08); },
  ok: () => { wood(2, 0, .14); wood(5, .1, .16, .35); },
  error: () => { thud(0, .24, 150); thud(.14, .24, 108); },
  play: () => { pop(460); strum([0, 3, 5], .04, .1); },
  pause: () => { squish(0, .13); wood(0, .04, .09); }
}, { tap: 7, select: 10, tick: 5, 'toggle-on': [8, 40, 12], 'toggle-off': 10, open: 8, travel: [8, 30, 8, 30, 8, 30, 14], like: [18, 40, 12, 40, 12], favorite: [14, 40, 14], rate: [9, 40, 9, 40, 14], reward: [30, 60, 30, 60, 80], ok: [18, 50, 24], error: [45, 60, 45], play: 16, pause: 10 });

/** 球撞球：愈用力愈大聲，太輕就不出聲。 */
let last = 0;
export function knock(speed: number) {
  const now = performance.now();
  if (speed < 130 || now - last < 45) return;
  last = now;
  const loud = Math.min(1, speed / 900);
  effect(loud > .5 ? 6 : 0, () => { pop(300 + Math.random() * 380, 0, .05 + .1 * loud); wind({ from: 1300, to: 500, decay: .02, gain: .05 * loud, space: .1 }); });
}
export const showSounds = {
  enter: () => effect(12, () => { strum([0, 2, 5, 7], .05, .13); wood(7, .3, .1); }),
  /** 旋鈕轉過一格。 */
  crank: (step: number) => effect(12, () => { thud(0, .16, 190 + step * 12); wind({ from: 2600, to: 1200, decay: .022, gain: .16, space: .1 }); wood(step % 10, .01, .06, .1); }),
  rumble: () => effect([16, 50, 16, 50, 16, 50, 24], () => { for (let i = 0; i < 11; i += 1) thud(i * .1, .13 + Math.random() * .08, 90 + Math.random() * 70); }),
  drop: () => effect([20, 90, 14], () => { tone({ hz: 900, to: 260, decay: .34, gain: .14, space: .3 }); thud(.36, .34, 150); pop(520, .4, .14); thud(.58, .16, 170); }),
  roll: () => effect(10, () => { for (let i = 0; i < 7; i += 1) thud(i * .07 + i * i * .004, .12, 130 + i * 12); wood(4, .55, .1); wood(6, .66, .1); }),
  squeeze: () => effect(14, () => squish(0, .2)),
  open: () => effect([30, 40, 60], () => { pop(300, 0, .4); pop(620, .05, .3); wind({ from: 700, to: 4200, attack: .02, decay: .22, gain: .22, space: .5 }); for (let i = 0; i < 6; i += 1) wood(i + 2, .12 + i * .05, .1); }),
  reveal: (glow: number) => effect(glow > 3 ? [50, 40, 50, 40, 140] : [40, 50, 90], () => { thud(0, .3, 130); strum([0, 2, 5, 7], .05, .2); strum([3, 5, 7, 8], .42, .16); strum([0, 5, 7, 10], .78, .22); for (let i = 0; i < 6 + glow; i += 1) { wood(5 + i % 6, .1 + i * .09, .12, .4); pop(500 + Math.random() * 600, .14 + i * .09, .07); } })
};
export const hallSounds = {
  open: () => effect(12, () => { squish(0, .14, false); strum([0, 2, 5], .08, .11); }),
  turn: () => effect(9, () => { squish(0, .1); pop(480, .04, .1); }),
  land: (glow: number) => effect(14, () => { thud(0, .24, 150); wood(glow + 2, .04, .14, .4); wood(glow + 4, .12, .1, .4); })
};

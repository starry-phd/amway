import { effect, pluck, tone, wind } from '../../skins/kit/sound';

/** 龍的聲音。用網站共用的音效引擎，所以跟著「音效」「震動」開關走，正在聽錄音時會自動變小聲。 */
export const play = {
  pearl: () => effect([14, 30, 30], () => [1047, 1319, 1568, 2093].forEach((hz, i) => tone({ hz, at: i * .07, decay: 1.5, gain: .1, bell: [2.76, .6], space: .8 }))),
  tap: () => effect(8, () => tone({ hz: 880, decay: .4, gain: .07, space: .6 })),
  pluck: (hz = 196) => effect(12, () => pluck({ hz, decay: 2.2, gain: .26, space: .8 })),
  whoosh: () => effect([10, 40, 22], () => wind({ from: 260, to: 1500, attack: .4, decay: 1, gain: .3, sharp: .8, space: .8 })),
  dust: () => effect([6, 20, 6, 20, 6], () => [0, 2, 4, 7, 9, 12, 14, 16].forEach((n, i) => tone({ hz: 784 * 2 ** (n / 12), at: i * .055, decay: 1.2, gain: .05, space: .95 }))),
  squeak: (k = 1) => effect(12, () => { tone({ hz: 620 * k, to: 1150 * k, decay: .16, gain: .13 }); tone({ hz: 980 * k, to: 760 * k, at: .13, decay: .2, gain: .11 }); }),
  boing: () => effect(10, () => tone({ hz: 190, to: 420, type: 'triangle', decay: .32, gain: .2 })),
  fire: () => effect([20, 30, 40], () => wind({ from: 900, to: 240, attack: .12, decay: .8, gain: .42, sharp: .6, space: .5 })),
  roar: () => effect([40, 40, 110], () => { wind({ from: 180, to: 420, attack: .3, decay: 1.3, gain: .5, sharp: .7, space: .8 }); tone({ hz: 92, to: 48, type: 'sawtooth', attack: .05, decay: 1.5, gain: .24, space: .8 }); tone({ hz: 138, to: 66, type: 'sawtooth', decay: 1.2, gain: .13, space: .8 }); })
};

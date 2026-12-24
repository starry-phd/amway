import { applause, effect, pluck, reactor, sample, tone, wind } from '../kit/sound';

/** C 大七和弦的音階，全部的聲音都在同一首爵士裡。 */
const SCALE = [0, 2, 4, 7, 9, 11];
const note = (step: number, base = 261.63) => base * 2 ** ((SCALE[(step % 6 + 6) % 6] + Math.floor(step / 6) * 12) / 12);
/** 電鋼琴：鐘聲的開頭，圓圓的尾巴。 */
const keys = (step: number, at = 0, gain = .12, decay = .9) => { tone({ hz: note(step), at, decay, gain, bell: [1, 1.1], space: .4 }); tone({ hz: note(step), at, decay: decay * .28, gain: gain * .34, bell: [7, .5], space: .5 }); };
/** 低音大提琴撥一下。 */
const bass = (step: number, at = 0, gain = .42, from?: number) => pluck({ hz: note(step, 65.41), at, decay: 1, gain, space: .2, from: from === undefined ? undefined : note(from, 65.41) });
/** 刷子掃過小鼓、銅鈸。 */
const brush = (at = 0, gain = .09, long = .12) => wind({ from: 5200, to: 7600, attack: .02, decay: long, gain, sharp: .6, at, space: .25 });
const cymbal = (at = 0, gain = .1, long = 1.2) => wind({ from: 8200, to: 6200, attack: .004, decay: long, gain, sharp: .4, kind: 'highpass', at, space: .5 });
const brass = (step: number, at = 0, long = .3, gain = .05) => { for (const off of [.997, 1.004]) tone({ hz: note(step) * off, type: 'sawtooth', at, attack: .025, decay: long, gain, space: .45, pan: off < 1 ? -.35 : .35 }); };
const clunk = (hz = 190, at = 0, gain = .3) => { tone({ hz, to: hz * .55, decay: .09, gain, at, space: .2 }); wind({ from: 1600, to: 300, decay: .05, gain: gain * .55, at, space: .15 }); };
const click = (at = 0, gain = .12) => wind({ from: 3400, to: 1500, attack: .001, decay: .025, gain, sharp: 2, at, space: .15 });
/** 黑膠的炒豆聲：沙沙的底，加上大大小小的「啵」。 */
const crackle = (seconds: number, gain = .3, at = 0) => sample({ name: 'crackle', seconds: 3.4, at, attack: .03, decay: seconds, gain, space: .12, make(data, rate) {
  let low = 0;
  for (let i = 0; i < data.length; i += 1) { low += (Math.random() * 2 - 1 - low) * .5; data[i] = low * .045; }
  for (let n = 0; n < 150; n += 1) { const start = Math.floor(Math.random() * (data.length - 800)), loud = .08 + Math.random() ** 5 * .9, long = rate * (.0004 + Math.random() * .0016), way = Math.random() < .5 ? -1 : 1; for (let i = 0; i < long * 5; i += 1) data[start + i] += way * loud * Math.exp(-i / long) * Math.cos(i / long * 1.8); }
} });
/** 唱針落下：悶悶的一聲，接著沙沙響。 */
const needle = (at = 0, gain = .3) => { tone({ hz: 92, to: 58, decay: .13, gain: gain * 1.2, at, space: .1 }); wind({ from: 900, to: 220, decay: .07, gain, at, space: .1 }); crackle(1.5, gain, at + .05); };
const coin = (at = 0, gain = .1) => { tone({ hz: 2637, at, decay: .5, gain, bell: [1.41, .7], space: .5 }); tone({ hz: 3951, at: at + .045, decay: .7, gain: gain * .8, bell: [1.41, .5], space: .5 }); };

export const react = reactor({
  tap: () => { click(); keys(3 + Math.floor(Math.random() * 3), 0, .035, .16); },
  select: () => { clunk(330, 0, .14); keys(4, .015, .07, .4); },
  tick: ({ level = 0 }) => { click(0, .06); keys(Math.round(level * 8), 0, .045, .2); },
  'toggle-on': () => { clunk(420, 0, .16); keys(3, .03, .07, .5); },
  'toggle-off': () => { clunk(300, 0, .16); keys(0, .03, .06, .35); },
  open: () => { wind({ from: 500, to: 1500, attack: .08, decay: .2, gain: .09, space: .3 }); [0, 2, 5].forEach((step, i) => keys(step, .03 + i * .03, .045, .8)); },
  close: () => { wind({ from: 1400, to: 420, attack: .05, decay: .18, gain: .08, space: .3 }); clunk(210, .1, .1); },
  travel: () => { bass(4, 0, .36, 1); brush(.04, .1, .3); [2, 4, 5].forEach((step, i) => keys(step, .3 + i * .04, .035, .8)); },
  like: () => { [2, 4, 7].forEach((step, i) => keys(step, i * .07, .09, .8)); brush(.05, .07); },
  unlike: () => { keys(4, 0, .06, .25); keys(1, .1, .05, .4); },
  favorite: () => { bass(0, 0, .3); [0, 2, 4, 5, 8].forEach((step, i) => keys(step, .02 + i * .06, .075, 1)); },
  rate: ({ level = 3 }) => { for (let i = 0; i < level; i += 1) { keys(i, i * .1, .09, .7); brush(i * .1, .04, .05); } if (level === 5) { bass(0, .5, .4); cymbal(.5, .1); [2, 4, 5, 8].forEach(step => brass(step, .5, .5, .03)); } },
  reward: () => { [0, 2, 4].forEach((step, i) => bass(step, i * .15, .36)); [2, 4, 5, 8].forEach(step => brass(step, .45, .6, .035)); cymbal(.45, .12); keys(9, .47, .08, 1.4); for (let i = 0; i < 4; i += 1) coin(.5 + i * .09, .05); },
  ok: () => { keys(2, 0, .09, .3); keys(5, .1, .1, .9); bass(0, .1, .24); },
  error: () => { tone({ hz: 196, to: 92, type: 'sawtooth', decay: .5, gain: .06 }); wind({ from: 1800, to: 300, decay: .4, gain: .1, sharp: 3 }); },
  // 唱臂擺過去要一下子，針才落下
  play: () => { clunk(240, 0, .22); needle(.62, .26); bass(0, .72, .3); [2, 4, 5].forEach((step, i) => keys(step, .74 + i * .03, .05, 1)); },
  pause: () => { wind({ from: 1300, to: 260, decay: .24, gain: .12, sharp: 3 }); clunk(180, .16, .18); }
}, { tap: 7, select: [6, 24, 8], tick: 5, 'toggle-on': [8, 30, 14], 'toggle-off': 12, open: 8, travel: [8, 30, 16], like: [18, 50, 14], favorite: [12, 40, 14], rate: [9, 40, 9, 40, 14], reward: [30, 60, 30, 60, 80], ok: [18, 50, 24], error: [45, 60, 45], play: [12, 560, 22], pause: 14 });

let last = 0;
/** 手指搓唱片：轉多快、哪個方向，聲音就怎麼走。 */
export function scratch(speed: number) {
  const now = performance.now(), power = Math.min(1, Math.abs(speed) / 9);
  if (now - last < 55 || power < .06) return;
  last = now;
  effect(4 + Math.round(power * 8), () => { const from = 320 + power * 900, to = speed > 0 ? from * 2.4 : from * .42; wind({ from, to, attack: .012, decay: .06 + power * .05, gain: .1 + power * .2, sharp: 5, space: .1 }); tone({ hz: from * .5, to: to * .5, type: 'sawtooth', attack: .01, decay: .07, gain: .02 + power * .04, space: .08 }); });
}

export const showSounds = {
  enter: () => effect(12, () => { [0, 2, 4].forEach((step, i) => bass(step, .1 + i * .28, .34)); [0, .28, .56].forEach(at => brush(at + .1, .06, .1)); [2, 4, 5].forEach(step => keys(step, .7, .03, 1.4)); }),
  lift: () => effect(8, () => coin(0, .07)),
  /** 錢幣滾進去，喀啦喀啦掉到底。 */
  coin: () => effect([14, 60, 10, 50, 10, 60, 34], () => { coin(0, .13); [.16, .27, .35, .41].forEach((at, i) => { click(at, .16); tone({ hz: 1900 - i * 260, at, decay: .08, gain: .06, bell: [1.7, .6], space: .3 }); }); clunk(130, .5, .5); }),
  /** 第幾條霓虹管亮起來。 */
  tube: (n: number) => effect(12, () => { tone({ hz: 120, type: 'sawtooth', decay: .28, gain: .03, space: .2 }); click(0, .1); keys([0, 2, 4, 5][n] ?? 6, 0, .1, 1); }),
  pick: () => effect([16, 40, 20], () => { clunk(280, 0, .3); tone({ hz: 74, to: 150, type: 'sawtooth', attack: .1, decay: .8, gain: .035, space: .15 }); wind({ from: 300, to: 900, attack: .2, decay: .6, gain: .07, sharp: 3, at: .06 }); clunk(150, 1, .4); }),
  needle: () => effect([10, 50, 26], () => { needle(0, .42); crackle(2, .3, .3); }),
  rise: () => effect([8, 60, 10, 60, 14], () => { for (let i = 0; i < 9; i += 1) keys(i, i * .08, .05, .4); wind({ from: 400, to: 5200, attack: .7, decay: .2, gain: .12, space: .5 }); }),
  reveal: (glow: number) => effect(glow > 3 ? [50, 40, 50, 40, 140] : [40, 50, 90], () => {
    bass(0, 0, .5); cymbal(0, .2, 1.8);
    ([[0, 0, .12], [0, .24, .12], [2, .4, .9]] as const).forEach(([up, at, long]) => [2, 4, 5, 8].forEach(step => brass(step + up, at, long, .042)));
    bass(3, .24, .42); bass(0, .4, .5); cymbal(.4, .16, 2);
    for (let i = 0; i < 5 + glow; i += 1) keys(4 + i, .5 + i * .07, .06, 1.1);
    applause(1.8 + glow * .15, .2 + glow * .03, .45);
  })
};
export const hallSounds = {
  open: () => effect(12, () => { needle(0, .16); [0, 2, 4, 5].forEach((step, i) => keys(step, .1 + i * .05, .05, 1.2)); }),
  turn: () => effect(9, () => { click(0, .1); wind({ from: 700, to: 1700, attack: .04, decay: .12, gain: .08 }); }),
  land: (glow: number) => effect(14, () => { clunk(200, 0, .2); bass(glow % 4, 0, .24); keys(glow, .02, .08, 1.1); keys(glow + 2, .08, .06, 1.1); })
};

import { applause, effect, hum, quiet, reactor, sample, tone, wind } from '../kit/sound';

/** 五聲音階：夜市的電子琴聲和台灣民謠都用這幾個音，怎麼湊都順。 */
const SCALE = [0, 2, 4, 7, 9];
const note = (step: number, base = 523.25) => base * 2 ** ((SCALE[(step % 5 + 5) % 5] + Math.floor(step / 5) * 12) / 12);
/** 遊戲機的電子音。 */
const blip = (step: number, at = 0, gain = .05, decay = .12) => { tone({ hz: note(step), type: 'square', at, decay, gain: gain * .55, space: .2 }); tone({ hz: note(step), type: 'triangle', at, decay: decay * 1.6, gain: gain * 1.5, space: .35 }); };
/** 玻璃管亮起來：嗞一下，叮。 */
const ignite = (at = 0, gain = .05, step = 7) => { for (let i = 0; i < 3; i += 1) tone({ hz: 118 + i * 4, type: 'sawtooth', at: at + i * .055, decay: .03, gain: gain * .8, space: .1 }); tone({ hz: note(step, 1046.5), at: at + .15, decay: .7, gain, bell: [2.76, .5], space: .6 }); };
const clack = (hz = 420, at = 0, gain = .16) => { tone({ hz, to: hz * .5, decay: .035, gain, at, space: .1 }); wind({ from: 3200, to: 1200, decay: .02, gain: gain * .7, at, space: .1 }); };
const coin = (at = 0, gain = .09) => { tone({ hz: 1480, type: 'triangle', at, decay: .07, gain, space: .3 }); tone({ hz: 1975, type: 'triangle', at: at + .07, decay: .5, gain, bell: [2, .3], space: .5 }); };
/** 鐵板滋一聲。 */
const sizzle = (at = 0, gain = .08, long = .35) => { wind({ from: 5200, to: 7600, attack: .02, decay: long, gain, sharp: .6, at, space: .2 }); };
/** 鐵捲門：一片一片的鐵片喀啦喀啦捲過去。算好一次，拉上拉下用不同速度播。 */
const shutter = (up: boolean, gain = .26) => sample({ name: 'ne-shutter', seconds: .7, rate: up ? 1.25 : 1, attack: .01, decay: .55, gain, space: .35, make(data, rate) {
  for (let n = 0; n < 22; n += 1) { const start = Math.floor((n * .029 + Math.random() * .006) * rate), loud = .5 + Math.random() * .4, hz = 900 + (n % 3) * 430; for (let i = 0; i < rate * .05 && start + i < data.length; i += 1) { const t = i / rate; data[start + i] += loud * Math.exp(-t / .011) * (Math.sin(t * 6.283 * hz) * .35 + Math.sin(t * 6.283 * hz * 2.7) * .2 + (Math.random() * 2 - 1) * .5); } }
  for (let i = 0; i < data.length; i += 1) data[i] += Math.sin(i / rate * 6.283 * 62) * .1 * Math.min(1, i / rate * 8);
} });
/** 娃娃被捏到的啾一聲。 */
const squeak = (at = 0, gain = .13, hz = 760) => { tone({ hz, to: hz * 1.7, type: 'triangle', at, decay: .07, gain, space: .2 }); tone({ hz: hz * 1.5, to: hz * .95, type: 'triangle', at: at + .08, decay: .1, gain: gain * .8, space: .2 }); };
const jingle = (steps: number[], every: number, at = 0, gain = .055) => steps.forEach((step, i) => blip(step, at + i * every, gain, i === steps.length - 1 ? .5 : .1));

export const react = reactor({
  tap: () => clack(520 + Math.random() * 120, 0, .06),
  select: () => { clack(380, 0, .12); ignite(.02, .035, 5); },
  tick: ({ level = 0 }) => blip(Math.round(level * 9), 0, .025, .05),
  'toggle-on': () => { clack(300, 0, .16); ignite(.03, .06, 7); },
  'toggle-off': () => { clack(240, 0, .16); tone({ hz: 220, to: 70, type: 'sawtooth', at: .02, decay: .12, gain: .03 }); },
  open: () => { shutter(true, .13); blip(4, .1, .035); blip(7, .17, .035, .3); },
  close: () => { shutter(false, .11); },
  travel: () => { shutter(false, .24); clack(120, .3, .3); shutter(true, .16); },
  like: () => { squeak(0, .08, 700); jingle([5, 7, 9], .06, .08); },
  unlike: () => { blip(5, 0, .04); blip(2, .08, .04, .2); },
  favorite: () => { coin(0, .08); ignite(.14, .05, 9); },
  rate: ({ level = 3 }) => { for (let i = 0; i < level; i += 1) blip(i * 2, i * .09, .055); if (level === 5) { coin(.5); applause(1.1, .2, .5); } },
  reward: () => { for (let i = 0; i < 5; i += 1) coin(i * .11, .06); jingle([5, 5, 7, 9, 10], .1, .5, .06); },
  ok: () => { blip(4, 0, .05); blip(7, .08, .05); blip(10, .16, .05, .4); },
  error: () => { tone({ hz: 156, type: 'square', decay: .14, gain: .05 }); tone({ hz: 117, type: 'square', at: .18, decay: .3, gain: .05 }); },
  play: () => { clack(300, 0, .18); ignite(.04, .06, 5); sizzle(.12, .04, .5); jingle([0, 2, 4], .07, .14, .04); },
  pause: () => { clack(240, 0, .18); tone({ hz: 200, to: 60, type: 'sawtooth', at: .02, decay: .16, gain: .025 }); }
}, { tap: 7, select: 12, tick: 5, 'toggle-on': [10, 40, 14], 'toggle-off': 12, open: 8, travel: [8, 30, 8, 30, 8, 60, 24], like: [16, 40, 16], favorite: [14, 40, 14], rate: [9, 40, 9, 40, 14], reward: [30, 60, 30, 60, 80], ok: [14, 50, 22], error: [45, 60, 45], play: 18, pause: 12 });

export const showSounds = {
  enter: () => effect(12, () => { shutter(true, .24); ignite(.35, .06, 5); ignite(.55, .05, 7); jingle([0, 2, 4, 5], .09, .7, .045); }),
  /** 天車移動的馬達聲，回傳的函式讓它停下來。 */
  motor() { if (quiet()) return () => undefined; const sound = hum(62, 124); sound.level(.12); return () => sound.stop(); },
  push: () => effect(9, () => clack(340, 0, .16)),
  /** 按下「夾」。 */
  grab: () => effect([24, 30, 16], () => { clack(190, 0, .34); jingle([7, 5, 4, 2, 1, 0], .13, .05, .045); }),
  clamp: () => effect([14, 40, 14], () => { clack(620, 0, .22); clack(480, .06, .18); squeak(.05); }),
  lift: () => effect(8, () => jingle([0, 1, 2, 4, 5, 7], .13, 0, .045)),
  drop: () => effect([10, 60, 30], () => { clack(560, 0, .2); tone({ hz: 900, to: 260, type: 'triangle', at: .02, decay: .3, gain: .07 }); tone({ hz: 120, to: 60, at: .4, decay: .16, gain: .4 }); squeak(.42, .1, 620); }),
  hello: () => effect([12, 40, 12], () => { squeak(0, .1); jingle([4, 5, 7, 9], .08, .12, .05); }),
  pop: () => effect(22, () => { tone({ hz: 320, to: 1300, decay: .08, gain: .22 }); wind({ from: 900, to: 5200, decay: .12, gain: .22 }); squeak(.02, .1, 900); }),
  reveal: (glow: number) => effect(glow > 3 ? [40, 40, 40, 40, 40, 40, 140] : [40, 50, 90], () => { jingle([5, 5, 5, 7, 9, 10], .11, 0, .075); [5, 7, 9].forEach(step => tone({ hz: note(step), type: 'triangle', at: .62, decay: 1.2, gain: .07, space: .6 })); for (let i = 0; i < 5 + glow; i += 1) coin(.7 + i * .09, .04); applause(1.8 + glow * .15, .22 + glow * .03, .4); })
};
export const hallSounds = {
  open: () => effect(12, () => { shutter(true, .18); ignite(.25, .06, 7); }),
  turn: () => effect(9, () => { clack(420, 0, .12); wind({ from: 700, to: 2200, decay: .16, gain: .06 }); }),
  land: (glow: number) => effect(14, () => { ignite(0, .055, 4 + glow); blip(5 + glow, .16, .04, .4); })
};

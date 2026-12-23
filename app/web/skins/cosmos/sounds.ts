import { isIos } from '../../install/state';
import type { CueDetail, CueName } from '../cue';
import { buzz } from '../kit/haptics';
import { hum, listening, tone, wind } from '../kit/sound';

/** 五聲音階：隨便怎麼按都好聽。 */
const NOTES = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
export const note = (step: number, base = 523.25) => base * 2 ** (NOTES[Math.max(0, Math.min(NOTES.length - 1, step))] / 12);
const sparkle = (count: number, from: number, gap = .055, gain = .05) => { for (let i = 0; i < count; i += 1) tone({ hz: note(from + i % 6, 1046.5), at: i * gap, decay: .5, gain, pan: (i % 2 ? 1 : -1) * .5, space: .9, bell: [3.01, .6] }); };

const SOUNDS: Record<CueName, (detail: CueDetail) => void> = {
  tap: () => { tone({ hz: 1250, to: 720, decay: .06, gain: .09, space: .15 }); wind({ from: 5200, to: 2600, decay: .03, gain: .05, space: .1 }); },
  select: () => { tone({ hz: note(4), decay: .12, gain: .08, bell: [2, .5] }); tone({ hz: note(6), at: .05, decay: .2, gain: .07, bell: [2, .5] }); },
  tick: ({ level = 0 }) => tone({ hz: 1500 + level * 500, to: 1100, decay: .028, gain: .07, space: .05 }),
  'toggle-on': () => { tone({ hz: 520, decay: .09, gain: .1 }); tone({ hz: 1040, at: .07, decay: .25, gain: .09, bell: [2, .6] }); },
  'toggle-off': () => { tone({ hz: 780, decay: .09, gain: .09 }); tone({ hz: 390, at: .07, decay: .2, gain: .09 }); },
  open: () => { wind({ from: 260, to: 2600, attack: .05, decay: .26, gain: .09, sharp: 1.4 }); tone({ hz: 300, to: 620, attack: .02, decay: .22, gain: .06 }); },
  close: () => { wind({ from: 2200, to: 260, attack: .02, decay: .22, gain: .07, sharp: 1.4 }); tone({ hz: 560, to: 260, decay: .18, gain: .05 }); },
  travel: () => {
    wind({ from: 180, to: 4200, attack: .16, decay: .55, gain: .2, sharp: .8, space: .7 });
    tone({ hz: 70, to: 190, attack: .1, decay: .5, gain: .2, type: 'triangle' });
    tone({ hz: note(3, 1046.5), at: .3, decay: .7, gain: .04, space: 1, bell: [2.76, .8] });
  },
  like: () => { [0, 2, 4].forEach((step, i) => tone({ hz: note(step + 3), at: i * .07, decay: .28, gain: .11, bell: [2, .7], space: .6 })); tone({ hz: 110, to: 60, decay: .16, gain: .25 }); },
  unlike: () => tone({ hz: 520, to: 300, decay: .16, gain: .08 }),
  favorite: () => { [1, 3, 5, 7].forEach((step, i) => tone({ hz: note(step), at: i * .06, decay: .4, gain: .08, bell: [3, .5], space: .7 })); },
  rate: ({ level = 3 }) => { for (let i = 0; i < level; i += 1) tone({ hz: note(i + 1), at: i * .075, decay: .3, gain: .1, bell: [2, .8], space: .5 }); if (level === 5) sparkle(6, 2, .05, .035); },
  reward: () => {
    tone({ hz: 987.8, decay: .09, gain: .13, type: 'square', space: .3 }); tone({ hz: 1318.5, at: .09, decay: .5, gain: .11, type: 'square', space: .5 });
    sparkle(8, 0, .06, .045);
  },
  ok: () => { tone({ hz: note(2), decay: .18, gain: .1, bell: [2, .6] }); tone({ hz: note(5), at: .1, decay: .45, gain: .1, bell: [2, .6], space: .6 }); },
  error: () => { tone({ hz: 220, to: 150, decay: .16, gain: .16, type: 'triangle' }); tone({ hz: 180, to: 120, at: .16, decay: .24, gain: .16, type: 'triangle' }); },
  play: () => { [0, 2, 4, 5].forEach((step, i) => tone({ hz: note(step, 261.6), at: i * .03, attack: .02, decay: .5, gain: .07, bell: [2, .5], space: .8 })); wind({ from: 300, to: 1800, attack: .1, decay: .3, gain: .05 }); },
  pause: () => { tone({ hz: note(4, 261.6), decay: .16, gain: .08 }); tone({ hz: note(1, 261.6), at: .08, decay: .3, gain: .08, space: .6 }); }
};
const BUZZES: Partial<Record<CueName, number | number[]>> = {
  tap: 9, select: 12, tick: 6, 'toggle-on': [10, 30, 16], 'toggle-off': 12, travel: 16, like: [14, 45, 26], favorite: [12, 40, 18], rate: [10, 30, 10, 30, 18], reward: [24, 40, 24, 40, 60], ok: [12, 50, 20], error: [45, 60, 45], play: 18, pause: 12
};

/** iPhone 正在播錄音時完全不出聲，不冒任何打斷播放的風險；其他裝置會自動變小聲。 */
const quiet = () => isIos() && listening();
export function react(name: CueName, detail: CueDetail) {
  if (!quiet()) SOUNDS[name](detail);
  const pattern = BUZZES[name];
  if (pattern) buzz(pattern);
}

// ── 召喚繁星專用 ────────────────────────────────────────────────────────────

const chord = (steps: number[], base: number, shape: { at?: number; decay: number; gain: number; gap?: number }) => steps.forEach((step, i) => tone({ hz: note(step, base), at: (shape.at || 0) + i * (shape.gap || 0), attack: .01, decay: shape.decay, gain: shape.gain, pan: (i - (steps.length - 1) / 2) * .3, space: .9, bell: [2, .7] }));
export const summonSounds = {
  enter() { if (quiet()) return; wind({ from: 120, to: 1600, attack: .4, decay: .9, gain: .16, sharp: .7, space: .9 }); chord([0, 2, 4], 130.8, { decay: 2.4, gain: .08, gap: .12 }); buzz(14); },
  charge: () => quiet() ? { level() {}, stop() {} } : hum(55, 330),
  /** 充滿放開的那一下。 */
  launch() { buzz([30, 30, 70]); if (quiet()) return; tone({ hz: 160, to: 32, decay: .9, gain: .55 }); wind({ from: 6000, to: 200, decay: .9, gain: .3, sharp: .5, space: .9 }); sparkle(10, 0, .04, .05); },
  shuffle(i: number) { if (quiet()) return; wind({ from: 1800 + i % 3 * 500, to: 5200, attack: .02, decay: .09, gain: .09, sharp: 2, pan: i % 2 ? .5 : -.5 }); },
  deal(i: number) { buzz(12); if (quiet()) return; wind({ from: 900, to: 4200, attack: .02, decay: .12, gain: .14, sharp: 1.6 }); tone({ hz: note(i * 2), decay: .35, gain: .08, bell: [2.76, .6], space: .7 }); },
  pick() { buzz([20, 30, 35]); if (quiet()) return; tone({ hz: 196, to: 392, attack: .02, decay: .5, gain: .2, type: 'triangle' }); sparkle(6, 3, .05, .05); },
  /** 翻牌前愈來愈緊張：glow 愈高，鼓聲愈多。 */
  suspense(glow: number) {
    const beats = 3 + glow;
    const timers = Array.from({ length: beats }, (_, i) => setTimeout(() => { buzz(10 + i * 8); if (!quiet()) tone({ hz: 92 + i * 9, to: 46, decay: .2, gain: .34 }); }, i * (230 - glow * 8)));
    if (!quiet()) wind({ from: 200, to: 6500, attack: .3 + beats * .19, decay: .12, gain: .2, sharp: .9, space: .6 });
    return () => timers.forEach(clearTimeout);
  },
  reveal(glow: number) {
    buzz(glow > 3 ? [60, 40, 40, 40, 120] : [40, 40, 80]);
    if (quiet()) return;
    tone({ hz: 130, to: 30, decay: 1.2, gain: .6 }); wind({ from: 9000, to: 300, decay: 1.1, gain: .28, sharp: .4, space: 1 });
    chord([0, 2, 4, 5], 261.6, { decay: 1.8, gain: .12, gap: .05 });
    chord([5, 7, 9, 10], 261.6, { at: .28, decay: 2.2, gain: .1, gap: .06 });
    if (glow > 1) chord([0, 3, 5, 7], 523.25, { at: .62, decay: 2.4, gain: .08, gap: .07 });
    sparkle(8 + glow * 4, 0, .05, .045);
  }
};
export const medalSounds = {
  open() { buzz([18, 40, 24]); if (quiet()) return; tone({ hz: 1568, decay: 1.6, gain: .12, bell: [2.76, 1.6], space: .9 }); tone({ hz: 784, decay: 1.9, gain: .1, bell: [5.4, .8], space: .9 }); wind({ from: 300, to: 3000, attack: .08, decay: .4, gain: .1 }); },
  flick() { buzz(10); if (quiet()) return; tone({ hz: 2093, decay: .5, gain: .05, bell: [2.76, 1.2], space: .8 }); }
};

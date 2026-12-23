import type { CueDetail, CueName } from '../cue';
import { buzz } from '../kit/haptics';
import { pluck, quiet, tone, wind } from '../kit/sound';

/** 宮商角徵羽。古琴的低音絃從 C2 起，所有聲音都在這個調裡，隨便按都好聽。 */
const FIVE = [0, 2, 4, 7, 9];
export const note = (step: number, base = 130.81) => base * 2 ** ((FIVE[(step % 5 + 5) % 5] + Math.floor(step / 5) * 12) / 12);

const drop = (hz = 620, at = 0, gain = .13) => { tone({ hz, to: hz * 2.3, attack: .003, decay: .075, gain, at, space: .55 }); tone({ hz: hz * .5, to: hz * .9, decay: .05, gain: gain * .5, at, space: .3 }); };
const wood = (hz = 760, at = 0, gain = .16) => { tone({ hz, to: hz * .93, decay: .045, gain, at, space: .3 }); tone({ hz: hz * 2.42, decay: .018, gain: gain * .4, at, space: .2 }); };
const stamp = (at = 0, gain = .5) => { tone({ hz: 168, to: 54, decay: .15, gain, at, space: .2 }); wind({ from: 1500, to: 260, decay: .06, gain: gain * .5, kind: 'lowpass', at, space: .15 }); wood(330, at + .012, gain * .24); };
const paper = (up = true, gain = .1) => { wind({ from: up ? 1300 : 4200, to: up ? 5200 : 1100, attack: .09, decay: .2, gain, sharp: .8, space: .25 }); wind({ from: 3400, to: 6800, attack: .02, decay: .07, gain: gain * .6, at: .06, sharp: 2.4, space: .1 }); };
const brush = (long = .3, gain = .16, at = 0) => { wind({ from: 620, to: 3600, attack: long * .35, decay: long * .75, gain, sharp: .7, at, space: .35 }); wind({ from: 5200, to: 2400, attack: long * .5, decay: long * .5, gain: gain * .4, sharp: 1.4, at, space: .2 }); };
/** 磬。 */
const chime = (hz: number, at = 0, gain = .08, decay = 2) => { tone({ hz, at, decay, gain, bell: [2.76, .9], space: .95 }); tone({ hz: hz * 1.503, at, decay: decay * .6, gain: gain * .3, space: .95 }); };
const run = (from: number, count: number, gap: number, base = 130.81, gain = .2, at = 0) => { for (let i = 0; i < count; i += 1) pluck({ hz: note(from + i, base), at: at + i * gap, decay: 1.4, gain: gain * (.75 + i / count * .35), pan: (i / count - .5) * .8, space: .6 }); };
const drum = (at = 0, gain = .5, hz = 104) => { tone({ hz, to: hz * .42, decay: .42, gain, at, space: .5 }); wind({ from: 520, to: 120, decay: .09, gain: gain * .35, kind: 'lowpass', at, space: .4 }); };

const SOUNDS: Record<CueName, (detail: CueDetail) => void> = {
  tap: () => drop(560 + Math.random() * 180),
  select: () => { wood(640); pluck({ hz: note(7, 261.63), decay: .8, gain: .13, at: .02, space: .5 }); },
  tick: ({ level = 0 }) => wood(560 + level * 420, 0, .1),
  'toggle-on': () => { pluck({ hz: note(2, 261.63), decay: .5, gain: .18 }); pluck({ hz: note(5, 261.63), at: .09, decay: 1.1, gain: .18, space: .6 }); },
  'toggle-off': () => { pluck({ hz: note(5, 261.63), decay: .3, gain: .16 }); pluck({ hz: note(2, 261.63), at: .09, decay: .6, gain: .16 }); },
  open: () => { paper(true, .13); pluck({ hz: note(0), decay: 1.4, gain: .15, at: .05, space: .6 }); wood(420, .2, .09); },
  close: () => { paper(false, .1); wood(380, .13, .1); },
  travel: () => { brush(.42, .22); drum(.02, .26, 86); pluck({ hz: note(2), from: note(0), at: .2, decay: 2, gain: .2, shake: .008, space: .7 }); },
  like: () => { stamp(0, .48); pluck({ hz: note(4, 261.63), at: .1, decay: .9, gain: .16 }); pluck({ hz: note(7, 261.63), at: .2, decay: 1.3, gain: .16, space: .7 }); },
  unlike: () => { wind({ from: 2600, to: 700, decay: .16, gain: .08 }); pluck({ hz: note(0), decay: .4, gain: .13 }); },
  favorite: () => { stamp(0, .4); [2, 5, 7].forEach((step, i) => chime(note(step, 523.25), .1 + i * .09, .05, 1.2)); },
  rate: ({ level = 3 }) => { for (let i = 0; i < level; i += 1) pluck({ hz: note(i + 1, 261.63), at: i * .1, decay: 1, gain: .19, space: .5 }); if (level === 5) chime(note(5, 523.25), .56, .09); },
  reward: () => { run(0, 9, .055, 261.63, .17); chime(note(5, 523.25), .5, .1, 2.4); chime(note(8, 523.25), .66, .07, 2.2); drum(0, .24); },
  ok: () => { stamp(0, .42); pluck({ hz: note(5), at: .12, decay: 1.4, gain: .18, space: .6 }); },
  error: () => { pluck({ hz: 98, from: 110, decay: .5, gain: .3 }); wood(240, .02, .22); wood(210, .16, .2); },
  play: () => { [0, 4, 7, 10].forEach((step, i) => pluck({ hz: note(step), at: i * .06, decay: 1.9, gain: .17, pan: (i - 1.5) * .25, space: .7, shake: i === 3 ? .008 : 0 })); },
  pause: () => { pluck({ hz: note(5), decay: .22, gain: .17 }); wood(300, .05, .12); }
};
const BUZZES: Partial<Record<CueName, number | number[]>> = {
  tap: 8, select: 11, tick: 6, 'toggle-on': [9, 40, 14], 'toggle-off': 11, open: 8, travel: [8, 30, 14], like: [34, 60, 12], favorite: [30, 60, 12], rate: [9, 40, 9, 40, 16], reward: [22, 50, 22, 50, 60], ok: [32, 70, 12], error: [45, 60, 45], play: 16, pause: 11
};
export function react(name: CueName, detail: CueDetail) {
  if (!quiet()) SOUNDS[name](detail);
  const pattern = BUZZES[name];
  if (pattern) buzz(pattern);
}

// ── 畫龍點睛 ────────────────────────────────────────────────────────────────

export const dragonSounds = {
  enter() { buzz(12); if (quiet()) return; brush(.8, .18); pluck({ hz: note(0, 65.41), decay: 3, gain: .3, space: .9, at: .1 }); pluck({ hz: note(3, 65.41), from: note(2, 65.41), at: .7, decay: 3, gain: .26, space: .9, shake: .01 }); },
  /** 按住時墨愈來愈濃：一格一個音，往上爬。 */
  gather(step: number) { buzz(7 + step * 4); if (quiet()) return; pluck({ hz: note(step), decay: .9, gain: .13 + step * .012, space: .6, pan: step % 2 ? .3 : -.3 }); drum(0, .12 + step * .035, 78 + step * 5); },
  /** 點上眼睛。 */
  awaken() {
    buzz([20, 60, 90, 40, 140]); if (quiet()) return;
    stamp(0, .7); drum(.02, .8, 92); chime(note(5, 261.63), .04, .14, 3.4); chime(98, .02, .2, 3.8);
    tone({ hz: 62, to: 148, attack: .35, decay: .5, gain: .26, type: 'sawtooth', at: .3, space: .9 }); tone({ hz: 148, to: 41, attack: .05, decay: 1.5, gain: .24, type: 'sawtooth', at: 1.05, space: .9 }); wind({ from: 140, to: 900, attack: .5, decay: 1.6, gain: .42, sharp: .5, kind: 'lowpass', at: .25, space: .9 });
  },
  /** 龍從眼前掠過。 */
  pass(pan: number) { buzz(10); if (quiet()) return; wind({ from: 260, to: 1500, attack: .3, decay: .55, gain: .2, sharp: .6, pan, space: .9 }); tone({ hz: 70, to: 48, attack: .2, decay: .5, gain: .12, pan, space: .8 }); },
  drop(i: number) { buzz(12); if (quiet()) return; wood(420 + i * 60, 0, .2); pluck({ hz: note(i * 2, 130.81), decay: 1.3, gain: .17, at: .02, pan: (i - 2) * .35, space: .6 }); },
  pick() { buzz([18, 40, 30]); if (quiet()) return; wood(880); wood(660, .09); pluck({ hz: note(7), from: note(5), decay: 1.6, gain: .24, at: .1, shake: .01, space: .8 }); },
  /** 打開前一陣急鼓，獎銜愈高愈密。 */
  suspense(glow: number) {
    const beats = 4 + glow * 2, timers = Array.from({ length: beats }, (_, i) => setTimeout(() => { buzz(8 + i * 5); if (!quiet()) drum(0, .18 + i / beats * .34, 96 + i * 5); }, 1000 * (1 - (1 - i / beats) ** 1.7)));
    return () => timers.forEach(clearTimeout);
  },
  unroll() { if (quiet()) return; paper(true, .2); brush(1, .16, .1); wood(300, 0, .22); },
  reveal(glow: number) { buzz(glow > 3 ? [60, 50, 40, 50, 130] : [40, 50, 90]); if (quiet()) return; stamp(0, .6); chime(note(0, 261.63), .03, .16, 3.2); run(0, 8 + glow * 2, .06, 130.81, .2, .12); for (let i = 0; i <= glow; i += 1) chime(note(5 + i * 2, 523.25), .7 + i * .13, .06, 2.4); if (glow > 2) drum(.05, .7); }
};
export const albumSounds = {
  open() { buzz([14, 40, 20]); if (quiet()) return; paper(true, .15); chime(note(0, 523.25), .12, .1, 2.6); },
  turn() { buzz(10); if (quiet()) return; paper(Math.random() < .5, .16); pluck({ hz: note(3 + Math.floor(Math.random() * 5), 261.63), decay: 1, gain: .13, at: .08, space: .6 }); },
  stamp() { buzz([30, 40, 12]); if (!quiet()) stamp(0, .55); }
};

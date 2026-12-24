import { dice } from '../../kit/brush';
import type { PlantName } from '../paint/plants';
import { RIDGES } from './shaders';

/** 一層山。base 山腳高度、high 起伏多高、speed 遠近（愈近動愈多）、ink 墨色、fade 往下化進雲裡的速度、blue 花青（遠山偏藍）。 */
type Ridge = { base: number; high: number; speed: number; ink: number; fade: number; blue: number; shape: 'roll' | 'peak' | 'pillar'; rough: number; trees?: number };
export type Scene = { ridges: Ridge[]; sun?: [x: number, y: number, size: number]; water?: number; plant: PlantName; /** 花木的根在哪個方向：從那邊長出來 */ root: [number, number]; sway: number };

export const SCENES = {
  home: { sun: [.27, .845, .052], water: .24, plant: 'pine', root: [1, 0], sway: .8, ridges: [
    { base: .60, high: .17, speed: .12, ink: .3, fade: 7, blue: 1, shape: 'peak', rough: .3 }, { base: .50, high: .20, speed: .25, ink: .46, fade: 8, blue: .7, shape: 'peak', rough: .5 }, { base: .385, high: .17, speed: .45, ink: .66, fade: 9, blue: .35, shape: 'peak', rough: .7, trees: .5 }, { base: .275, high: .10, speed: .75, ink: .84, fade: 12, blue: .1, shape: 'roll', rough: .8, trees: 1 }] },
  track: { sun: [.74, .8, .075], plant: 'bamboo', root: [0, -1], sway: 1.5, ridges: [{ base: .30, high: .12, speed: .2, ink: .3, fade: 8, blue: .9, shape: 'roll', rough: .3 }, { base: .18, high: .12, speed: .45, ink: .5, fade: 9, blue: .5, shape: 'roll', rough: .5, trees: .4 }] },
  rankings: { sun: [.2, .88, .045], plant: 'pine', root: [1, 0], sway: .8, ridges: [
    { base: .52, high: .34, speed: .12, ink: .28, fade: 4.5, blue: 1, shape: 'pillar', rough: .4 }, { base: .38, high: .36, speed: .26, ink: .48, fade: 4.6, blue: .7, shape: 'pillar', rough: .6, trees: .3 }, { base: .2, high: .36, speed: .5, ink: .78, fade: 5, blue: .25, shape: 'pillar', rough: .8, trees: .8 }] },
  people: { sun: [.22, .84, .06], plant: 'plum', root: [1, 0], sway: .7, ridges: [{ base: .40, high: .13, speed: .15, ink: .3, fade: 7, blue: 1, shape: 'roll', rough: .3 }, { base: .27, high: .12, speed: .35, ink: .48, fade: 8, blue: .6, shape: 'peak', rough: .5, trees: .3 }] },
  me: { sun: [.8, .86, .05], water: .62, plant: 'lotus', root: [0, -1], sway: 1, ridges: [{ base: .66, high: .16, speed: .12, ink: .32, fade: 10, blue: 1, shape: 'peak', rough: .4 }] },
  quiet: { sun: [.76, .85, .048], plant: 'orchid', root: [.5, -.86], sway: 1.2, ridges: [{ base: .52, high: .15, speed: .12, ink: .26, fade: 7, blue: 1, shape: 'peak', rough: .3 }, { base: .38, high: .15, speed: .28, ink: .42, fade: 8, blue: .7, shape: 'roll', rough: .5 }, { base: .24, high: .12, speed: .5, ink: .6, fade: 9, blue: .3, shape: 'peak', rough: .7, trees: .5 }] }
} satisfies Record<string, Scene>;
export type SceneName = keyof typeof SCENES;

export const WIDE = 2048;
/** 每一層山的稜線，寫成一排高度（頭尾接得起來，橫向捲動沒有盡頭）。 */
export function peaksOf(scene: Scene, seed: number): Float32Array {
  const data = new Float32Array(WIDE * RIDGES);
  scene.ridges.forEach((ridge, row) => {
    const roll = dice(seed * 97 + row * 13 + 5), line = data.subarray(row * WIDE, row * WIDE + WIDE);
    const layer = (period: number) => { const table = Array.from({ length: period }, roll); return (t: number) => { const x = t * period, i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return table[i % period] * (1 - u) + table[(i + 1) % period] * u; }; };
    const wide = layer(ridge.shape === 'roll' ? 9 : 13), mid = layer(29), small = layer(71), tiny = layer(190), dust = layer(520);
    for (let i = 0; i < WIDE; i += 1) {
      const t = i / WIDE, a = wide(t), b = mid(t), c = small(t), sharp = (value: number) => 1 - Math.abs(value * 2 - 1);
      let h = ridge.shape === 'roll' ? a * .72 + b * .24 : ridge.shape === 'peak' ? sharp(a) ** 1.3 * .74 + sharp(b) * .24 : Math.min(1, Math.max(0, (sharp(a) * .7 + b * .36 - .4) * 3.4)) ** .62 * .84 + b * .08;
      h += ridge.rough * ((c - .5) * .09 + (tiny(t) - .5) * .045 + (dust(t) - .5) * .02);
      line[i] = h;
    }
    // 近處的稜線上長樹
    for (let n = 0; n < (ridge.trees || 0) * 190; n += 1) {
      const at = Math.floor(roll() * WIDE), tall = (.022 + roll() * .05) / Math.max(.1, ridge.high) * .17, half = 2 + Math.floor(roll() * 5), ground = line[at];
      for (let k = -half; k <= half; k += 1) { const i = (at + k + WIDE) % WIDE; line[i] = Math.max(line[i], ground + tall * (1 - Math.abs(k) / (half + 1)) * (.75 + roll() * .4)); }
    }
  });
  return data;
}

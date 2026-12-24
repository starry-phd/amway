import { GAP, JOINTS, type Joint } from '../../skins/kit/dragon';
import type { Pen } from '../../skins/kit/brush';

/** 一條龍的舞台：大小改變、每一格、手指。tap 是「點了一下」，拖曳或捲動頁面都不算。 */
export type Scene = {
  size(w: number, h: number): void; frame(step: number): void;
  down?(x: number, y: number): void; move?(x: number, y: number, held: boolean): void; up?(x: number, y: number, tap: boolean): void;
  /** 這個位置可以抓起來拖；手指放上去時頁面就不捲動。 */ holds?(x: number, y: number): boolean;
  end?(): void;
};
export type Spot = { x: number; y: number };
export type Head = Joint & { a: number; up: number; z: number; face?: number; turn?: number };

export const TAU = Math.PI * 2, clamp = (t: number, a = 0, b = 1) => Math.max(a, Math.min(b, t)), ease = (t: number) => t * t * (3 - 2 * t), lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const near = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
export function make<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, name: string, html = ''): HTMLElementTagNameMap[Tag] { const el = document.createElement(tag); el.className = name; el.innerHTML = html; return el; }
export const NAME = '<b>杜杜龍</b><span>系統設計</span>';
/** 超過 2 倍解析度就不再加，手機才跑得順。 */
export const sharpness = () => Math.min(2, devicePixelRatio || 1);

export function sheet(box: HTMLElement) {
  const canvas = make('canvas', 'credit-fill'), pen: Pen = canvas.getContext('2d')!;
  box.append(canvas);
  return { canvas, pen, fit(w: number, h: number) { const sharp = sharpness(); canvas.width = w * sharp; canvas.height = h * sharp; pen.setTransform(sharp, 0, 0, sharp, 0, 0); }, wipe(w: number, h: number) { pen.clearRect(0, 0, w, h); } };
}

/** 龍走過的路。身體每一節都踩在頭走過的地方，所以能一段在字前面、一段在字後面。 */
export function trail(size: number, start: Joint) {
  let marks = [{ ...start, far: 0 }], total = 0;
  const reach = JOINTS * GAP * size * 1.7;
  return {
    go(head: Joint) { const a = marks[0], step = Math.hypot(head.x - a.x, head.y - a.y); if (step < 1.2) return; total += step; marks.unshift({ x: head.x, y: head.y, near: head.near, z: head.z, far: total }); while (marks.length > 2 && total - marks[marks.length - 2].far > reach) marks.pop(); },
    fill(points: Joint[]) { marks = points.map(point => ({ ...point, far: 0 })); for (let i = marks.length - 2; i >= 0; i -= 1) marks[i].far = marks[i + 1].far + Math.hypot(marks[i].x - marks[i + 1].x, marks[i].y - marks[i + 1].y); total = marks[0].far; },
    joints(head: Joint, time: number, sway = .16): Joint[] {
      const out: Joint[] = [{ x: head.x, y: head.y, near: head.near, z: head.z }]; let i = 0, back = -Math.hypot(head.x - marks[0].x, head.y - marks[0].y);
      for (let n = 1; n < JOINTS; n += 1) {
        back += size * GAP * out[n - 1].near;
        while (i < marks.length - 2 && total - marks[i + 1].far < back) i += 1;
        const a = marks[i], b = marks[Math.min(marks.length - 1, i + 1)], long = a.far - b.far || 1, t = total - a.far >= back ? 0 : (back - (total - a.far)) / long;
        const dx = (a.x - b.x) / long, dy = (a.y - b.y) / long, off = Math.sin(back / size * .95 - time * 4) * size * sway * clamp(n / 16);
        out.push({ x: a.x + (b.x - a.x) * t - dy * off, y: a.y + (b.y - a.y) * t + dx * off, near: lerp(a.near, b.near, clamp(t)), z: a.z });
      }
      return out;
    }
  };
}
export type Trail = ReturnType<typeof trail>;

/** 頭往目標轉過去，轉彎有限度，才會游得順。 */
export function steer(head: Head, goal: Spot & { near?: number }, step: number, pace: number, turn = 3.3) {
  const want = Math.atan2(goal.y - head.y, goal.x - head.x);
  head.a += clamp(near(head.a, want) * 3.6, -turn, turn) * step; head.x += Math.cos(head.a) * pace * step; head.y += Math.sin(head.a) * pace * step;
  head.near += ((goal.near ?? 1) - head.near) * (1 - .15 ** step);
  const side = Math.cos(head.a); if (Math.abs(side) > .25 || !head.face) head.face = side < 0 ? -1 : 1;
  const was = head.turn ?? head.face; head.turn = was + (head.face - was) * (1 - .00002 ** step);
  head.up = Math.sign(head.turn || 1) * Math.max(.62, Math.abs(head.turn)); // 翻面時不會薄得像一張紙
}

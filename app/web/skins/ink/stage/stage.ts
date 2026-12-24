import { feed, program } from '../../kit/gl';
import { calm, prefs } from '../../kit/prefs';
import { canvasOf } from '../../kit/brush';
import { PLANTS } from '../paint/plants';
import { createFluid } from './fluid';
import type { Life } from './life';
import { peaksOf, SCENES, WIDE, type Scene, type SceneName } from './land';
import { GRAIN, QUAD, RIDGES, SCENE } from './shaders';

export type Rgb = [number, number, number];
/** 多久沒人碰就放慢、再久一點就停住，省電。 */
const DROWSY = 20_000, ASLEEP = 90_000;
/** 一幅畫從空白到畫完要幾秒。 */
const PAINTING = 2.6;

export type Stage = NonNullable<ReturnType<typeof createStage>>;

/** 會自己畫出來的山水背景。手指劃過會暈開墨；看不到、沒人在用、視窗蓋住時會放慢或停下，跑不動會自己降畫質。 */
export function createStage(canvas: HTMLCanvasElement, life?: Life) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  type Tools = ReturnType<typeof build>;
  let tools: Tools | null = null;
  let seal: Rgb = [.77, .22, .17], night = 0, nightNow = 0;
  let name: SceneName = 'home', scene: Scene = SCENES.home, trip = 0;
  let look = { x: 0, y: 0 }, lookNow = { x: 0, y: 0 }, scroll = 0, scrollNow = 0, gust = 0, grow = 0;
  let detail = Math.min(1.5, devicePixelRatio || 1), slow = 0, frame = 0, last = 0, clock = 0, count = 0, touched = performance.now(), wetUntil = 0, paused = false, alive = true;
  let strokes: Parameters<NonNullable<Tools['fluid']>['paint']>[] = [];

  const size = () => { canvas.width = Math.max(1, Math.round(innerWidth * detail)); canvas.height = Math.max(1, Math.round(innerHeight * detail)); };
  const start = () => { try { size(); tools = build(gl); tools.hang(scene, trip); } catch (error) { console.warn('stage off', error); alive = false; canvas.remove(); } };
  const lite = () => prefs.get().motion === 'lite';

  function loop(now: number) {
    frame = 0;
    if (!alive || paused || !tools) return;
    const still = calm(), light = lite(), idle = now - touched, wet = now < wetUntil && !still, painting = grow < 1 && !still;
    const busy = wet || painting || Math.abs(scroll - scrollNow) > .001 || Math.abs(night - nightNow) > .01;
    // 沒有人在畫、也沒在捲動時，一秒三十張就夠
    const gap = still ? 1e9 : idle > ASLEEP ? 1e9 : light ? 66 : busy && idle < DROWSY ? 11 : idle > DROWSY ? 66 : 30;
    if (gap < 1e9 || (still && count < 2)) frame = requestAnimationFrame(loop);
    const delta = now - last;
    if (delta < gap && count > 1) return;
    last = now;
    const step = Math.min(.05, delta / 1000);
    clock += step; count += 1;
    if (busy && delta < 200) { slow = slow * .94 + delta * .06; if (count > 40 && slow > 27 && detail > .6) { detail = Math.max(.6, detail * .78); size(); slow = 16; count = 2; } }
    const ease = still ? 1 : 1 - .003 ** step;
    lookNow.x += (look.x - lookNow.x) * ease; lookNow.y += (look.y - lookNow.y) * ease;
    gust += (Math.max(-1, Math.min(1, (scroll - scrollNow) * 1.4)) - gust) * (still ? 1 : 1 - .05 ** step); scrollNow += (scroll - scrollNow) * ease; nightNow += (night - nightNow) * (still ? 1 : 1 - .02 ** step);
    grow = still ? 1 : Math.min(1, grow + step / PAINTING);
    if (tools.fluid && wet && !light) { for (const item of strokes) tools.fluid.paint(...item); tools.fluid.step(Math.max(.008, Math.min(.033, step)), clock); }
    strokes = [];
    if (life) { if (still || light) life.clear(); else if (grow > .45) life.draw(step, gust); }
    tools.show({ time: clock, night: nightNow, look: lookNow, scroll: scrollNow, gust: still ? 0 : gust, grow, wet: wet ? 1 : 0, seal, scene });
  }
  const wake = () => { touched = performance.now(); if (!frame && alive && !paused) { last = performance.now() - 16; frame = requestAnimationFrame(loop); } };

  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); tools = null; });
  canvas.addEventListener('webglcontextrestored', () => { start(); wake(); });
  start();
  wake();
  return {
    wake,
    theme(color: Rgb, light: boolean) { seal = color; night = light ? 0 : 1; if (count < 3) nightNow = night; count = 0; wake(); },
    look(x: number, y: number) { look = { x, y }; wake(); },
    scroll(screens: number) { scroll = Math.min(6, screens); wake(); },
    /** 換一幅畫，從空白重新畫起。 */
    paint(next: SceneName) { if (next === name && count) { grow = Math.min(grow, .35); wake(); return; } name = next; scene = SCENES[next]; trip += 1; grow = 0; count = 0; scrollNow = scroll; tools?.hang(scene, trip); life?.cast(next); life?.clear(); wake(); },
    /** 手指劃過（螢幕座標）。push 是每秒移動幾個畫面。 */
    ink(from: [number, number], to: [number, number], amount: [black: number, seal: number], width: number, push = 1) {
      if (!tools?.fluid || lite() || calm() || strokes.length > 24) return;
      const at = ([x, y]: [number, number]) => [x / innerWidth, 1 - y / innerHeight] as const, a = at(from), b = at(to);
      strokes.push([a, b, [(b[0] - a[0]) * 9 * push, (b[1] - a[1]) * 9 * push], amount, (width / innerHeight) ** 2]);
      wetUntil = performance.now() + 7000; wake();
    },
    /** 一滴墨落下，往四面推開。 */
    drop(x: number, y: number, amount: [number, number], width: number, force = 1) {
      for (let i = 0; i < 5; i += 1) { const a = i / 5 * 6.28 + Math.random(), r = width * .55; this.ink([x + Math.cos(a) * r * .3, y + Math.sin(a) * r * .3], [x + Math.cos(a) * r, y + Math.sin(a) * r], [amount[0] / 5, amount[1] / 5], width * (.5 + Math.random() * .4), force); }
      this.ink([x, y], [x + .1, y], amount, width * .8);
    },
    pause(on: boolean) { paused = on; if (!on) wake(); },
    resize() { size(); life?.resize(); count = 0; tools?.hang(scene, trip); wake(); },
    destroy() { alive = false; cancelAnimationFrame(frame); gl.getExtension('WEBGL_lose_context')?.loseContext(); }
  };
}

type Look = { time: number; night: number; look: { x: number; y: number }; scroll: number; gust: number; grow: number; wet: number; seal: Rgb; scene: Scene };
function build(gl: WebGL2RenderingContext) {
  const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
  const make = (fragment: string) => { const tool = program(gl, QUAD, fragment), shape = gl.createVertexArray()!; gl.bindVertexArray(shape); feed(gl, quad, 2, [[tool.slot('q'), 2, 0]]); return { ...tool, use(values: Parameters<typeof tool.use>[0]) { tool.use(values); gl.bindVertexArray(shape); } }; };
  const draw = (target: WebGLFramebuffer | null, w: number, h: number) => { gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, w, h); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
  const texture = (wrap: number) => { const id = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, id); for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(gl.TEXTURE_2D, key, value); return id; };
  gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);

  // 雜訊只算這一次
  const grain = texture(gl.REPEAT), side = 512;
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, side, side, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const target = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, grain, 0);
  make(GRAIN).use({}); draw(target, side, side);
  gl.bindTexture(gl.TEXTURE_2D, grain); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);

  const peaks = texture(gl.REPEAT), plant = texture(gl.CLAMP_TO_EDGE), scenery = make(SCENE);
  const fluid = createFluid(gl, make, draw, grain, innerWidth / innerHeight);
  const bind = (name: string, unit: number, id: WebGLTexture) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, id); scenery.texture(name, unit); };
  return {
    fluid,
    /** 換上這一頁的山勢與花木。 */
    hang(scene: Scene, seed: number) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, peaks); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, WIDE, RIDGES, 0, gl.RED, gl.FLOAT, peaksOf(scene, seed));
      const w = innerWidth, h = innerHeight, sharp = Math.min(1.4, devicePixelRatio || 1, 1700 / Math.max(w, h)), [paper, pen] = canvasOf(w * sharp, h * sharp);
      pen.scale(sharp, sharp);
      PLANTS[scene.plant](pen, w, h, Math.min(w, h * .75) / 38 + 3.2);
      // 從上面垂下來的花木，手機上會跑到文字後面，往下就淡一點
      if (scene.plant === 'plum' || scene.plant === 'pine') { const fade = pen.createLinearGradient(0, h * .1, 0, h * .24), low = w < h ? .42 : .78; fade.addColorStop(0, '#000'); fade.addColorStop(1, `rgba(0,0,0,${low})`); pen.globalCompositeOperation = 'destination-in'; pen.globalAlpha = 1; pen.fillStyle = fade; pen.fillRect(0, 0, w, h); }
      gl.bindTexture(gl.TEXTURE_2D, plant); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paper);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      paper.width = 1;
    },
    show({ time, night, look, scroll, gust, grow, wet, seal, scene }: Look) {
      const { drawingBufferWidth: w, drawingBufferHeight: h } = gl, aspect = w / h, values: Record<string, number | readonly number[]> = {};
      for (let i = 0; i < RIDGES; i += 1) { const r = scene.ridges[i]; values[`ridge[${i}]`] = r ? [r.base - r.high * .4, r.high, i * .27, r.speed] : [0, 0, 0, 0]; values[`tone[${i}]`] = r ? [r.ink, r.fade, r.blue, 0] : [0, 0, 0, 0]; }
      const [x, y, size] = scene.sun || [0, 0, 1];
      scenery.use({ ...values, aspect, time, night, scroll, gust, grow, wet, seal, look: [look.x, look.y], root: scene.root, sway: scene.sway, water: scene.water || 0, sunny: scene.sun ? 1 : 0, sun: [x, y, size * Math.min(1.5, Math.max(1, aspect * 1.4))] });
      bind('grain', 0, grain); bind('peaks', 1, peaks); bind('plant', 2, plant); if (fluid) bind('ink', 3, fluid.ink());
      draw(null, w, h);
    }
  };
}

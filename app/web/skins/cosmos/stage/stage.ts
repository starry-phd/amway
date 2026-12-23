import { calm, prefs } from '../../kit/prefs';
import { trio, type Rgb } from './colors';
import { feed, program } from '../../kit/gl';
import { BODY_F, BODY_V, GEM_F, GEM_V, PASTE, QUAD, SKY, STAR_F, STAR_V } from './shaders';

/** 每一區的天體：種類、位置（畫面中心為 0、上緣為 1）、大小、星雲的樣子。 */
type Sector = { kind: 0 | 1 | 2 | 3; x: number; y: number; size: number; seed: number };
export const SECTORS = {
  home: { kind: 0, x: .74, y: .70, size: .30, seed: .2 }, track: { kind: 2, x: .1, y: .42, size: .62, seed: 1.1 }, rankings: { kind: 1, x: .78, y: .58, size: .36, seed: 2.3 },
  people: { kind: 0, x: -.8, y: .5, size: .26, seed: 3.1 }, me: { kind: 3, x: .66, y: .82, size: .24, seed: 4.2 }, quiet: { kind: 2, x: .9, y: .8, size: .4, seed: 5.4 }
} as const satisfies Record<string, Sector>;
export type SectorName = keyof typeof SECTORS;

const STARS = 760, GEMS = 9;
const WARP_MS = 900;
/** 多久沒人碰就放慢、再久一點就停住，省電。 */
const DROWSY = 25_000, ASLEEP = 90_000;

export type Stage = ReturnType<typeof createStage>;

/** 背景的銀河。看不到、沒人在用、視窗蓋住時會自己放慢或停下；手機跑不動會自己降畫質。 */
export function createStage(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  let draw: ReturnType<typeof build> | null = null;
  let colors = trio('#c13f6f'), day = 0, dayNow = 0;
  let sector: Sector = SECTORS.home, coming: Sector | null = null;
  let look = { x: 0, y: 0 }, lookNow = { x: 0, y: 0 }, scroll = 0, scrollNow = 0;
  let warpAt = -1e9, travel = 0, seed: number = sector.seed;
  let detail = Math.min(1.5, devicePixelRatio || 1), slow = 0, plain = false;
  let frame = 0, last = 0, clock = 0, count = 0, touched = performance.now(), paused = false, alive = true;

  const size = () => { canvas.width = Math.max(1, Math.round(innerWidth * detail)); canvas.height = Math.max(1, Math.round(innerHeight * detail)); };
  const start = () => { try { size(); draw = build(gl); } catch (error) { console.warn('stage off', error); alive = false; canvas.remove(); } };

  function loop(now: number) {
    frame = 0;
    if (!alive || paused || !draw) return;
    const lite = prefs.get().motion === 'lite', still = calm(), idle = now - touched, warping = now - warpAt < WARP_MS;
    const full = !still && !lite && idle < DROWSY;
    const gap = still ? 1e9 : warping ? 0 : idle > ASLEEP ? 1e9 : full ? 11 : 60; // 120Hz 的手機也只畫 60 張，省電
    if (gap < 1e9) frame = requestAnimationFrame(loop);
    const delta = now - last;
    if (delta < gap && count) return;
    last = now;
    const step = Math.min(.05, delta / 1000);
    clock += step; count += 1;
    // 連續太慢就降畫質：先降解析度，再拿掉水晶
    if (!warping && full && delta < 200) { slow = slow * .95 + delta * .05; if (count > 50 && slow > 27) { if (detail > .7) { detail = Math.max(.7, detail * .75); size(); } else plain = true; slow = 16; count = 1; } }
    const phase = Math.min(1, Math.max(0, (now - warpAt) / WARP_MS)), rush = warping ? Math.sin(phase * Math.PI) ** 1.5 : 0;
    if (coming && phase > .45) { sector = coming; coming = null; }
    const ease = 1 - .002 ** step;
    lookNow.x += (look.x - lookNow.x) * ease; lookNow.y += (look.y - lookNow.y) * ease; scrollNow += (scroll - scrollNow) * ease; seed += (sector.seed - seed) * ease * .6; dayNow += (day - dayNow) * Math.min(1, ease * 1.2);
    if (still) { lookNow = { x: 0, y: 0 }; scrollNow = scroll; seed = sector.seed; dayNow = day; }
    travel += step * .008 + rush * step * .55 + (scroll - scrollNow) * step * .02;
    // 離開的天體往鏡頭衝過去，新的從遠方飛進來
    const grow = !warping ? 1 : phase < .45 ? 1 + (phase / .45) ** 3 * 5 : ((phase - .45) / .55) ** .6;
    const show = !warping ? 1 : phase < .45 ? 1 - (phase / .45) ** 2 : (phase - .45) / .55;
    draw({ time: clock, day: dayNow, seed, colors, rush, travel, cam: [lookNow.x * .5, lookNow.y * .5 - scrollNow * .35], sector, grow, show, gems: !plain && !lite, sky: count % (lite ? 6 : 3) === 1 || warping });
  }
  const wake = () => { touched = performance.now(); if (!frame && alive && !paused) { last = performance.now() - 16; frame = requestAnimationFrame(loop); } };

  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); draw = null; });
  canvas.addEventListener('webglcontextrestored', () => { start(); wake(); });
  start();
  wake();
  return {
    wake,
    /** 主題色與深淺。 */
    theme(hex: string, light: boolean) { colors = trio(hex); day = light ? 1 : 0; count = 0; wake(); },
    look(x: number, y: number) { look = { x, y }; wake(); },
    scroll(screens: number) { scroll = Math.min(2.4, screens); wake(); },
    /** 曲速飛到另一區。 */
    warp(name: SectorName) { coming = SECTORS[name]; warpAt = calm() ? -1e9 : performance.now(); if (calm()) sector = coming; wake(); },
    jump(name: SectorName) { sector = SECTORS[name]; seed = sector.seed; wake(); },
    pause(value: boolean) { if (paused !== value) { paused = value; if (!value) wake(); } },
    resize() { if (alive) { size(); count = 0; wake(); } },
    destroy() { alive = false; cancelAnimationFrame(frame); gl.getExtension('WEBGL_lose_context')?.loseContext(); }
  };
}

type Frame = { time: number; day: number; seed: number; colors: [Rgb, Rgb, Rgb]; rush: number; travel: number; cam: [number, number]; sector: Sector; grow: number; show: number; gems: boolean; sky: boolean };

function build(gl: WebGL2RenderingContext) {
  const sky = program(gl, QUAD, SKY), paste = program(gl, QUAD, PASTE), star = program(gl, STAR_V, STAR_F), body = program(gl, BODY_V, BODY_F), gem = program(gl, GEM_V, GEM_F);
  const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
  const shape = (fill: () => void) => { const id = gl.createVertexArray(); gl.bindVertexArray(id); fill(); return id; };
  const flat = [sky, paste, body].map(item => shape(() => feed(gl, quad, 2, [[item.slot('q'), 2, 0]])));
  const random = (() => { let n = 7; return () => (n = n * 16807 % 2147483647) / 2147483647; })(); // 固定亂數，每次打開的星空都一樣
  const starData = new Float32Array(Array.from({ length: STARS }, () => [random() * 2 - 1, random() * 2 - 1, random(), .5 + random() ** 3 * 2.4, random(), random()]).flat());
  const starShape = shape(() => { feed(gl, quad, 2, [[star.slot('q'), 2, 0]]); feed(gl, starData, 6, [[star.slot('star'), 4, 0], [star.slot('trait'), 2, 4]], true); });
  // 八面體，每一面自己的法線，稜角才銳利
  const points: Rgb[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]];
  const faces = [[0, 1, 2], [1, 3, 2], [3, 4, 2], [4, 0, 2], [1, 0, 5], [3, 1, 5], [4, 3, 5], [0, 4, 5]];
  const solid = new Float32Array(faces.flatMap(face => { const middle = [0, 1, 2].map(axis => face.reduce((sum, i) => sum + points[i][axis], 0)); return face.flatMap(i => [...points[i], ...middle]); }));
  const gemData = new Float32Array(Array.from({ length: GEMS }, (_, i) => { const side = i % 2 ? 1 : -1; return [side * (.74 + random() * .5), .8 - i * .2 + random() * .1, 1.6 + random() * 2.6, .022 + random() * .04, random() - .5, random() - .3, random() - .5, .12 + random() * .3]; }).flat());
  const gemShape = shape(() => { feed(gl, solid, 6, [[gem.slot('at'), 3, 0], [gem.slot('face'), 3, 3]]); feed(gl, gemData, 8, [[gem.slot('spot'), 4, 0], [gem.slot('spin'), 4, 4]], true); });

  const texture = gl.createTexture(), target = gl.createFramebuffer();
  let wide = 0, tall = 0;
  const resize = (w: number, h: number) => {
    wide = w; tall = h;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT], [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  };
  gl.enable(gl.BLEND);
  gl.cullFace(gl.BACK);

  return ({ time, day, seed, colors: [a, b, c], rush, travel, cam, sector, grow, show, gems, sky: refresh }: Frame) => {
    const { width, height } = gl.canvas, aspect = width / height;
    const w = Math.max(48, Math.round(aspect < 1 ? 110 : 110 * aspect)), h = Math.round(w / aspect), fresh = w !== wide || h !== tall;
    if (fresh) resize(w, h);
    gl.disable(gl.BLEND);
    if (refresh || fresh) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, w, h);
      sky.use({ time, day, seed, aspect, look: cam, a, b, c }); gl.bindVertexArray(flat[0]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, width, height);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture);
    paste.use({ rush, day }); paste.texture('sky', 0); gl.bindVertexArray(flat[1]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    // 直式手機的天體靠中間一點，不然只看得到邊
    const reach = Math.min(1, Math.max(.42, aspect));
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    body.use({ place: [sector.x * reach - cam[0] * .25, sector.y - cam[1] * .55, sector.size * Math.min(1.15, Math.max(.62, aspect)) * grow], aspect, time, kind: sector.kind, day, show, a, b, c });
    gl.bindVertexArray(flat[2]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (day < .5) gl.blendFunc(gl.ONE, gl.ONE);
    star.use({ travel, rush: rush * 1.6, aspect, time, dot0: 1 / height, day, cam, a, c });
    gl.bindVertexArray(starShape); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, STARS);
    if (gems) {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.CULL_FACE);
      gem.use({ time, aspect, rush, cam, a, b, c, day, show: 1 }); gem.texture('sky', 0);
      gl.bindVertexArray(gemShape); gl.drawArraysInstanced(gl.TRIANGLES, 0, 24, GEMS);
      gl.disable(gl.CULL_FACE);
    }
    gl.bindVertexArray(null);
  };
}

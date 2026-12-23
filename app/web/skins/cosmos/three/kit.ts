import { Color, DataTexture, LinearFilter, PerspectiveCamera, RedFormat, RepeatWrapping, Scene, WebGLRenderer } from 'three';
import { prefs } from '../../kit/prefs';

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
/** 不管一秒幾張，都用同樣的速度靠近目標。 */
export const near = (speed: number, step: number) => 1 - Math.exp(-speed * step);
export const easeOut = (t: number) => 1 - (1 - t) ** 3;
export const easeInOut = (t: number) => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
export const back = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;

/** 一個 3D 場景：畫布大小、每一格更新、看不到就停、用完全部釋放。 */
export function createWorld(canvas: HTMLCanvasElement, fov = 40, distance = 12) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  const scene = new Scene(), camera = new PerspectiveCamera(fov, 1, .1, 60);
  camera.position.z = distance;
  /** 正中央那一層看得到的寬高。 */
  const view = { w: 1, h: 1 };
  let sharp = Math.min(prefs.get().motion === 'lite' ? 1 : 2, devicePixelRatio || 1), frame = 0, last = 0, slow = 0, time = 0;
  const updates: ((step: number, time: number) => void)[] = [], fits: (() => void)[] = [];
  const fit = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setPixelRatio(sharp);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    view.h = 2 * distance * Math.tan(fov * Math.PI / 360); view.w = view.h * camera.aspect;
    fits.forEach(run => run());
  };
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    const delta = now - last;
    last = now;
    // 跑不動就降解析度，寧可糊一點也要順
    slow = slow * .92 + Math.min(100, delta) * .08;
    if (slow > 30 && sharp > .8 && time > 1) { sharp = Math.max(.75, sharp * .75); slow = 16; fit(); }
    const step = Math.min(.05, delta / 1000);
    time += step;
    updates.forEach(run => run(step, time));
    renderer.render(scene, camera);
  };
  const resume = () => { cancelAnimationFrame(frame); if (!document.hidden) { last = performance.now(); frame = requestAnimationFrame(loop); } };
  const size = new ResizeObserver(fit);
  document.addEventListener('visibilitychange', resume);
  return {
    renderer, scene, camera, view,
    onUpdate(run: (step: number, time: number) => void) { updates.push(run); },
    onFit(run: () => void) { fits.push(run); },
    start() { size.observe(canvas); fit(); resume(); },
    destroy() {
      cancelAnimationFrame(frame); size.disconnect(); document.removeEventListener('visibilitychange', resume);
      scene.traverse(item => {
        const { geometry, material } = item as any;
        geometry?.dispose();
        for (const one of [material].flat().filter(Boolean)) { for (const value of [...Object.values(one), ...Object.values(one.uniforms || {}).map((uniform: any) => uniform.value)] as any[]) if (value?.isTexture) value.dispose(); one.dispose(); }
      });
      renderer.dispose(); renderer.forceContextLoss();
    }
  };
}
export type World = ReturnType<typeof createWorld>;

/** 可以無縫拼接的雜訊圖：雲、光束都從這裡取樣，比每個點現算便宜很多。 */
export function noiseTexture(size = 128): DataTexture {
  const data = new Uint8Array(size * size), layers = [8, 16, 32, 64].map(cells => ({ cells, grid: Float32Array.from({ length: cells * cells }, Math.random) }));
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    let sum = 0, weight = .5;
    for (const { cells, grid } of layers) {
      const u = x / size * cells, v = y / size * cells, i = Math.floor(u), j = Math.floor(v), s = smooth(u - i), t = smooth(v - j);
      const at = (a: number, b: number) => grid[(b % cells) * cells + a % cells];
      sum += weight * lerp(lerp(at(i, j), at(i + 1, j), s), lerp(at(i, j + 1), at(i + 1, j + 1), s), t);
      weight /= 2;
    }
    data[y * size + x] = sum / .9375 * 255;
  }
  const texture = new DataTexture(data, size, size, RedFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping; texture.magFilter = texture.minFilter = LinearFilter; texture.needsUpdate = true;
  return texture;
}

/** 主題色。照螢幕上看到的顏色存，不轉成線性。 */
export const screenColor = (css: string) => { const color = new Color(); color.setStyle(css, ''); return color; };
export const brandColor = () => screenColor(getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#c13f6f');

export const loadImage = (src: string) => new Promise<HTMLImageElement | null>(resolve => {
  if (!src) return resolve(null);
  const image = new Image();
  if (new URL(src, location.href).origin !== location.origin) image.crossOrigin = 'anonymous';
  image.onload = () => resolve(image);
  image.onerror = () => resolve(null);
  image.src = src;
});

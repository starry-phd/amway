import type { program } from '../../kit/gl';
import { ADVECT, DIVERGE, EVEN, PRESS, SPLAT } from './shaders';

type Program = ReturnType<typeof program>;
type Pool = { texture: WebGLTexture; target: WebGLFramebuffer; w: number; h: number };

/**
 * 在水裡暈開的墨：真的算水怎麼流（速度 → 不可壓縮 → 帶著墨走）。速度算得很粗、墨細一點，手機也跑得動。
 * 做不到（裝置不能畫在浮點貼圖上）就回傳 null，舞台照常，只是手指不會有墨。
 */
export function createFluid(gl: WebGL2RenderingContext, make: (fragment: string) => Program, draw: (target: WebGLFramebuffer | null, w: number, h: number) => void, grain: WebGLTexture, aspect: number) {
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;
  const pool = (short: number): Pool => {
    const w = Math.round(aspect > 1 ? short * aspect : short), h = Math.round(aspect > 1 ? short : short / aspect), texture = gl.createTexture()!, target = gl.createFramebuffer()!;
    gl.bindTexture(gl.TEXTURE_2D, texture); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { texture, target, w, h };
  };
  const flow = [pool(84), pool(84)], ink = [pool(420), pool(420)], press = [pool(84), pool(84)], spread = pool(84);
  gl.bindFramebuffer(gl.FRAMEBUFFER, flow[0].target);
  const good = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const all = [...flow, ...ink, ...press, spread];
  const destroy = () => all.forEach(item => { gl.deleteTexture(item.texture); gl.deleteFramebuffer(item.target); });
  if (!good) { destroy(); return null; }
  const splat = make(SPLAT), advect = make(ADVECT), diverge = make(DIVERGE), pressure = make(PRESS), even = make(EVEN);
  const bind = (tool: Program, name: string, unit: number, texture: WebGLTexture) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texture); tool.texture(name, unit); };
  const into = (pair: Pool[]) => { draw(pair[1].target, pair[1].w, pair[1].h); pair.reverse(); };
  const dot0 = [1 / flow[0].w, 1 / flow[0].h] as const;
  return {
    ink: () => ink[0].texture,
    /** 沿著一段路加墨、推水。座標 0–1，左下是原點。 */
    paint(from: readonly [number, number], to: readonly [number, number], push: readonly [number, number], amount: readonly [black: number, seal: number], size: number) {
      if (push[0] || push[1]) { splat.use({ from, to, value: [push[0], push[1], 0], size: size * 1.6 + .0006, aspect, ragged: 0 }); bind(splat, 'tex', 0, flow[0].texture); bind(splat, 'grain', 1, grain); into(flow); }
      splat.use({ from, to, value: [amount[0], amount[1], 0], size, aspect, ragged: 1 }); bind(splat, 'tex', 0, ink[0].texture); bind(splat, 'grain', 1, grain); into(ink);
    },
    step(step: number, time: number) {
      advect.use({ step, keep: Math.exp(-step * 2.3), less: 0, aspect, kick: 0, time }); bind(advect, 'tex', 0, flow[0].texture); bind(advect, 'flow', 1, flow[0].texture); bind(advect, 'grain', 2, grain);
      advect.use({ kick: 3.4 }); into(flow);
      diverge.use({ dot0 }); bind(diverge, 'flow', 0, flow[0].texture); draw(spread.target, spread.w, spread.h);
      for (let i = 0; i < 9; i += 1) { pressure.use({ dot0 }); bind(pressure, 'tex', 0, press[0].texture); bind(pressure, 'spread', 1, spread.texture); into(press); }
      even.use({ dot0 }); bind(even, 'tex', 0, press[0].texture); bind(even, 'flow', 1, flow[0].texture); into(flow);
      advect.use({ step, keep: Math.exp(-step * .55), less: step * .02, aspect, kick: 0, time }); bind(advect, 'tex', 0, ink[0].texture); bind(advect, 'flow', 1, flow[0].texture); bind(advect, 'grain', 2, grain); into(ink);
    },
    destroy
  };
}

import { canvasOf, dice } from '../../skins/kit/brush';
import { EYE, girth, head as inkHead, JOINTS, leg as inkLeg, LEGS, NECK, NIGHT, NOSE, type Sprite } from '../../skins/kit/dragon';
import { clamp, ease, lerp, make, NAME, sharpness, sheet, steer, TAU, trail, type Head, type Scene, type Spot, type Trail } from './common';
import { play } from './sounds';

/** 三、星塵化龍：名字是幾千顆星星排的。一點，星星散開、變成龍飛出去；飛夠了再排回名字。 */
const COUNT = 9000, VERT = 'attribute vec2 at;attribute vec4 tint;attribute vec2 more;uniform vec2 view;uniform float sharp,time;varying vec4 c;void main(){gl_Position=vec4(at/view*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);float blink=.72+.28*sin(time*(1.5+more.y*4.)+more.y*40.);gl_PointSize=more.x*sharp*(.85+.15*blink);c=vec4(tint.rgb,tint.a*blink);}', FRAG = 'precision mediump float;varying vec4 c;void main(){float r=length(gl_PointCoord-.5)*2.;float a=smoothstep(.42,.12,r)+.34*exp(-r*r*4.)*(1.-r);if(a<=0.||r>1.)discard;gl_FragColor=vec4(mix(c.rgb,vec3(1.),smoothstep(.34,.0,r)*.55)*a*c.a,0.);}';
const TONES = [[255, 226, 150], [255, 170, 120], [255, 120, 168], [186, 134, 255], [96, 170, 255], [120, 240, 255]].map(c => c.map(v => v / 255));
const tone = (t: number) => { const x = clamp(t) * (TONES.length - 1.001), i = Math.floor(x), f = x - i; return TONES[i].map((v, k) => lerp(v, TONES[i + 1][k], f)); };

/** 從畫好的圖上挑亮的點，星星就站在那些點上。 */
function pickFrom({ image, x, y, unit }: Sprite, count: number, roll: () => number) { const w = image.width, h = image.height, d = image.getContext('2d')!.getImageData(0, 0, w, h).data, spots: [number, number, number][] = []; let tries = 0; while (spots.length < count && (tries += 1) < 400000) { const px = Math.floor(roll() * w), py = Math.floor(roll() * h), i = (py * w + px) * 4, light = d[i + 3] / 255 * (d[i] * .5 + d[i + 1] * .4 + d[i + 2] * .1) / 255; if (light > .42 && roll() < light) spots.push([(px - x) / unit, (py - y) / unit, light]); } return spots; }

export default function dust(box: HTMLElement): Scene {
  const sky = sheet(box), name = make('div', 'credit-name', NAME), canvas = make('canvas', 'credit-fill'); box.append(name, canvas);
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false }), roll = dice(11);
  if (!gl) throw new Error('這台裝置沒有 WebGL');
  const program = gl.createProgram(); for (const [type, code] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(program, s); } gl.linkProgram(program); gl.useProgram(program);
  const at = new Float32Array(COUNT * 2), tint = new Float32Array(COUNT * 4), more = new Float32Array(COUNT * 2), goal = new Float32Array(COUNT * 2), text = new Float32Array(COUNT * 2), speed = new Float32Array(COUNT * 2), late = new Float32Array(COUNT), body = new Float32Array(COUNT * 4), warm = new Float32Array(COUNT * 3), cool = new Float32Array(COUNT * 3);
  const bind = (field: string, data: Float32Array<ArrayBuffer>, size: number) => { const b = gl.createBuffer(), l = gl.getAttribLocation(program, field); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0); return () => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data); }; };
  // 每顆星在龍身上的位置：[種類, 第幾節, 橫向, 前後]
  const HEAD = 0, BODY = 1, LEG = 2, TAIL = 3, BEARD = 4, skull = pickFrom(inkHead(NIGHT), 1750, roll), claw = pickFrom(inkLeg(NIGHT), 260, roll); let n = 0;
  const put = (kind: number, a: number, b: number, c: number, along: number, big = 1) => { if (n >= COUNT) return; body.set([kind, a, b, c], n * 4); const t = kind === HEAD ? tone(.02 + Math.random() * .16) : tone(.1 + along * .9); warm.set(t, n * 3); more[n * 2] = (2.6 + roll() ** 5 * 7) * big; more[n * 2 + 1] = roll(); late[n] = along * .9 + roll() * .35; n += 1; };
  for (const [x, y, l] of skull) put(HEAD, x, y, l, 0, 1.05);
  for (let i = 0; i < 46; i += 1) { const a = i / 46 * TAU; put(HEAD, EYE.x - NECK.x + Math.cos(a) * 5 * roll(), EYE.y - NECK.y + Math.sin(a) * 5 * roll(), 2, 0, 1.6); }
  for (const [k] of LEGS.entries()) for (const [x, y] of claw) put(LEG, k, x, y, LEGS[k][0], .9);
  for (const side of [-1, 1]) for (let i = 0; i < 70; i += 1) put(BEARD, side, i / 70, 0, 0, .8);
  for (let i = 0; i < 330; i += 1) put(TAIL, roll() - .5, roll() ** .7, roll(), 1);
  for (let row = 2; row < 74; row += 3) for (let i = 0; i < 24; i += 1) { const t = i / 24; put(BODY, row - t * 3.4, -.98 - Math.sin(t * 2.2) * .62 - roll() * .06, 0, row / 78, .8); }
  while (n < COUNT) { const r = Math.floor(roll() * 156), c = Math.floor(roll() * 5) - 2, a = (roll() - .5) * 3, across = c * .42 + (r % 2 ? .21 : 0) + Math.sin(a) * .2; if (Math.abs(across) > 1) continue; const edge = roll() < .16; put(BODY, 1 + r * .49 - Math.cos(a) * .62, edge ? (roll() < .5 ? -1 : 1) * (.95 + roll() * .05) : Math.sin(across * 1.57), 0, r / 156, edge ? .9 : 1); }
  let w = 1, h = 1, size = 34, time = 0, since = 0, mode: 'name' | 'dragon' = 'name', head: Head, path: Trail, touch: Spot & { near: number } | null = null, word: Spot & { w: number; h: number };
  const loadTint = bind('tint', tint, 4), loadAt = bind('at', at, 2); bind('more', more, 2); const u = (f: string) => gl.getUniformLocation(program, f);
  function layout() {
    const big = name.querySelector('b')!, b = big.getBoundingClientRect(), o = box.getBoundingClientRect(), font = getComputedStyle(big); word = { x: b.x - o.x, y: b.y - o.y, w: b.width, h: b.height };
    const [image, pen] = canvasOf(word.w, word.h); pen.font = `${font.fontSize} ${font.fontFamily}`; pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.fillText('杜杜龍', word.w / 2, word.h * .53); const d = pen.getImageData(0, 0, image.width, image.height).data, spots: [number, number][] = []; for (let y = 0; y < image.height; y += 1) for (let x = 0; x < image.width; x += 1) if (d[(y * image.width + x) * 4 + 3] > 120) spots.push([x, y]);
    const mix = Array.from({ length: COUNT }, (_, i) => i).sort(() => roll() - .5); mix.forEach((i, k) => { const [x, y] = spots[Math.floor(k / COUNT * spots.length)] ?? [0, 0], far = roll() < .07 ? 26 : 1.1; text[i * 2] = word.x + x + (roll() - .5) * far; text[i * 2 + 1] = word.y + y + (roll() - .5) * far; const t = tone(.02 + x / word.w * .9 + (roll() - .5) * .1); cool.set(t.map(v => lerp(v, 1, .25)), i * 3); });
  }
  const scatter = (force: number, x: number, y: number) => { for (let i = 0; i < COUNT; i += 1) { const dx = at[i * 2] - x, dy = at[i * 2 + 1] - y, d = Math.hypot(dx, dy) + 20, f = force * (.3 + Math.random()) * 90 / d; speed[i * 2] += dx / d * f - dy / d * f * .7; speed[i * 2 + 1] += dy / d * f + dx / d * f * .7; } };
  const turn = (to: 'name' | 'dragon') => { mode = to; since = 0; if (to === 'dragon') { const x = word.x + word.w * .5, y = word.y + word.h * .5; head = { x, y, a: -.7, near: 1, up: 1, z: 1 }; path = trail(size, head); path.fill(Array.from({ length: 60 }, (_, i) => ({ x: x - i * size * .28 + Math.sin(i * .3) * size * .4, y: y + Math.sin(i * .22) * size * 1.6, near: 1, z: 1 }))); scatter(420, x, y); } };
  return {
    size(W, H) {
      w = W; h = H; sky.fit(w, h); const sharp = sharpness(); canvas.width = w * sharp; canvas.height = h * sharp; gl.viewport(0, 0, canvas.width, canvas.height); gl.uniform2f(u('view'), w, h); gl.uniform1f(u('sharp'), sharp); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); size = clamp(Math.min(w, h) * .124, 40, 66);
      const pen = sky.pen, g = pen.createRadialGradient(w * .5, h * .5, 0, w * .5, h * .5, Math.max(w, h) * .7); g.addColorStop(0, '#22306e'); g.addColorStop(.45, '#101a45'); g.addColorStop(1, '#060a20'); pen.fillStyle = g; pen.fillRect(0, 0, w, h); const r = dice(4); for (let i = 0; i < w * h / 1500; i += 1) { pen.globalAlpha = .25 + r() * .75; pen.fillStyle = r() > .8 ? '#ffd9a8' : '#dfe8ff'; const s = .5 + r() ** 6 * 1.7; pen.beginPath(); pen.arc(r() * w, r() * h, s, 0, 7); pen.fill(); } pen.globalAlpha = 1;
      const first = !word; layout(); if (first) { for (let i = 0; i < COUNT; i += 1) { at[i * 2] = Math.random() * w; at[i * 2 + 1] = Math.random() * h; } }
    },
    frame(step) {
      time += step; since += step;
      if (mode === 'name' && since > 5 && !touch) turn('dragon'); else if (mode === 'dragon' && since > 11 && !touch) { turn('name'); }
      if (mode === 'dragon') {
        const t = since; steer(head, touch ?? { x: w * (.5 + (w < h ? .2 : .37) * Math.sin(t * 1.2 + .4)), y: h * (.47 + .3 * Math.sin(t * 1.9 - .5)), near: 1 + .22 * Math.sin(t * 1.6) }, step, Math.min(w * (w < h ? .8 : 1.05), h * .8, 640) * ease(clamp(t * .9 + .15)), touch || w < h ? 5 : 3.9); path.go(head); const joints = path.joints(head, time, .14);
        const frames = joints.map((j, i) => { const a = joints[Math.max(0, i - 1)], b = joints[Math.min(JOINTS - 1, i + 1)], angle = Math.atan2(a.y - b.y, a.x - b.x); return { x: j.x, y: j.y, c: Math.cos(angle), s: Math.sin(angle), w: size * girth(i / (JOINTS - 1)) * j.near / 2, near: j.near }; });
        const ups = frames.map((_, i) => { let sum = 0, k = 0; for (let q = Math.max(0, i - 6); q <= Math.min(JOINTS - 1, i + 6); q += 1) { sum += clamp(frames[q].c * 1.8, -1, 1); k += 1; } return sum / k; });
        const hc = Math.cos(head.a), hs = Math.sin(head.a), unit = size / 53 * head.near, nose = { x: head.x + (NOSE.x - 6 - NECK.x) * unit * hc - (NOSE.y - NECK.y) * unit * head.up * hs, y: head.y + (NOSE.x - 6 - NECK.x) * unit * hs + (NOSE.y - NECK.y) * unit * head.up * hc };
        for (let i = 0; i < COUNT; i += 1) {
          const k = i * 4, kind = body[k], a = body[k + 1], b = body[k + 2], c = body[k + 3]; let x: number, y: number;
          if (kind === HEAD) { const dx = a * unit, dy = b * unit * head.up; x = head.x + dx * hc - dy * hs; y = head.y + dx * hs + dy * hc; }
          else if (kind === BODY) { const q = clamp(a, 0, JOINTS - 1.01), j = Math.floor(q), f = q - j, A = frames[j], B = frames[j + 1], off = b * lerp(A.w, B.w, f) * (ups[j] || .01); x = lerp(A.x, B.x, f) - A.s * off; y = lerp(A.y, B.y, f) + A.c * off; }
          else if (kind === LEG) { const [where, side] = LEGS[a], F = frames[Math.round(where * (JOINTS - 1))], up = Math.sign(ups[Math.round(where * (JOINTS - 1))] || 1), swing = .1 + Math.sin(time * 2.4 + where * 20) * .22 - (side ? 0 : .3), s2 = F.w * 2 / 56, dx = (b * Math.cos(swing) - c * Math.sin(swing)) * s2, dy = (b * Math.sin(swing) + c * Math.cos(swing) + 10) * s2 * up; x = F.x + dx * F.c - dy * F.s; y = F.y + dx * F.s + dy * F.c; }
          else if (kind === TAIL) { const F = frames[JOINTS - 1], angle = Math.atan2(F.s, F.c) + Math.PI + a * 1.5 + Math.sin(time * 3 + c * 6) * .12, l = size * (1 + c * .9) * b; x = F.x + Math.cos(angle) * l; y = F.y + Math.sin(angle) * l; }
          else { const l = b * size * 2.6, wave = Math.sin(time * 2.6 - b * 6 + a) * size * .34 * b, out = Math.sin(Math.min(1, b * 3) * 1.57) * size * .5 * a * head.up; x = nose.x + (b < .16 ? b * size : .16 * size) - l * hc - hs * (wave + out); y = nose.y - l * hs + hc * (wave + out); }
          goal[i * 2] = x; goal[i * 2 + 1] = y;
        }
      }
      const press = mode === 'name' ? touch : null, R = size * 3.1;
      for (let i = 0; i < COUNT; i += 1) {
        const p = i * 2, go = ease(clamp((since - late[i] * (mode === 'dragon' ? .8 : .7)) * 1.25)), dragon = mode === 'dragon', tx = dragon ? goal[p] : text[p], ty = dragon ? goal[p + 1] : text[p + 1], pull = 1 - (dragon ? 1e-11 : .0012) ** (step * go);
        if (press) { const dx = at[p] - press.x, dy = at[p + 1] - press.y, d = Math.hypot(dx, dy) || 1; if (d < R) { const f = (1 - d / R) * 2600 * step; speed[p] += dx / d * f - dy / d * f * .8; speed[p + 1] += dy / d * f + dx / d * f * .8; } }
        const drag = .02 ** step; speed[p] *= drag; speed[p + 1] *= drag; const loose = 1 - go * (dragon ? 1 : 0); at[p] += (tx - at[p]) * pull + speed[p] * step * (press ? 1 : loose || .0); at[p + 1] += (ty - at[p + 1]) * pull + speed[p + 1] * step * (press ? 1 : loose || .0);
        const s = i * 3, f = dragon ? go : 1 - go; tint[i * 4] = lerp(cool[s], warm[s], f); tint[i * 4 + 1] = lerp(cool[s + 1], warm[s + 1], f); tint[i * 4 + 2] = lerp(cool[s + 2], warm[s + 2], f); tint[i * 4 + 3] = .92;
      }
      name.classList.toggle('credit-gone', mode === 'dragon'); loadAt(); loadTint(); gl.uniform1f(u('time'), time); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.POINTS, 0, COUNT);
    },
    down(x, y) { touch = { x, y, near: 1.1 }; if (mode === 'name') play.tap(); }, move(x, y, on) { if (on && touch) { touch.x = x; touch.y = y; } },
    up(_x, _y, tap) { if (!touch) return; touch = null; if (tap) { play.dust(); if (mode === 'name') { play.whoosh(); turn('dragon'); } else { turn('name'); } } else since = Math.min(since, 2.5); }, end() { gl.getExtension('WEBGL_lose_context')?.loseContext(); }
  };
}

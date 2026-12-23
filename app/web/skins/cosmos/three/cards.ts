import { CanvasTexture, Color, DoubleSide, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, Shape, ExtrudeGeometry, type Texture } from 'three';
import { minutesLabel } from '../../../../shared/time';
import type { Track } from '../../../../shared/types';
import { badgeUrl } from '../../../features/speakers/RankBadge';
import { gemOf, type Gem } from '../../kit/gems';
import { loadImage } from './kit';

export const CARD_H = 1.5;
const RADIUS = .085, THICK = .022;
const FONT = '"PingFang TC", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif';

/** 混色：t 是第一個顏色的比例。舊 iPhone 的畫布看不懂 color-mix，寫了會整張畫不出來。 */
const mix = (one: string, two: string, t: number) => { const [a, b] = [one, two].map(hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))); return `#${a.map((value, i) => Math.round(value * t + b[i] * (1 - t)).toString(16).padStart(2, '0')).join('')}`; };
const paper = (w: number, h: number) => { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; return [canvas, canvas.getContext('2d')!] as const; };
export function toTexture(canvas: HTMLCanvasElement, sharp = 8) {
  const texture = new CanvasTexture(canvas);
  texture.anisotropy = sharp; texture.minFilter = LinearMipmapLinearFilter; texture.magFilter = LinearFilter;
  return texture;
}
const star = (pen: CanvasRenderingContext2D, x: number, y: number, r: number, points = 4, inner = .28) => {
  pen.beginPath();
  for (let i = 0; i < points * 2; i += 1) { const a = i * Math.PI / points - Math.PI / 2, d = i % 2 ? r * inner : r; pen.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
  pen.closePath(); pen.fill();
};

/** 卡背：夜空、金線星盤、八芒星。 */
export function paintBack(brand: string): HTMLCanvasElement {
  const [canvas, pen] = paper(512, 768), gold = pen.createLinearGradient(0, 0, 512, 768);
  [['0', '#fff3c4'], ['.3', '#f2bd4b'], ['.5', '#fff6d6'], ['.7', '#d9962a'], ['1', '#ffe9a6']].forEach(([at, color]) => gold.addColorStop(Number(at), color));
  const night = pen.createRadialGradient(256, 384, 20, 256, 384, 480);
  night.addColorStop(0, mix(brand, '#5a37ff', .7)); night.addColorStop(.45, '#1c1a5a'); night.addColorStop(1, '#080a26');
  pen.fillStyle = night; pen.fillRect(0, 0, 512, 768);
  pen.fillStyle = '#fff';
  for (let i = 0; i < 90; i += 1) { pen.globalAlpha = .2 + (i * 37 % 10) / 14; star(pen, (i * 193) % 512, (i * 331) % 768, 1.5 + i % 5); }
  pen.globalAlpha = 1; pen.strokeStyle = gold; pen.fillStyle = gold;
  pen.lineWidth = 12; pen.beginPath(); pen.roundRect(16, 16, 480, 736, 34); pen.stroke();
  pen.lineWidth = 2.5; pen.beginPath(); pen.roundRect(34, 34, 444, 700, 24); pen.stroke();
  for (const [r, width] of [[178, 3], [166, 1.5], [118, 2], [58, 2]]) { pen.lineWidth = width; pen.beginPath(); pen.arc(256, 384, r, 0, 7); pen.stroke(); }
  for (let i = 0; i < 48; i += 1) { const a = i * Math.PI / 24, from = i % 4 ? 170 : 158; pen.lineWidth = i % 4 ? 1.5 : 4; pen.beginPath(); pen.moveTo(256 + Math.cos(a) * from, 384 + Math.sin(a) * from); pen.lineTo(256 + Math.cos(a) * 178, 384 + Math.sin(a) * 178); pen.stroke(); }
  star(pen, 256, 384, 150, 8, .42);
  pen.fillStyle = '#17144a'; star(pen, 256, 384, 118, 8, .42);
  pen.fillStyle = gold; star(pen, 256, 384, 86, 4, .22);
  for (const [x, y] of [[72, 72], [440, 72], [72, 696], [440, 696]]) star(pen, x, y, 24);
  pen.font = `800 34px ${FONT}`; pen.textAlign = 'center'; pen.letterSpacing = '14px';
  pen.fillText('繁星回聲', 263, 642);
  pen.save(); pen.translate(512, 768); pen.rotate(Math.PI); pen.fillText('繁星回聲', 263, 642); pen.restore();
  return canvas;
}

function cover(pen: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / image.width, h / image.height), sw = w / scale, sh = h / scale;
  pen.drawImage(image, (image.width - sw) / 2, (image.height - sh) * .3, sw, sh, x, y, w, h);
}
function lines(pen: CanvasRenderingContext2D, text: string, width: number, most: number): string[] {
  const out = [''];
  for (const letter of text) { if (pen.measureText(out.at(-1)! + letter).width > width) out.push(''); out[out.length - 1] += letter; }
  if (out.length > most) { out.length = most; out[most - 1] = `${out[most - 1].slice(0, -1)}…`; }
  return out;
}

/** 卡面：寶石色邊框、講師照片、獎章、名字、講題。第二張是反光的地方（愈白愈亮）。 */
export async function paintFront(track: Track, full: boolean): Promise<[HTMLCanvasElement, HTMLCanvasElement]> {
  const size = full ? 1 : .5, [canvas, pen] = paper(720 * size, 1080 * size), [mask, shade] = paper(180, 270);
  const gem = gemOf(track.speakerRank);
  const [photo, badge] = await Promise.all([loadImage(full ? track.cover || track.thumb : track.thumb).then(image => image || (full ? loadImage(track.thumb) : null)), full ? loadImage(badgeUrl(track.speakerRank) || '') : null]);
  pen.scale(size, size);
  const frame = pen.createLinearGradient(0, 0, 720, 1080);
  [gem.pair, gem.main, '#ffffff', gem.main, gem.pair, mix(gem.main, '#101030', .6), gem.main].forEach((color, i, all) => frame.addColorStop(i / (all.length - 1), color));
  pen.fillStyle = frame; pen.fillRect(0, 0, 720, 1080);
  const night = pen.createLinearGradient(0, 0, 0, 1080);
  night.addColorStop(0, mix(gem.main, '#12143c', .3)); night.addColorStop(.7, '#10123a'); night.addColorStop(1, '#070920');
  pen.fillStyle = night; pen.beginPath(); pen.roundRect(26, 26, 668, 1028, 42); pen.fill();
  pen.save(); pen.beginPath(); pen.roundRect(48, 48, 624, 640, 30); pen.clip();
  if (photo) cover(pen, photo, 48, 48, 624, 640);
  else { pen.fillStyle = mix(gem.main, '#101532', .4); pen.fillRect(48, 48, 624, 640); pen.fillStyle = '#fff'; pen.font = `800 260px ${FONT}`; pen.textAlign = 'center'; pen.fillText([...(track.speakers[0] || '星')][0], 360, 460); }
  const fade = pen.createLinearGradient(0, 480, 0, 690); fade.addColorStop(0, '#0000'); fade.addColorStop(1, '#10123af0'); pen.fillStyle = fade; pen.fillRect(48, 480, 624, 210);
  pen.restore();
  pen.strokeStyle = frame; pen.lineWidth = 5; pen.beginPath(); pen.roundRect(48, 48, 624, 640, 30); pen.stroke();
  pen.textAlign = 'left'; pen.fillStyle = '#fff'; pen.shadowColor = '#000'; pen.shadowBlur = 16;
  const names = track.speakers.join('、');
  pen.font = `800 62px ${FONT}`; const shrink = Math.min(1, (badge ? 430 : 600) / pen.measureText(names).width);
  pen.font = `800 ${62 * shrink}px ${FONT}`; pen.fillText(names, 66, 744);
  if (track.speakerRank) { pen.font = `700 34px ${FONT}`; pen.fillStyle = gem.main; star(pen, 82, 786, 16); pen.fillText(track.speakerRank, 110, 799); }
  pen.shadowBlur = 0; pen.fillStyle = '#f3f5ff'; pen.font = `800 54px ${FONT}`;
  // 短的講題用大字，長的縮小排三行
  let title = lines(pen, track.title, 588, 9), gap = 70;
  if (title.length > 2) { pen.font = `700 43px ${FONT}`; title = lines(pen, track.title, 588, 3); gap = 55; }
  title.forEach((line, i) => pen.fillText(line, 66, 900 - (title.length - 1) * gap / 2 + i * gap + (title.length > 2 ? 14 : 8)));
  pen.globalAlpha = .75; pen.font = `600 28px ${FONT}`; pen.fillText(minutesLabel(track.duration), 66, 1024); pen.textAlign = 'right'; pen.fillText('繁星回聲', 654, 1024); pen.globalAlpha = 1;
  if (badge) { const h = 270, w = badge.width / badge.height * h; pen.shadowColor = '#000c'; pen.shadowBlur = 24; pen.shadowOffsetY = 10; pen.drawImage(badge, 660 - w, 560, w, h); }
  // 反光：邊框最亮，照片淡淡一層，字的地方幾乎沒有，才看得清楚
  shade.fillStyle = '#fff'; shade.fillRect(0, 0, 180, 270);
  shade.fillStyle = '#1a1a1a'; shade.beginPath(); shade.roundRect(6.500, 6.500, 167, 257, 10); shade.fill();
  shade.fillStyle = '#666'; shade.beginPath(); shade.roundRect(12, 12, 156, 160, 7); shade.fill();
  return [canvas, mask];
}

const FACE_V = 'varying vec2 u; varying vec3 n, see; void main(){ u=uv; vec4 p=modelViewMatrix*vec4(position,1.); n=normalize(normalMatrix*normal); see=normalize(-p.xyz); gl_Position=projectionMatrix*p; }';
const FACE_F = `
varying vec2 u; varying vec3 n, see; uniform sampler2D map, mask; uniform vec3 gem, pair; uniform float foil, glow, time, light;
void main(){
  vec2 q=abs(u-.5)*vec2(1.,${CARD_H.toFixed(2)})-vec2(.5,${(CARD_H / 2).toFixed(3)})+${RADIUS.toFixed(3)}; float edge=length(max(q,0.))-${RADIUS.toFixed(3)}; if(edge>0.) discard;
  vec3 N=normalize(n)*(gl_FrontFacing?1.:-1.); vec3 col=texture2D(map,u).rgb; float m=texture2D(mask,u).r;
  float face=clamp(dot(N,see),0.,1.); vec3 lamp=normalize(vec3(-.35,.75,.65)); float shine=pow(clamp(dot(reflect(-lamp,N),see),0.,1.),14.);
  float slide=u.x*.9+u.y*.55+N.x*2.4+N.y*1.7; vec3 rainbow=.5+.5*cos(6.2831*(slide+vec3(0.,.33,.67)));
  float band=pow(.5+.5*cos(6.2831*(slide*.9)),6.), grain=step(.975,fract(sin(dot(floor(u*vec2(200.,300.)),vec2(12.99,78.23)))*43758.5+N.x*3.+N.y*2.))*step(.5,m);
  col*=light*(.5+.6*face);
  col+=(rainbow*band*.75+rainbow*.16+grain*band*1.3)*m*foil; col+=shine*mix(.25,.7,m); col+=mix(gem,pair,u.y)*glow*(m*.9+.15);
  float rim=smoothstep(.012,0.,abs(edge+.006)); col+=rim*mix(gem,vec3(1.),.4)*(.35+glow);
  gl_FragColor=vec4(col,1.);
}`;

const outline = () => {
  const shape = new Shape(), w = .5, h = CARD_H / 2, r = RADIUS;
  shape.moveTo(-w + r, -h); shape.lineTo(w - r, -h); shape.quadraticCurveTo(w, -h, w, -h + r); shape.lineTo(w, h - r); shape.quadraticCurveTo(w, h, w - r, h); shape.lineTo(-w + r, h); shape.quadraticCurveTo(-w, h, -w, h - r); shape.lineTo(-w, -h + r); shape.quadraticCurveTo(-w, -h, -w + r, -h);
  return shape;
};

/** 做卡片的工廠：同一副牌共用形狀，每張有自己的卡面。 */
export function cardFactory(back: Texture, backMask: Texture) {
  const face = new PlaneGeometry(1, CARD_H), body = new ExtrudeGeometry(outline(), { depth: THICK, bevelEnabled: false, curveSegments: 6 });
  body.translate(0, 0, -THICK / 2);
  const material = (map: Texture, mask: Texture, gem: Gem) => new ShaderMaterial({
    vertexShader: FACE_V, fragmentShader: FACE_F,
    uniforms: { map: { value: map }, mask: { value: mask }, gem: { value: new Color().setStyle(gem.main, '') }, pair: { value: new Color().setStyle(gem.pair, '') }, foil: { value: .5 }, glow: { value: 0 }, time: { value: 0 }, light: { value: 1 } }
  });
  return (gem: Gem) => {
    const group = new Group(), front = material(back, backMask, gem), behind = material(back, backMask, { ...gem, main: '#ffd98a', pair: '#fff3c4' }), side = new MeshBasicMaterial({ color: new Color().setStyle('#d9a441', ''), side: DoubleSide, toneMapped: false });
    const a = new Mesh(face, front), b = new Mesh(face, behind);
    a.position.z = THICK / 2 + .001; b.position.z = -THICK / 2 - .001; b.rotation.y = Math.PI;
    group.add(a, b, new Mesh(body, side));
    return {
      group, front: front.uniforms, back: behind.uniforms,
      dress(map: Texture, mask: Texture, look: Gem) { front.uniforms.map.value = map; front.uniforms.mask.value = mask; for (const face of [front, behind]) { face.uniforms.gem.value.setStyle(look.main, ''); face.uniforms.pair.value.setStyle(look.pair, ''); } }
    };
  };
}
export type Card = ReturnType<ReturnType<typeof cardFactory>>;

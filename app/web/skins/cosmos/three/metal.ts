import { ACESFilmicToneMapping, BackSide, BoxGeometry, Color, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PMREMGenerator, Scene, Shape, ShapeGeometry, SphereGeometry, SRGBColorSpace, CanvasTexture, Vector2, type BufferGeometry } from 'three';
import { gemOf } from '../../kit/gems';
import { brandColor, type World } from './kit';

/** 攝影棚：幾盞大柔光燈加一點主題色，金屬才有漂亮的反光可以照。 */
export function light(world: World) {
  const room = new Scene(), box = new BoxGeometry();
  room.add(new Mesh(new SphereGeometry(20, 24, 16), new MeshBasicMaterial({ color: '#39406a', side: BackSide })));
  const lamp = (color: Color | string, power: number, x: number, y: number, z: number, w: number, h: number) => {
    const mesh = new Mesh(box, new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power) }));
    mesh.position.set(x, y, z); mesh.scale.set(w, h, .2); mesh.lookAt(0, 0, 0); room.add(mesh);
  };
  lamp('#ffffff', 11, -7, 7, 8, 7, 3); lamp('#ffffff', 8, 9, 3, 6, 1.6, 9); lamp('#cfe0ff', 6, -10, -1, 2, 1.4, 10); lamp(brandColor(), 7, 6, -8, 5, 9, 2.4); lamp('#ffe2a6', 7, 0, 10, -3, 10, 3); lamp('#ffffff', 4, 0, -2, 12, 14, .5);
  const maker = new PMREMGenerator(world.renderer);
  world.scene.environment = maker.fromScene(room, .025).texture;
  maker.dispose();
  room.traverse(item => { const mesh = item as Mesh; mesh.geometry?.dispose(); (mesh.material as MeshBasicMaterial)?.dispose?.(); });
  world.renderer.toneMapping = ACESFilmicToneMapping;
  world.renderer.toneMappingExposure = 1.05;
}

/** 沿著透明圖的邊緣走一圈，得到獎章的外形。 */
export function outlineOf(alpha: (x: number, y: number) => boolean, w: number, h: number): [number, number][] {
  let sx = -1, sy = -1;
  for (let y = 0; y < h && sx < 0; y += 1) for (let x = 0; x < w; x += 1) if (alpha(x, y)) { sx = x; sy = y; break; }
  if (sx < 0) return [];
  const around = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const path: [number, number][] = [];
  let x = sx, y = sy, from = 6;
  for (let count = 0; count < 6000; count += 1) {
    path.push([x, y]);
    let moved = false;
    for (let i = 0; i < 8; i += 1) {
      const way = (from + i) % 8, nx = x + around[way][0], ny = y + around[way][1];
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && alpha(nx, ny)) { x = nx; y = ny; from = (way + 5) % 8; moved = true; break; }
    }
    if (!moved || (x === sx && y === sy)) break;
  }
  return path;
}

/** 把獎章圖片變成有厚度的金屬牌：正面是原圖，側面和背面是同色系的金屬，背面刻字。 */
export function strike(image: HTMLImageElement, rank: string): Group {
  const w = 190, h = Math.round(w * image.height / image.width), sheet = document.createElement('canvas');
  sheet.width = w; sheet.height = h;
  const pen = sheet.getContext('2d', { willReadFrequently: true })!;
  pen.drawImage(image, 0, 0, w, h);
  const pixels = pen.getImageData(0, 0, w, h).data, path = outlineOf((x, y) => pixels[(y * w + x) * 4 + 3] > 140, w, h);
  const all = path.length, smooth = path.map((_, i) => { let x = 0, y = 0; for (let j = -2; j <= 2; j += 1) { const point = path[(i + j + all) % all]; x += point[0] / 5; y += point[1] / 5; } return new Vector2((x + .5) / h - w / h / 2, .5 - (y + .5) / h); }).filter((_, i) => i % 2 === 0);
  const shape = new Shape(smooth), wide = w / h, thick = .035, bevel = .012;
  const fit = (geometry: BufferGeometry) => { const at = geometry.attributes.position, uv = geometry.attributes.uv; for (let i = 0; i < at.count; i += 1) uv.setXY(i, at.getX(i) / wide + .5, at.getY(i) + .5); return geometry; };
  // 側面用圖上最常見的亮色，和正面才像同一塊金屬
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < pixels.length; i += 36) if (pixels[i + 3] > 200 && pixels[i] + pixels[i + 1] + pixels[i + 2] > 330) { r += pixels[i]; g += pixels[i + 1]; b += pixels[i + 2]; n += 1; }
  const metal = n ? new Color().setRGB(r / n / 255, g / n / 255, b / n / 255, SRGBColorSpace) : new Color('#d8b45a');
  const body = new Mesh(new ExtrudeGeometry(shape, { depth: thick, bevelThickness: bevel, bevelSize: bevel * .7, bevelOffset: -bevel * .3, bevelSegments: 4, curveSegments: 1 }), new MeshStandardMaterial({ color: metal, metalness: 1, roughness: .2, envMapIntensity: 1.3 }));
  body.position.z = -thick / 2;
  const art = new CanvasTexture(image as unknown as HTMLCanvasElement); art.colorSpace = SRGBColorSpace; art.anisotropy = 8;
  const front = new Mesh(fit(new ShapeGeometry(shape)), new MeshPhysicalMaterial({ map: art, bumpMap: art, bumpScale: 1.8, metalness: .22, roughness: .3, clearcoat: 1, clearcoatRoughness: .06, envMapIntensity: 1.15, emissive: '#ffffff', emissiveMap: art, emissiveIntensity: .3, transparent: true }));
  front.position.z = thick / 2 + bevel + .0015;
  const plate = document.createElement('canvas'); plate.width = 512; plate.height = Math.round(512 / wide);
  const ink = plate.getContext('2d')!; ink.fillStyle = '#fff'; ink.fillRect(0, 0, 512, plate.height); ink.fillStyle = '#5a5a5a'; ink.textAlign = 'center'; ink.font = '800 64px "PingFang TC", "Noto Sans TC", sans-serif';
  [...(rank.match(/創辦人|.{1,4}/g) || [rank]), '', '繁星回聲'].forEach((line, i, list) => ink.fillText(line, 256, plate.height * .5 + (i - (list.length - 1) / 2) * 90));
  const words = new CanvasTexture(plate); words.colorSpace = SRGBColorSpace;
  const behind = new Mesh(fit(new ShapeGeometry(shape)), new MeshStandardMaterial({ color: metal, map: words, bumpMap: words, bumpScale: 1.2, metalness: .85, roughness: .34, envMapIntensity: 1.2 }));
  // 背面：翻過去時字要是正的，所以左右對調貼圖
  const uv = behind.geometry.attributes.uv; for (let i = 0; i < uv.count; i += 1) uv.setX(i, 1 - uv.getX(i));
  behind.rotation.y = Math.PI; behind.scale.x = 1; behind.position.z = -thick / 2 - bevel - .0015;
  const at = behind.geometry.attributes.position; for (let i = 0; i < at.count; i += 1) at.setX(i, -at.getX(i));
  const index = behind.geometry.index!; for (let i = 0; i < index.count; i += 3) { const keep = index.getX(i); index.setX(i, index.getX(i + 1)); index.setX(i + 1, keep); }
  const group = new Group(); group.add(body, front, behind);
  group.userData.gem = gemOf(rank);
  return group;
}

/** 手指左右撥就轉，放開會滑行。最後慢慢自轉，或（settle）停回正面輕輕擺動。 */
export function spinner(canvas: HTMLElement, onFlick: () => void, settle = false) {
  let angle = 0, speed = .6, clock = 0, dragging = false, last = { x: 0, y: 0, at: 0 }, tilt = 0, tiltGoal = 0;
  const off = new AbortController(), options = { signal: off.signal };
  canvas.addEventListener('pointerdown', event => { dragging = true; speed = 0; last = { x: event.clientX, y: event.clientY, at: performance.now() }; canvas.setPointerCapture(event.pointerId); }, options);
  canvas.addEventListener('pointermove', event => {
    if (!dragging) return;
    const now = performance.now(), by = (event.clientX - last.x) * .011;
    angle += by; tiltGoal = Math.max(-.6, Math.min(.6, tiltGoal + (event.clientY - last.y) * .006)); speed = by / Math.max(8, now - last.at) * 1000; last = { x: event.clientX, y: event.clientY, at: now };
  }, options);
  const up = () => { if (!dragging) return; dragging = false; tiltGoal = 0; if (performance.now() - last.at > 80) speed = 0; if (Math.abs(speed) > 5) onFlick(); speed = Math.max(-24, Math.min(24, speed)); };
  canvas.addEventListener('pointerup', up, options); canvas.addEventListener('pointercancel', up, options);
  return {
    /** 目前的角度；home：一開始要從哪個角度轉過來。 */
    from(home: number, fast: number) { angle = home; speed = fast; },
    step(time: number) {
      clock += time;
      if (!dragging && settle) {
        // 像彈簧一樣回到最近的正面；轉很快的時候先讓它多轉幾圈
        const turn = Math.PI * 2, home = Math.round((angle + speed * .35) / turn) * turn + Math.sin(clock * .9) * .5;
        speed += ((home - angle) * (Math.abs(speed) > 7 ? 0 : 9) - speed * (Math.abs(speed) > 7 ? 1.1 : 3.6)) * time; angle += speed * time;
      } else if (!dragging) { speed += (.55 * (speed < 0 ? -1 : 1) - speed) * (1 - Math.exp(-1.5 * time)); angle += speed * time; }
      tilt += (tiltGoal - tilt) * (1 - Math.exp(-8 * time));
      return { angle, tilt };
    },
    stop: () => off.abort()
  };
}

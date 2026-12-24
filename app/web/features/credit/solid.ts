import * as T from 'three';
import { clamp, ease, lerp, make, sharpness, TAU, type Scene } from './common';
import { EM, GLYPHS } from './glyphs';
import { play } from './sounds';

type Point = [number, number, number];
type Part = [shape: T.BufferGeometry, place?: T.Matrix4];

/** 五、立體金龍：真的 3D。金龍盤著名字往前游，拖著可以轉到背面看，點一下張嘴噴火。 */
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
/** 粗細會變的彎管：角、鬃毛、鬚、爪子都用它。flat 小於 1 就是扁的。 */
function tube(points: Point[], radii: number[], { round = 7, long = 14, flat = 1 } = {}) {
  const curve = new T.CatmullRomCurve3(points.map(p => V(...p))), frames = curve.computeFrenetFrames(long), at: number[] = [], index: number[] = [];
  for (let i = 0; i <= long; i += 1) { const t = i / long, p = curve.getPointAt(t), k = t * (radii.length - 1), j = Math.min(radii.length - 2, Math.floor(k)), r = lerp(radii[j], radii[j + 1], k - j); for (let a = 0; a < round; a += 1) { const q = a / round * TAU, c = Math.cos(q) * r, s = Math.sin(q) * r * flat, n = frames.normals[i], b = frames.binormals[i]; at.push(p.x + n.x * c + b.x * s, p.y + n.y * c + b.y * s, p.z + n.z * c + b.z * s); if (i < long) { const x = i * round + a, y = i * round + (a + 1) % round; index.push(x, y, x + round, y, y + round, x + round); } } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(at, 3)); g.setIndex(index); g.computeVertexNormals(); return g;
}
/** 一圈一圈疊出來的形狀：[前後, 高低, 半寬, 半高]；下半邊壓扁，嘴才闔得起來。 */
function loft(rings: [number, number, number, number][], { under = 1, over = 1, round = 22 } = {}) {
  const at: number[] = [], index: number[] = [], many = 30, pick = (t: number) => { const k = t * (rings.length - 1), i = Math.min(rings.length - 2, Math.floor(k)), f = k - i, a = rings[Math.max(0, i - 1)], b = rings[i], c = rings[i + 1], d = rings[Math.min(rings.length - 1, i + 2)]; return b.map((_, n) => .5 * (2 * b[n] + (c[n] - a[n]) * f + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * f * f + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * f * f * f)); };
  for (let i = 0; i <= many; i += 1) { const [z, y, rx, ry] = pick(i / many); for (let a = 0; a < round; a += 1) { const q = a / round * TAU, s = Math.sin(q); at.push(Math.cos(q) * Math.max(.001, rx), y + s * Math.max(.001, ry) * (s < 0 ? under : over), z); if (i < many) { const x = i * round + a, w = i * round + (a + 1) % round; index.push(x, w, x + round, w, w + round, x + round); } } }
  for (const [ring, flip] of [[0, 0], [many, 1]]) { const c = at.length / 3, [z, y] = pick(ring / many); at.push(0, y, z); for (let a = 0; a < round; a += 1) { const x = ring * round + a, w = ring * round + (a + 1) % round; index.push(...(flip ? [c, x, w] : [c, w, x])); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(at, 3)); g.setIndex(index); g.computeVertexNormals(); return g;
}
/** 把很多小零件合成一個，手機一次就畫完。 */
function merge(parts: Part[]) { const P: number[] = [], N: number[] = []; for (const [g, place] of parts) { const q = (g.index ? g.toNonIndexed() : g.clone()); if (place) q.applyMatrix4(place); if (!q.attributes.normal) q.computeVertexNormals(); P.push(...q.attributes.position.array); N.push(...q.attributes.normal.array); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); return g; }
const put = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new T.Matrix4().compose(V(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), V(sx, sy, sz));
const both = (f: (side: number) => Part[]) => [-1, 1].flatMap(f), ball = new T.SphereGeometry(1, 16, 12), spike = new T.ConeGeometry(1, 1, 8);

type Metals = Record<'gold' | 'ivory' | 'mane' | 'red' | 'eye' | 'black', T.Material>;
function buildHead(M: Metals) {
  const head = new T.Group(), jaw = new T.Group(), add = (parts: Part[], mat: T.Material, to = head) => to.add(new T.Mesh(merge(parts), mat));
  add([[loft([[-.12, -.02, .2, .19], [.06, .04, .27, .25], [.26, .08, .285, .24], [.42, .06, .215, .17], [.58, .035, .165, .115], [.74, .045, .175, .125], [.88, .055, .185, .135], [.98, .035, .14, .1], [1.02, .02, .05, .04]], { under: .5 })],
    ...both(s => [[ball, put(s * .1, .16, .9, 0, 0, 0, .075, .062, .085)], [new T.TorusGeometry(.05, .02, 8, 16), put(s * .13, .15, .945, 0, s * 1, 0)], [ball, put(s * .165, .255, .33, -.25, s * .2, s * -.3, .085, .06, .17)], [ball, put(s * .235, .02, .2, 0, 0, 0, .09, .13, .17)], [ball, put(s * .13, .085, .62, 0, 0, 0, .06, .045, .16)]]),
    ...Array.from({ length: 5 }, (_, i): Part => [ball, put(0, .2 - i * .018, .4 + i * .085, 0, 0, 0, .05 - i * .004, .035, .05)])], M.gold);
  const horn = (s: number): Part[] => [[tube([[s * .12, .24, .12], [s * .2, .5, -.06], [s * .23, .66, -.34], [s * .36, .86, -.56]], [.062, .055, .04, .006])], [tube([[s * .21, .56, -.14], [s * .33, .68, -.12], [s * .4, .84, -.02]], [.042, .03, .005])], [tube([[s * .24, .68, -.36], [s * .2, .8, -.5], [s * .14, .94, -.54]], [.032, .022, .004])]];
  add(both(horn), M.ivory);
  add(both(s => [[tube([[s * .24, .1, .06], [s * .42, .2, -.06], [s * .56, .2, -.26]], [.07, .1, .004], { flat: .3 })]]), M.gold);
  const blade = (x: number, y: number, z: number, dx: number, dy: number, dz: number, l: number, r: number, bend: number): Part => [tube([[x, y, z], [x + dx * l * .4, y + dy * l * .4 + bend * .4, z + dz * l * .4], [x + dx * l * .75, y + dy * l * .75 + bend * .3, z + dz * l * .75], [x + dx * l, y + dy * l - bend * .3, z + dz * l]], [r * .8, r, r * .6, .003], { flat: .34, round: 6, long: 9 })];
  add(Array.from({ length: 34 }, (_, i) => { const a = -2.5 + i / 33 * 5, layer = i % 3, x = Math.sin(a), y = Math.cos(a); return blade(x * .2, y * .19 + .03, .02 - layer * .07, x * .62, y * .55 + .1, -.86, .62 + layer * .16 + (i * 7 % 5) * .04, .062, .1); }), M.mane);
  add([...both(s => [0, 1, 2].map(i => blade(s * .17, .3, .34 - i * .05, s * (.3 + i * .2), .75 - i * .16, -.5, .3 + i * .03, .036, .05))), ...both(s => [0, 1, 2].map(i => blade(s * .24, -.03 - i * .04, .16 - i * .05, s * .8, -.12 - i * .2, -.55, .34, .04, .05)))], M.mane);
  add(both(s => [[ball, put(s * .205, .165, .4, 0, s * .5, 0, .078, .075, .07)]]), M.eye); add(both(s => [[ball, put(s * .243, .17, .438, 0, s * .6, 0, .034, .05, .03)]]), M.black);
  const tooth = (x: number, y: number, z: number, l: number, r: number, up = false): Part => [spike, put(x, y + (up ? l / 2 : -l / 2), z, up ? 0 : Math.PI, 0, 0, r, l, r)];
  add(both(s => [tooth(s * .125, 0, .9, .15, .024), ...[0, 1, 2, 3].map(i => tooth(s * (.15 - i * .002), -.005, .8 - i * .1, .07, .018))]), M.ivory);
  add([[loft([[.02, 0, .17, .1], [.2, -.02, .19, .085], [.42, -.03, .15, .062], [.62, -.02, .15, .065], [.74, -.01, .11, .055], [.79, 0, .03, .02]], { over: .5 })]], M.gold, jaw); add([[tube([[0, .035, .1], [0, .05, .4], [0, .075, .62], [0, .15, .82]], [.07, .075, .06, .01], { flat: .3 })]], M.red, jaw);
  add(both(s => [tooth(s * .1, .02, .7, .11, .02, true), ...[0, 1, 2].map(i => tooth(s * .125, .02, .58 - i * .11, .055, .016, true))]), M.ivory, jaw);
  add(Array.from({ length: 9 }, (_, i) => { const a = (i / 8 - .5) * 2.2; return blade(Math.sin(a) * .1, -.07, .5 - Math.abs(a) * .1, Math.sin(a) * .5, -.75, -.45, .34 + (i % 2) * .1, .04, -.03); }), M.mane, jaw);
  jaw.position.set(0, -.085, .16); head.add(jaw);
  const whiskers = [-1, 1].map(s => { const m = new T.Mesh(tube([[0, 0, 0], [s * .3, .1, .12], [s * .62, .02, -.12], [s * .8, .16, -.55], [s * 1.05, .06, -1], [s * 1.02, .22, -1.4]], [.022, .02, .017, .013, .009, .002], { long: 30, round: 6 }), M.gold); m.position.set(s * .15, .08, .88); head.add(m); return m; });
  return { head, jaw, whiskers };
}
function buildLeg(M: Metals) {
  const g = new T.Group(); const toe = (a: number, l: number): Part => [tube([[0, -.36, .1], [Math.sin(a) * l * .6, -.37, .1 + Math.cos(a) * l * .6], [Math.sin(a) * l, -.44, .1 + Math.cos(a) * l]], [.045, .042, .034])];
  g.add(new T.Mesh(merge([[tube([[0, .04, 0], [.02, -.12, -.1], [0, -.24, -.06], [0, -.36, .1]], [.1, .09, .055, .06])], ...[-1, -.35, .35, 1].map(a => toe(a, .2)), toe(3.1, .14)]), M.gold));
  g.add(new T.Mesh(merge([-1, -.35, .35, 1, 3.1].map((a, i) => { const l = i === 4 ? .14 : .2; return [tube([[Math.sin(a) * l, -.43, .1 + Math.cos(a) * l], [Math.sin(a) * (l + .07), -.45, .1 + Math.cos(a) * (l + .07)], [Math.sin(a) * (l + .11), -.54, .1 + Math.cos(a) * (l + .11)]], [.03, .022, .002])]; })), M.ivory));
  g.add(new T.Mesh(merge([0, 1, 2, 3].map(i => [tube([[0, -.2 + i * .05, -.08], [.03, -.16 + i * .08, -.26], [0, -.04 + i * .1, -.42]], [.03, .045, .003], { flat: .35 })])), M.mane)); return g;
}
/** 龍游的路：繞著名字盤一圈半過去，再從另一邊繞回來。 */
function route(tall: boolean) {
  const many = 900, spots: T.Vector3[] = [], half = tall ? 1.95 : 2.3; for (let i = 0; i < many; i += 1) { const t = i / many * TAU, r = .98 + .2 * Math.sin(t), a = 3 * t + .9, u = half * Math.cos(t), v = Math.cos(a) * r, z = Math.sin(a) * r * .95; spots.push(tall ? V(v, u, z) : V(u, v * .98, z)); }
  const far = [0]; for (let i = 1; i <= many; i += 1) far.push(far[i - 1] + spots[i % many].distanceTo(spots[i - 1])); const total = far[many];
  return { total, at(s: number, out: T.Vector3) { s = (s % total + total) % total; let a = 0, b = many; while (b - a > 1) { const m = a + b >> 1; if (far[m] <= s) a = m; else b = m; } return out.lerpVectors(spots[a], spots[(a + 1) % many], (s - far[a]) / (far[a + 1] - far[a])); } };
}

export default function solid(box: HTMLElement): Scene {
  box.append(make('div', 'credit-moon')); const canvas = make('canvas', 'credit-fill'); box.append(canvas);
  const paint = new T.WebGLRenderer({ canvas, alpha: true, antialias: true }); paint.toneMapping = T.ACESFilmicToneMapping; paint.toneMappingExposure = 1.12;
  const scene = new T.Scene(), eye = new T.PerspectiveCamera(30, 1, .1, 60), world = new T.Group(); scene.add(world);
  // 攝影棚：幾片發亮的燈箱，金屬才有東西可以反射
  const studio = new T.Scene(); studio.background = new T.Color('#06302a'); for (const [x, y, z, sw, sh, c, k] of [[0, 6, 1, 7, 4, '#fff6e0', 9], [-6, 1, 3, 2.4, 6, '#ffe2b0', 7], [6, 2, 2, 2, 6, '#d9fff2', 5], [0, 0, 8, 5, 1.2, '#ffffff', 3], [0, -6, 0, 9, 9, '#b0702a', 1.2], [3, 1, -7, 5, 3, '#ff9a4a', 4]] as const) { const m = new T.Mesh(new T.PlaneGeometry(sw, sh), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); studio.add(m); }
  const mirror = new T.PMREMGenerator(paint); scene.environment = mirror.fromScene(studio, .02).texture; const sun = new T.DirectionalLight('#fff1d0', 2.2); sun.position.set(-3, 5, 6); scene.add(sun);
  const M = { gold: new T.MeshStandardMaterial({ color: '#f3b033', metalness: 1, roughness: .27 }), scale: new T.MeshStandardMaterial({ color: '#ffbe3d', metalness: 1, roughness: .22 }), belly: new T.MeshStandardMaterial({ color: '#c86a1c', metalness: .85, roughness: .42 }), ivory: new T.MeshStandardMaterial({ color: '#fff3d6', metalness: 0, roughness: .35 }), mane: new T.MeshStandardMaterial({ color: '#d8261c', metalness: .25, roughness: .34 }), red: new T.MeshStandardMaterial({ color: '#e2453c', roughness: .4 }), eye: new T.MeshStandardMaterial({ color: '#fff', emissive: '#ffd24a', emissiveIntensity: .75, roughness: .2 }), black: new T.MeshStandardMaterial({ color: '#120805', roughness: .15 }), word: new T.MeshStandardMaterial({ color: '#ffd98a', metalness: .35, roughness: .3, emissive: '#c98a2b', emissiveIntensity: .45 }), jade: new T.MeshPhysicalMaterial({ color: '#e6fff2', roughness: .2, metalness: 0, clearcoat: 1, clearcoatRoughness: .08, emissive: '#2f9c78', emissiveIntensity: .16 }) };
  // 字：把字型的外框推出厚度
  const shapes = (char: string) => { const path = new T.ShapePath(), k = 1 / EM; for (const [, c, n] of GLYPHS[char].matchAll(/([MLHVQCZ])([^MLHVQCZ]*)/g)) { const v = (n.match(/-?[\d.]+/g) ?? []).map(Number), P = path.currentPath?.currentPoint ?? { x: 0, y: 0 }; if (c === 'M') path.moveTo(v[0] * k, v[1] * k); else if (c === 'L') for (let i = 0; i < v.length; i += 2) path.lineTo(v[i] * k, v[i + 1] * k); else if (c === 'H') path.lineTo(v[0] * k, P.y); else if (c === 'V') path.lineTo(P.x, v[0] * k); else if (c === 'Q') for (let i = 0; i < v.length; i += 4) path.quadraticCurveTo(v[i] * k, v[i + 1] * k, v[i + 2] * k, v[i + 3] * k); else if (c === 'C') for (let i = 0; i < v.length; i += 6) path.bezierCurveTo(...v.slice(i, i + 6).map(q => q * k) as [number, number, number, number, number, number]); } return path.toShapes(); };
  const solidText = (char: string, deep: number, bevel: number) => { const g = new T.ExtrudeGeometry(shapes(char), { depth: deep, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * .7, bevelSegments: 2, curveSegments: 5 }); g.computeBoundingBox(); const b = g.boundingBox!; g.translate(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, -deep / 2); return g; };
  const big = ['杜', '杜', '龍'].map(c => new T.Mesh(solidText(c, .2, .035), M.jade)), small = [...'系統設計'].map(c => { const m = new T.Mesh(solidText(c, .12, .02), M.word); m.scale.setScalar(.38); return m; }); world.add(...big, ...small);
  // 龍身：裡面一條會彎的管子當肚子，外面一片一片的金鱗
  const RINGS = 76, ROUND = 14, STEP = .108, ACROSS = 8, tubeAt = new Float32Array((RINGS + 1) * ROUND * 3), tubeGo = new T.BufferGeometry(), idx: number[] = []; for (let i = 0; i < RINGS; i += 1) for (let a = 0; a < ROUND; a += 1) { const x = i * ROUND + a, y = i * ROUND + (a + 1) % ROUND; idx.push(x, x + ROUND, y, y, x + ROUND, y + ROUND); } tubeGo.setAttribute('position', new T.BufferAttribute(tubeAt, 3)); tubeGo.setAttribute('normal', new T.BufferAttribute(new Float32Array(tubeAt.length), 3)); tubeGo.setIndex(idx);
  const belly = new T.Mesh(tubeGo, M.belly), leafGo = new T.SphereGeometry(1, 8, 6); const scales = new T.InstancedMesh(leafGo, M.scale, RINGS * 2 * ACROSS), fins = new T.InstancedMesh(merge([[tube([[0, -.1, 0], [0, .35, -.25], [0, .75, -.75], [0, .9, -1.35]], [.2, .24, .16, .01], { flat: .26 })]]), M.mane, 36), tuft = new T.InstancedMesh(fins.geometry, M.mane, 9); for (const m of [belly, scales, fins, tuft]) m.frustumCulled = false; world.add(belly, scales, fins, tuft);
  const { head, jaw, whiskers } = buildHead(M), legs = [.17, .19, .55, .57].map((at, i) => ({ at, side: i % 2 ? -1 : 1, body: buildLeg(M) })); world.add(head, ...legs.map(l => l.body));
  // 火和金粉
  const glowArt = document.createElement('canvas'); glowArt.width = glowArt.height = 64; const gp = glowArt.getContext('2d')!, gg = gp.createRadialGradient(32, 32, 0, 32, 32, 32); gg.addColorStop(0, '#fff'); gg.addColorStop(.3, '#ffffffaa'); gg.addColorStop(1, '#fff0'); gp.fillStyle = gg; gp.fillRect(0, 0, 64, 64); const glow = new T.CanvasTexture(glowArt);
  const FIRE = 260, fireAt = new Float32Array(FIRE * 3), fireTint = new Float32Array(FIRE * 3), fires = Array.from({ length: FIRE }, () => ({ age: 9, long: 1, p: V(0, 0, 0), v: V(0, 0, 0) })), fireGo = new T.BufferGeometry(); fireGo.setAttribute('position', new T.BufferAttribute(fireAt, 3)); fireGo.setAttribute('color', new T.BufferAttribute(fireTint, 3)); const fire = new T.Points(fireGo, new T.PointsMaterial({ map: glow, size: .5, vertexColors: true, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, depthWrite: false, transparent: true })); fire.frustumCulled = false; world.add(fire); let nextFire = 0;
  const motes = new T.Points(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(Array.from({ length: 130 * 3 }, (_, i) => (Math.random() - .5) * [6, 7, 5][i % 3]), 3)), new T.PointsMaterial({ map: glow, size: .07, color: '#ffdf9a', blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor, depthWrite: false, transparent: true, opacity: .8 })); scene.add(motes);
  let tall = true, path = route(true), s = 6, time = 0, yaw = -.35, pitch = .06, spin = 0, roar = 0, open = .12, openV = 0, grab: { x: number; y: number } | null = null, flash = 0; const p = V(), q = V(), t = V(), n = V(), b = V(), m = new T.Matrix4(), X = V(), Y = V(), Z = V(), c = V(), R = (k: number) => .035 + .165 * Math.sin(Math.min(1, (1 - k) * 1.5 + .06) * 1.571) * (k < .1 ? .82 + k * 1.8 : 1);
  const frameAt = (far: number) => { path.at(far, p); path.at(far + .05, q); t.subVectors(q, p).normalize(); n.copy(p); if (tall) n.y *= .25; else n.x *= .25; n.addScaledVector(t, -n.dot(t)).normalize(); b.crossVectors(n, t); };
  const inst = (mesh: T.InstancedMesh, i: number, x: T.Vector3, y: T.Vector3, z: T.Vector3, at: T.Vector3, sx: number, sy: number, sz: number) => { m.makeBasis(c.copy(x).multiplyScalar(sx), Y.copy(y).multiplyScalar(sy), Z.copy(z).multiplyScalar(sz)); m.setPosition(at); mesh.setMatrixAt(i, m); };
  const AXES = ['x', 'y', 'z'] as const;
  function swim() {
    const wave = (i: number) => Math.sin(i * .19 - time * 3.4) * .045 * clamp(i / 14), out = V(), up = V(), fwd = V(), side = V(), nm = tubeGo.attributes.normal.array;
    for (let i = 0; i <= RINGS; i += 1) {
      const k = i / RINGS, r = R(k); frameAt(s - i * STEP); p.addScaledVector(b, wave(i));
      for (let a = 0; a < ROUND; a += 1) { const g = a / ROUND * TAU, u = Math.cos(g), v = Math.sin(g), low = u < -.35 ? 1 + .1 * (i % 2 ? 1 : -1) : .93, o = (i * ROUND + a) * 3; for (const [d, e] of AXES.entries()) { const dir = n[e] * u + b[e] * v; tubeAt[o + d] = p[e] + dir * r * low; nm[o + d] = dir; } }
    }
    for (let i = 0; i < RINGS * 2; i += 1) {
      const k = i / (RINGS * 2), r = R(k); frameAt(s - i * STEP / 2); p.addScaledVector(b, wave(i / 2));
      for (let a = 0; a < ACROSS; a += 1) { const g = ((a + (i % 2 ? .5 : 0)) / ACROSS - .5) * 4.3 + .13, u = Math.cos(g), v = Math.sin(g); out.copy(n).multiplyScalar(u).addScaledVector(b, v); side.copy(b).multiplyScalar(u).addScaledVector(n, -v); fwd.copy(t).multiplyScalar(-.95).addScaledVector(out, .32).normalize(); up.crossVectors(side, fwd).normalize(); X.copy(p).addScaledVector(out, r * .97).addScaledVector(t, -r * .12); inst(scales, i * ACROSS + a, side, up, fwd, X, r * .36, r * .13, Math.max(.055, r * .52)); }
    }
    for (let i = 0; i < 36; i += 1) { const at = 2.5 + i * 2, k = at / RINGS, r = R(k); frameAt(s - at * STEP); p.addScaledVector(b, wave(at)); X.copy(p).addScaledVector(n, r * .8); up.copy(n).addScaledVector(b, Math.sin(time * 4 - i * .6) * .14).normalize(); inst(fins, i, b, up, t, X, r * 1.25, r * 1.35, r * 1.15); }
    frameAt(s - RINGS * STEP); p.addScaledVector(b, wave(RINGS)); for (let i = 0; i < 9; i += 1) { const a = i / 9 * TAU; up.copy(n).multiplyScalar(Math.cos(a) * .7).addScaledVector(b, Math.sin(a) * .7 + Math.sin(time * 3) * .2).addScaledVector(t, .1).normalize(); fwd.copy(t).addScaledVector(up, -.2).normalize(); side.crossVectors(up, fwd).normalize(); inst(tuft, i, side, up, fwd, p, .2, .2, .36 + (i % 3) * .07); }
    tubeGo.attributes.position.needsUpdate = tubeGo.attributes.normal.needsUpdate = scales.instanceMatrix.needsUpdate = fins.instanceMatrix.needsUpdate = tuft.instanceMatrix.needsUpdate = true;
    for (const l of legs) { const at = l.at * RINGS, r = R(l.at); frameAt(s - at * STEP); p.addScaledVector(b, wave(at)); const w = Math.sin(time * 3 + l.at * 30 + l.side) * .32; side.copy(b).multiplyScalar(l.side); up.copy(n).multiplyScalar(.75).addScaledVector(side, -.66).normalize(); fwd.copy(t).addScaledVector(up, w).normalize(); X.crossVectors(up, fwd).normalize(); up.crossVectors(fwd, X); m.makeBasis(X, up, fwd); l.body.quaternion.setFromRotationMatrix(m); l.body.position.copy(p).addScaledVector(side, r * .7).addScaledVector(n, -r * .45); l.body.scale.setScalar(.95); }
    frameAt(s); up.copy(n).addScaledVector(t, .12 + roar * .12).normalize(); X.crossVectors(up, t).normalize(); fwd.crossVectors(X, up); m.makeBasis(X, up, fwd); head.quaternion.setFromRotationMatrix(m); head.position.copy(p).addScaledVector(t, -.06); head.scale.setScalar(.98); head.updateMatrixWorld();
  }
  return {
    size(w, h) { paint.setPixelRatio(sharpness()); paint.setSize(w, h, false); eye.aspect = w / h; const was = tall; tall = w < h * 1.05; if (was !== tall) path = route(tall); big.forEach((o, i) => { o.position.set(tall ? 0 : (i - 1) * 1.16, tall ? (1 - i) * 1.1 + .28 : .12, 0); }); small.forEach((o, i) => o.position.set(tall ? (i - 1.5) * .42 : (i - 1.5) * .46, tall ? -1.72 : -.86, .1)); const need = tall ? [4.15, 5.9] : [6.4, 3.7], f = Math.tan(eye.fov * Math.PI / 360); eye.position.z = Math.max(need[1] / 2 / f, need[0] / 2 / f / eye.aspect) + 1; eye.updateProjectionMatrix(); },
    frame(step) {
      time += step; roar = Math.max(0, roar - step * .75); flash = Math.max(0, flash - step); s += step * (.95 + ease(clamp(roar * 1.6)) * 2.2);
      if (!grab) { yaw += spin * step; spin *= .12 ** step; if (Math.abs(spin) < .05) yaw = lerp(yaw, Math.round(yaw / TAU) * TAU + Math.sin(time * .45) * .42, 1 - .45 ** step); pitch = lerp(pitch, .06, 1 - .3 ** step); }
      world.rotation.set(pitch, yaw, 0); openV += ((roar > .15 ? .62 : .14 + Math.sin(time * 2) * .05) - open) * 160 * step - openV * 14 * step; open += openV * step; jaw.rotation.x = open; whiskers.forEach((o, i) => o.rotation.set(Math.sin(time * 2.1 + i) * .13, Math.sin(time * 1.6 + i * 2) * .12, 0)); swim(); motes.rotation.y = time * .03; M.jade.emissiveIntensity = .16 + flash * .9;
      if (roar > .28) for (let i = 0; i < 5; i += 1) { const f = fires[nextFire = (nextFire + 1) % FIRE]; f.age = 0; f.long = .5 + Math.random() * .6; f.p.set(0, -.04, 1).applyMatrix4(head.matrix.compose(head.position, head.quaternion, head.scale)); f.v.set((Math.random() - .5) * .9, (Math.random() - .5) * .9 - .2, 3 + Math.random() * 1.6).applyQuaternion(head.quaternion); }
      fires.forEach((f, i) => { f.age += step; const k = clamp(f.age / f.long); f.p.addScaledVector(f.v, step); f.v.multiplyScalar(.2 ** step); f.v.y += step * 1.4; f.p.toArray(fireAt, i * 3); const heat = f.age >= f.long ? 0 : (1 - k) ** 1.4; fireTint[i * 3] = heat; fireTint[i * 3 + 1] = heat * heat * .62; fireTint[i * 3 + 2] = heat ** 4 * .3; }); fireGo.attributes.position.needsUpdate = fireGo.attributes.color.needsUpdate = true;
      paint.render(scene, eye);
    },
    down(x, y) { grab = { x, y }; spin = 0; }, move(x, y, on) { if (!on || !grab) return; const d = (x - grab.x) * .011; yaw += d; spin = lerp(spin, d * 60, .35); pitch = clamp(pitch + (y - grab.y) * .006, -.7, .8); grab.x = x; grab.y = y; },
    up(_x, _y, tap) { if (tap) { roar = 1.5; flash = 1; play.roar(); play.fire(); } grab = null; }, end() { mirror.dispose(); paint.dispose(); paint.forceContextLoss(); }
  };
}

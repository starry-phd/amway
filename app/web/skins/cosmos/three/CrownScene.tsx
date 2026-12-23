import { useEffect, useRef } from 'react';
import { BufferAttribute, Color, CylinderGeometry, Group, IcosahedronGeometry, LatheGeometry, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, OctahedronGeometry, PlaneGeometry, SphereGeometry, TorusGeometry, Vector2, DoubleSide } from 'three';
import { medalSounds } from '../sounds';
import { particles } from './effects';
import { createWorld } from './kit';
import { light, spinner } from './metal';

const POINTS = 8, R = 1.25;

/** 皇冠：一圈金色的尖頂、珍珠、寶石和絨布內襯，全部用算的，沒有模型檔。 */
function crown(): Group {
  const group = new Group(), gold = new MeshStandardMaterial({ color: '#ffc13a', metalness: 1, roughness: .17, side: DoubleSide, envMapIntensity: 1.35 });
  // 把一條有波浪上緣的帶子捲成一圈，愈往上愈外張
  const band = new PlaneGeometry(1, 1, POINTS * 24, 10), at = band.attributes.position as BufferAttribute;
  for (let i = 0; i < at.count; i += 1) {
    const u = at.getX(i) + .5, v = at.getY(i) + .5, wave = Math.abs(((u * POINTS) % 1) - .5) * 2, top = .55 + 1.05 * wave ** 2.4 + .16 * (1 - Math.min(1, Math.abs(wave - .0) * 5)) , y = v * top, r = R * (1 + y * .13) - Math.sin(v * 3.14) * .02, a = u * Math.PI * 2;
    at.setXYZ(i, Math.sin(a) * r, y - .6, Math.cos(a) * r);
  }
  band.computeVertexNormals();
  group.add(new Mesh(band, gold));
  for (const [y, tube] of [[-.6, .085], [-.18, .045]]) { const ring = new Mesh(new TorusGeometry(R * (1 + (y + .6) * .13) + .01, tube, 16, 96), gold); ring.rotation.x = Math.PI / 2; ring.position.y = y; group.add(ring); }
  const pearl = new MeshPhysicalMaterial({ color: '#fff6ea', roughness: .12, metalness: .1, clearcoat: 1, iridescence: 1, iridescenceIOR: 1.6 });
  const jewel = (color: string) => new MeshPhysicalMaterial({ color, metalness: .25, roughness: .02, clearcoat: 1, envMapIntensity: 2.4, emissive: new Color(color).multiplyScalar(.28), flatShading: true });
  const gems = [jewel('#ff2f5b'), jewel('#2f7bff'), jewel('#18c977'), jewel('#b05cff')];
  for (let i = 0; i < POINTS; i += 1) {
    const tip = (i / POINTS) * Math.PI * 2, mid = tip + Math.PI / POINTS;
    const ball = new Mesh(new SphereGeometry(.105, 24, 16), pearl); ball.position.set(Math.sin(tip) * R * 1.21, 1.08, Math.cos(tip) * R * 1.21);
    const small = new Mesh(new SphereGeometry(.06, 16, 12), gold); small.position.set(Math.sin(mid) * R * 1.09, .16, Math.cos(mid) * R * 1.09);
    const stone = new Mesh(new OctahedronGeometry(.17), gems[i % 4]); stone.scale.set(.8, 1.25, .5); stone.position.set(Math.sin(tip) * R * 1.07, .28, Math.cos(tip) * R * 1.07); stone.rotation.y = tip;
    const round = new Mesh(new IcosahedronGeometry(.115, 1), gems[(i + 2) % 4]); round.scale.z = .55; round.position.set(Math.sin(mid) * R * 1.035, -.39, Math.cos(mid) * R * 1.035); round.rotation.y = mid;
    group.add(ball, small, stone, round);
  }
  const velvet = new Mesh(new LatheGeometry([[0, .52], [.4, .5], [.8, .36], [1.08, .06], [1.17, -.3], [1.18, -.55]].map(([x, y]) => new Vector2(x, y)), 48), new MeshPhysicalMaterial({ color: '#7a0f38', roughness: .85, sheen: 1, sheenColor: new Color('#ff5f95'), sheenRoughness: .4, side: DoubleSide }));
  const floor = new Mesh(new CylinderGeometry(1.17, 1.17, .02, 48), gold); floor.position.y = -.62;
  group.add(velvet, floor);
  return group;
}

export default function CrownScene() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const world = createWorld(canvas.current!, 32, 7.4), piece = crown(), dust = particles(60), turn = spinner(canvas.current!, medalSounds.flick);
    light(world);
    world.scene.add(piece, dust.points);
    let next = 0;
    world.onUpdate((step, time) => {
      const { angle, tilt } = turn.step(step);
      piece.rotation.set(.3 + tilt + Math.sin(time * .8) * .04, angle, 0); piece.position.y = -.12 + Math.sin(time * 1.4) * .06;
      if (time > next) { next = time + .14; const a = Math.random() * 6.28; dust.burst(Math.sin(a) * 1.7, Math.random() * 1.6 - .5, Math.cos(a) * 1.2, 1, ['#fff3c4', '#ffffff'], .25); }
      dust.update(step, canvas.current?.height || 1);
    });
    turn.from(-2, 9);
    world.start();
    return () => { turn.stop(); world.destroy(); };
  }, []);
  return <canvas ref={canvas} className="size-full cursor-grab touch-pan-y" />;
}

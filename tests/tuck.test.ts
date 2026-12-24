import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { follow, type Tuck } from '../app/web/player/tuck';

const walk = (from: Tuck, ...places: number[]) => places.reduce(follow, from);

test('播放列：往下捲收起來，往回捲放回來，手指的小晃動不算', () => {
  const top = { tucked: false, edge: 0 };
  assert.equal(walk(top, 10, 20).tucked, false, '還沒捲多少');
  const down = walk(top, 10, 20, 60);
  assert.equal(down.tucked, true);
  assert.equal(walk(down, 300, 290, 280).tucked, true, '往回一點點不算');
  assert.equal(walk(down, 300, 290, 270).tucked, false, '真的往回捲');
  assert.equal(walk(down, 300, 270, 260, 280).tucked, false, '放回來以後，要再往下捲夠多才收');
  assert.equal(walk(down, 300, 270, 260, 290).tucked, true);
  assert.equal(walk(down, 28, 5).tucked, false, '回到頂端一定放回來');
});

test('播放列：每一款介面的小標籤都有自己的材質，底部選單量得到', () => {
  const WEB = new URL('../app/web/', import.meta.url), read = (path: string) => readFileSync(new URL(path, WEB), 'utf8');
  for (const id of readdirSync(new URL('skins/', WEB), { withFileTypes: true }).filter(entry => entry.isDirectory() && entry.name !== 'kit').map(entry => entry.name)) assert.match(read(`skins/${id}/${id}.css`), /\.mini-tag/, id);
  assert.match(read('player/mini.css'), /\.mini-face > :first-child \{ width: max\(44px/, '照片按得到');
});

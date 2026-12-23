import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SPEAKER_RANKS } from '../app/shared/ranks';

/** 假的瀏覽器：只給這些程式一載入就會用到的東西。 */
const disk = new Map<string, string>();
const root = { dataset: {} as Record<string, string>, style: { setProperty() {}, background: '' }, classList: { toggle() {}, contains: () => false }, toggleAttribute() {}, removeAttribute() {} };
Object.assign(globalThis, {
  localStorage: { getItem: (key: string) => disk.get(key) ?? null, setItem: (key: string, value: string) => { disk.set(key, value); } },
  matchMedia: () => ({ matches: false, addEventListener() {} }), document: { documentElement: root, querySelector: () => null, addEventListener() {} }
});
const WEB = new URL('../app/web/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, WEB), 'utf8');

const { SKINS, DEFAULT_SKIN, BASE_SKIN } = await import('../app/web/skins/registry');
const { skin, startSkin, chooseSkin, part } = await import('../app/web/skins/runtime');

test('每一款介面都登記完整，資料夾和代碼一致', () => {
  const ids = SKINS.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes(DEFAULT_SKIN) && ids.includes(BASE_SKIN));
  for (const { id, name, slogan } of SKINS) {
    assert.ok(name && slogan, id);
    assert.ok(existsSync(new URL(`skins/${id}/index.ts`, WEB)) && existsSync(new URL(`skins/${id}/Preview.tsx`, WEB)), id);
  }
  const folders = readdirSync(new URL('skins/', WEB), { withFileTypes: true }).filter(item => item.isDirectory() && item.name !== 'kit').map(item => item.name);
  assert.deepEqual(folders.sort(), [...ids].sort(), '有資料夾沒有登記');
});

test('第一次來的人，畫面出現前的底色就是預設那款', () => {
  const first = JSON.parse(readFileSync(new URL('../public/boot.js', import.meta.url), 'utf8').match(/'(\{"skin".+?\})'/)![1]);
  const source = read(`skins/${DEFAULT_SKIN}/index.ts`);
  assert.equal(first.skin, DEFAULT_SKIN);
  assert.match(source, new RegExp(`paint: \\{ dark: '${first.dark}', light: '${first.light}' \\}`));
  assert.match(source, new RegExp(`dark: ${first.wantsDark}`));
});

test('選過才算選過；記得住；下載失敗就用平面版', async () => {
  assert.equal(skin.get().chosen, false);
  // 測試環境讀不了樣式檔，剛好就是「下載失敗」
  await startSkin();
  assert.equal(skin.get().id, BASE_SKIN);
  assert.equal(root.dataset.skin, BASE_SKIN);
  assert.equal(disk.has('echo_skin'), false, '沒有選就不能記住，下次還要再試預設那款');
  await assert.rejects(chooseSkin('cosmos'));
  assert.equal(skin.get().chosen, false);
  await chooseSkin('flat');
  assert.equal(disk.get('echo_skin'), '"flat"');
  assert.equal(skin.get().chosen, true);
});

test('零件：有做的用自己的，沒做的用平面版', () => {
  const Art = part('CrownArt', () => createElement('i', null, '平面'));
  const html = () => renderToStaticMarkup(createElement(Art, {}));
  assert.equal(html(), '<i>平面</i>');
  skin.set({ module: { parts: { CrownArt: () => createElement('b', null, '立體') } } });
  assert.equal(html(), '<b>立體</b>');
  skin.set({ module: {} });
  assert.equal(html(), '<i>平面</i>');
});

test('換成別款後，3D 的樣式不會留下影響', () => {
  const files = readdirSync(WEB, { recursive: true }).map(String).filter(name => name.endsWith('.css'));
  const names = files.flatMap(file => [...read(file).matchAll(/@keyframes ([\w-]+)/g)].map(match => match[1]));
  assert.deepEqual(names.filter((name, i) => names.indexOf(name) !== i), [], '兩個動畫同名會互相蓋掉');
  // 每一條規則不是寫在 [data-skin=cosmos] 底下，就是只有 3D 款自己的類別
  const own = /^(?:html\[data-(?:skin=cosmos|lite)\]|\.(?:cosmos|star|ring|orb|orbit|medal|podium|cell|crown-art|tilting)\b)/;
  const css = read('skins/cosmos/cosmos.css').replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0, text = '';
  const selectors: string[] = [], stack: string[] = [];
  for (const letter of css) {
    if (letter === '{') { const head = text.trim(); if (!stack.some(item => !item.startsWith('@media') && !item.startsWith('@supports') && !item.startsWith('@layer'))) selectors.push(head); stack.push(head); depth += 1; text = ''; }
    else if (letter === '}') { stack.pop(); depth -= 1; text = ''; }
    else if (letter === ';') text = '';
    else text += letter;
  }
  assert.equal(depth, 0);
  const loose = selectors.filter(head => !head.startsWith('@') && !head.split(/,(?![^(]*\))/).every(one => own.test(one.trim())));
  assert.deepEqual(loose, []);
});

test('每個獎銜都有寶石色', async () => {
  const { gemOf } = await import('../app/web/skins/cosmos/gems');
  for (const rank of SPEAKER_RANKS.filter(name => name !== '無')) assert.notEqual(gemOf(rank).name, '星辰', rank);
  assert.equal(gemOf('創辦人執行專才鑽石').name, '執行專才鑽石');
  assert.equal(gemOf('').name, '星辰');
  assert.ok(gemOf('皇冠大使').glow > gemOf('鑽石').glow && gemOf('鑽石').glow > gemOf('金章').glow);
});

test('獎章外形：沿著圖的邊走一圈，回到起點', async () => {
  const { outlineOf } = await import('../app/web/skins/cosmos/three/metal');
  const inside = (x: number, y: number) => x >= 3 && x <= 12 && y >= 2 && y <= 20;
  const path = outlineOf(inside, 16, 24);
  assert.ok(path.length >= 54 && path.length <= 58, String(path.length));
  assert.ok(path.every(([x, y]) => inside(x, y) && (x === 3 || x === 12 || y === 2 || y === 20)));
  const [[x, y]] = path, [endX, endY] = path.at(-1)!;
  assert.ok(Math.abs(x - endX) <= 1 && Math.abs(y - endY) <= 1);
  assert.deepEqual(outlineOf(() => false, 8, 8), []);
});

test('召喚：還沒看到結果就沿用同一個代碼，不會重複扣電池', async () => {
  const { call, seen } = await import('../app/web/features/lucky/summon');
  const sent: string[] = [];
  let answer: () => Response | Promise<Response> = () => Response.json({ track: { id: 'a' }, bonus: 0 });
  const real = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body)).operationId); return answer(); }) as typeof fetch;
  try {
    await call(); await call();
    assert.equal(sent[0], sent[1], '關掉視窗又打開，要拿到同一場');
    seen(); await call();
    assert.notEqual(sent[1], sent[2], '看過結果後，下一次是新的一場');
    seen(); answer = () => Response.json({ error: '壞了' }, { status: 500 });
    await assert.rejects(call()); await assert.rejects(call());
    assert.equal(sent.at(-1), sent.at(-2), '可能已經扣款，要用同一個代碼重試');
    answer = () => Response.json({ error: '電池不夠' }, { status: 402 });
    await assert.rejects(call()); const refused = sent.at(-1); await assert.rejects(call());
    assert.notEqual(sent.at(-1), refused, '伺服器拒絕就沒有扣，下次重新開始');
  } finally { globalThis.fetch = real; }
});

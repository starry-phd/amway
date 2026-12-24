import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DRAGONS, nextDragon, remember } from '../app/web/features/credit/pick';
import { Again } from '../app/web/features/lucky/Again';
import { Title } from '../app/web/features/lucky/Title';

test('五條龍：每次進來都不一樣，五次之內全部看過一輪', () => {
  for (let person = 0; person < 200; person += 1) {
    let seen: string[] = [];
    const shown: string[] = [];
    for (let visit = 0; visit < 15; visit += 1) { const id = nextDragon(seen); shown.push(id); seen = remember(seen, id); }
    for (let i = 1; i < shown.length; i += 1) assert.notEqual(shown[i], shown[i - 1], shown.join());
    assert.equal(new Set(shown.slice(0, 5)).size, DRAGONS.length, shown.join());
    assert.ok(seen.length <= DRAGONS.length);
  }
});
test('存著的紀錄壞掉或有以前的名字，還是挑得到龍', () => {
  for (const seen of [['沒有這條'], [...DRAGONS, '沒有這條'], ['gold', 'gold']]) assert.ok(DRAGONS.includes(nextDragon(seen, () => .999)));
});
test('順序真的是隨機的', () => {
  assert.equal(new Set(Array.from({ length: 200 }, () => nextDragon([]))).size, DRAGONS.length);
});
test('再召喚的按鈕：第一行「再召喚」，第二行寫扣幾顆電池', () => {
  const html = renderToStaticMarkup(createElement(Again, { cost: .2 }));
  assert.match(html, /再召喚<small[^>]*>-0\.2 顆電池<\/small>/);
  assert.equal(renderToStaticMarkup(createElement(Again, { cost: 0 })), '再召喚一次');
});
test('龍的字型只裝得下「系統設計 杜杜龍」，而且快捲到了才下載', () => {
  const home = readFileSync(new URL('../app/web/features/credit/Credit.tsx', import.meta.url), 'utf8');
  assert.match(home, /await import\('\.\/stage'\)/);
  assert.doesNotMatch(home, /from '\.\/(gold|ink|dust|baby|solid|stage)'/);
});
test('抽到的標題只在空格換行，字一個都不少', () => {
  const html = renderToStaticMarkup(createElement(Title, null, '人生道路不服輸  超越自己更傑出'));
  assert.equal(html, '<span><span class="inline-block">人生道路不服輸</span></span><span> <span class="inline-block">超越自己更傑出</span></span>');
});

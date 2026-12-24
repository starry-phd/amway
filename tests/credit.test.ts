import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { deal, dealt } from '../app/web/core/shuffle';
import { Again } from '../app/web/features/lucky/Again';
import { Title } from '../app/web/features/lucky/Title';

const DRAGONS = ['gold', 'ink', 'dust', 'baby', 'solid'] as const;
test('輪流：每次都不一樣，五次之內全部看過一輪', () => {
  for (let person = 0; person < 200; person += 1) {
    let seen: string[] = [];
    const shown: string[] = [];
    for (let visit = 0; visit < 15; visit += 1) { const id = deal(DRAGONS, seen); shown.push(id); seen = dealt(DRAGONS, seen, id); }
    for (let i = 1; i < shown.length; i += 1) assert.notEqual(shown[i], shown[i - 1], shown.join());
    assert.equal(new Set(shown.slice(0, 5)).size, DRAGONS.length, shown.join());
    assert.ok(seen.length <= DRAGONS.length);
  }
});
test('存著的紀錄壞掉或有以前的名字，還是挑得到龍', () => {
  for (const seen of [['沒有這條'], [...DRAGONS, '沒有這條'], ['gold', 'gold']]) assert.ok(DRAGONS.includes(deal(DRAGONS, seen, () => .999)));
});
test('順序真的是隨機的', () => {
  assert.equal(new Set(Array.from({ length: 200 }, () => deal(DRAGONS, []))).size, DRAGONS.length);
});
test('再召喚的按鈕：第一行「再召喚」，第二行寫扣幾顆電池', () => {
  const html = renderToStaticMarkup(createElement(Again, { cost: .2 }));
  assert.match(html, /再召喚<small[^>]*>-0\.2 顆電池<\/small>/);
  assert.equal(renderToStaticMarkup(createElement(Again, { cost: 0 })), '再召喚一次');
});
test('App 作者資訊：放在「我的」和選介面兩個地方，按了才下載；五條龍都在', () => {
  const read = (path: string) => readFileSync(new URL(`../app/web/${path}`, import.meta.url), 'utf8');
  for (const page of ['features/me/Me.tsx', 'skins/Chooser.tsx']) assert.match(read(page), /useAuthor\(\)/, page);
  assert.doesNotMatch(read('features/home/Home.tsx'), /credit/);
  assert.match(read('features/credit/open.tsx'), /await import\('\.\/Author'\)/);
  assert.doesNotMatch(read('features/credit/open.tsx'), /from '\.\//);
  for (const id of DRAGONS) { assert.match(read('features/credit/stage.ts'), new RegExp(`${id}: \\(\\) => import\\('\\./${id}'\\)`)); assert.match(read('features/credit/Author.tsx'), new RegExp(`${id}: \\{ ground`)); }
  assert.ok(existsSync(new URL('../app/web/skins/author.webp', import.meta.url)));
});
test('抽到的標題只在空格換行，字一個都不少', () => {
  const html = renderToStaticMarkup(createElement(Title, null, '人生道路不服輸  超越自己更傑出'));
  assert.equal(html, '<span><span class="inline-block">人生道路不服輸</span></span><span> <span class="inline-block">超越自己更傑出</span></span>');
});

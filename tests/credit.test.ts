import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { deal, dealt, shuffled } from '../app/web/core/shuffle';
import { Again } from '../app/web/features/lucky/Again';
import { Names, Title } from '../app/web/features/lucky/Title';
import { SKINS } from '../app/web/skins/registry';
import { AUTHOR_CARD } from '../app/web/skins/SkinPreview';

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
test('App 作者資訊：放在「我的」、選介面、介面設定三個地方，按了才下載；五條龍都在', () => {
  const read = (path: string) => readFileSync(new URL(`../app/web/${path}`, import.meta.url), 'utf8');
  for (const page of ['features/me/Me.tsx', 'skins/Chooser.tsx', 'features/settings/Settings.tsx']) { assert.match(read(page), /useAuthor\(\)/, page); assert.match(read(page), /\{author\.screen\}/, page); }
  assert.doesNotMatch(read('features/home/Home.tsx'), /credit/);
  assert.match(read('features/credit/open.tsx'), /await import\('\.\/Author'\)/);
  assert.doesNotMatch(read('features/credit/open.tsx'), /from '\.\//);
  for (const id of DRAGONS) { assert.match(read('features/credit/stage.ts'), new RegExp(`${id}: \\(\\) => import\\('\\./${id}'\\)`)); assert.match(read('features/credit/Author.tsx'), new RegExp(`${id}: \\{ ground`)); }
  const chooser = read('skins/chooser.css');
  for (const id of DRAGONS) assert.ok(chooser.includes(`credit/covers/${id}.webp`) && existsSync(new URL(`../app/web/features/credit/covers/${id}.webp`, import.meta.url)), `${id} 的封面`);
});
test('「App 作者資訊」牌卡：選介面和介面設定共用同一份，都在最後一張，而且不是一款介面', () => {
  const read = (path: string) => readFileSync(new URL(`../app/web/${path}`, import.meta.url), 'utf8'), settings = read('features/settings/Settings.tsx');
  assert.deepEqual([AUTHOR_CARD.name, AUTHOR_CARD.go], ['App 作者資訊', '打開來看']);
  assert.equal(AUTHOR_CARD.about, '「系統設計 杜杜龍」的全螢幕動畫，五條龍每次換一條，每一條都可以玩。');
  assert.equal(renderToStaticMarkup(AUTHOR_CARD.art).match(/<i /g)?.length, DRAGONS.length, '封面五條龍都要輪到');
  for (const page of [settings, read('skins/Chooser.tsx')]) { assert.match(page, /AUTHOR_CARD/); assert.doesNotMatch(page, /打開來看|author-cover/, '不要另外複製一份'); }
  assert.ok(!SKINS.some(({ id }) => id === AUTHOR_CARD.id), '不可以登記成介面');
  // 設定頁：放在所有介面後面、格子的最後一個；沒有給 on，就不會是單選的選項，也不會寫「使用中」
  const [, card] = settings.match(/SKINS\.map\([\s\S]+?\}\)\}\s*(<Option [^\n]+\/>)\s*<\/div>/)!;
  assert.match(card, /AUTHOR_CARD\.name[^\n]+author\.open\(event\)/); assert.doesNotMatch(card, / on=|choose/);
  assert.match(settings, /on !== undefined && \{ role: 'radio'/);
  // 一排兩張或三張，最後落單的都橫著放滿一排
  const css = read('skins/chooser.css');
  assert.match(css, /max-width: 639\.9px\) \{[^@]*\.skin-option:last-child:nth-child\(even\)[^@]*grid-column: 1 \/ -1/);
  assert.match(css, /min-width: 640px\) \{[^@]*\.skin-option:last-child:nth-child\(3n \+ 1\)[^@]*grid-column: 1 \/ -1/);
});
test('怎麼玩的說明：每條龍都有，每一段在手機上放得下', () => {
  const how = [...readFileSync(new URL('../app/web/features/credit/Author.tsx', import.meta.url), 'utf8').matchAll(/how: '(.+?)'/g)].map(([, text]) => text);
  assert.equal(how.length, DRAGONS.length);
  for (const text of how) for (const part of text.match(/[^，、]+[，、]?/g)!) assert.ok(part.length <= 8, `「${part}」太長，320 寬的手機放不下`);
});
test('抽到兩位講師時，換行只換在兩個名字中間', () => {
const html = renderToStaticMarkup(createElement(Names, null, ['馬來西亞李國豐', '戴麗珊']));
  assert.match(html, /<span class="inline-block">馬來西亞李國豐・<\/span><span class="inline-block">戴麗珊<\/span>/, '「・」留在前一行的最後面');
  assert.match(html, /\/ 8\)/, '最長的一段是八個字');
});
test('抽到的標題只在空格換行，字一個都不少', () => {
  const html = renderToStaticMarkup(createElement(Title, null, '人生道路不服輸  超越自己更傑出'));
  assert.equal(html, '<span><span class="inline-block">人生道路不服輸</span></span><span> <span class="inline-block">超越自己更傑出</span></span>');
});

test('選介面每次的順序都是隨機的：一款都不會少，每一款都有機會排第一', () => {
  const all = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], first = new Set<string>(), orders = new Set<string>();
  for (let i = 0; i < 400; i += 1) { const list = shuffled(all); assert.deepEqual([...list].sort(), all); first.add(list[0]); orders.add(list.join('')); }
  assert.equal(first.size, 8); assert.ok(orders.size > 350); assert.equal(all.join(''), 'abcdefgh', '不能動到原本登記的順序');
  assert.match(readFileSync(new URL('../app/web/skins/Chooser.tsx', import.meta.url), 'utf8'), /\.\.\.order\(\)\.map\(.+, AUTHOR_CARD\];/, 'App 作者資訊固定在最後');
});

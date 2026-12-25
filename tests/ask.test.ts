import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { Ask } from '../app/web/features/lucky/Ask';

const WEB = new URL('../app/web/', import.meta.url), read = (path: string) => readFileSync(new URL(path, WEB), 'utf8');
const ask = (more = {}, problem = '') => html(h(Ask, { summon: { cost: .2, balance: 278.8, reward: 20, agreeToday() {}, ...more } as never, problem, art: null, onSummon() {}, onEarn() {} }));

test('召喚前的詢問：一頁內完整顯示，不可以捲動', () => {
  const css = read('features/lucky/ask.css').replace(/\/\*[\s\S]*?\*\//g, ''), rule = css.match(/^\.ask \{([^}]+)\}/m)![1];
  assert.match(rule, /height: 100dvh/); assert.match(rule, /overflow: hidden/);
  assert.match(rule, /--u: min\(1rem, 100vw \/ \d+, var\(--room\) \/ \d+\)/, '字的大小要同時看字級、寬度、高度');
  assert.match(css, /\.ask-art \{[^}]*flex: 0 1 [^}]*min-height: 0/, '地方不夠時先縮圖'); assert.match(css, /\.ask-body \{[^}]*flex: none/, '字和按鈕不可以被壓掉');
  assert.doesNotMatch(css.replaceAll('min(1rem,', ''), /\drem/, '裡面的大小用 em，才會一起縮');
  // 各款介面包在外面的那一層也不可以捲
  for (const file of readdirSync(new URL('skins/', WEB), { recursive: true }).map(String).filter(name => name.endsWith('.css')))
    for (const [found] of read(`skins/${file}`).matchAll(/^\.[\w-]*(?:show|summon)-ask \{[^}]*\}/gm)) assert.doesNotMatch(found, /overflow-y: auto/, file);
});

test('召喚前的詢問：要用幾顆、剩幾顆、送幾顆都說清楚，換行不會拆開數字和「顆」', () => {
  const page = ask();
  for (const text of ['這次會用 <b>0.2 顆</b>電池，', '你有 278.8 顆', '再送你 20 顆']) assert.match(page, new RegExp(`<span>${text}</span>`));
  assert.match(page, /開始召喚/); assert.match(page, /今天不用再問我/);
  assert.doesNotMatch(page, /解鎖/); assert.match(ask({ locks: true }), /有些錄音要再用電池解鎖才能聽/, '可能抽到要解鎖的，花電池之前要先說');
  assert.match(ask({}, '線路忙碌'), /role="alert">線路忙碌[\s\S]+再試一次/);
  const poor = ask({ balance: 0 }); assert.match(poor, /電池不夠，看看怎麼拿電池/); assert.doesNotMatch(poor, /開始召喚/);
});

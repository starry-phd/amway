import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const WEB = new URL('../app/web/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, WEB), 'utf8');
const code = readdirSync(WEB, { recursive: true }).map(String).filter(name => /\.tsx?$/.test(name));

/** 後台，和只有擁有者看得到的編輯視窗，不算前台。 */
const BACKSTAGE = /^features\/(?:manage|studio)\/|\/admin\/|Admin\.tsx$|^features\/about\/Changelog\.tsx$/;
/** 這幾個檔案也有視窗，但會再問一次的按鈕是放在頁面上，不在視窗裡。 */
const ASKED_ON_PAGE = ['features/team/Team.tsx', 'features/me/AvatarEditor.tsx'];

test('前台操作最多一層：視窗裡面不再跳另一個視窗，刪除和送電池都在原地確認', () => {
  for (const file of code) {
    if (BACKSTAGE.test(file) || ASKED_ON_PAGE.includes(file) || file.startsWith('ui/')) continue;
    if (/<Sheet\b/.test(read(file))) assert.doesNotMatch(read(file), /\bconfirm\(/, `${file}：視窗裡要用 ConfirmHere 原地確認（擁有者 2026-12-25 指定）`);
  }
  for (const file of ['features/keywords/Keywords.tsx', 'features/comments/CommentItem.tsx', 'features/history/History.tsx']) {
    assert.match(read(file), /<ConfirmHere [^>]*\bdanger\b/, file);
    assert.doesNotMatch(read(file), /<Sheet\b/, `${file}：直接在頁面上做，不開視窗`);
  }
  assert.match(read('features/battery/GiftSheet.tsx'), /<ConfirmHere yes=\{`確定送 /);
  // 抽卡是全螢幕視窗：抽到要解鎖的，在原地問、原地解鎖。每一款都用同一個按鈕
  assert.match(read('features/lucky/Listen.tsx'), /<ConfirmHere yes="確定解鎖"/);
  for (const file of code.filter(file => /<Bonus bonus=/.test(read(file)))) { assert.match(read(file), /<Listen track=/, file); assert.doesNotMatch(read(file), />現在就聽</, file); }
});

test('錄音卡片：收藏、分享、講師都直接按，沒有「更多」選單', () => {
  const skins = readdirSync(new URL('skins/', WEB), { withFileTypes: true }).filter(item => item.isDirectory() && item.name !== 'kit').map(item => item.name);
  for (const id of skins) {
    const cards = code.filter(file => file.startsWith(`skins/${id}/`)).map(read).filter(text => text.includes('<CardSave '));
    assert.equal(cards.length, 1, `${id} 的卡片要有收藏`);
    assert.match(cards[0], /<CardActs |<CardShare /, `${id} 的卡片要有分享`);
    assert.match(cards[0], /<CardBy |<CardNames /, `${id} 的講師名字要點得進去`);
  }
  for (const file of code.filter(file => file.startsWith('skins/') || file === 'features/shared/TrackCard.tsx')) assert.doesNotMatch(read(file), /EllipsisVertical|TrackMenu/, file);
  assert.match(read('skins/kit/card.tsx'), /CardShare = .+\(!track\.isVip \|\| track\.canEdit\) &&/, '私密錄音只有上傳者能分享');
  assert.match(read('features/speakers/Speaker.tsx'), /首頁不要出現/, '不想看到哪位講師，到他的頁面設定');
});

test('安裝提醒只有一個視窗，iPhone、iPad 一跳出來就是圖解', () => {
  const ask = read('install/InstallAsk.tsx');
  assert.equal(code.filter(file => file.startsWith('install/')).map(read).join('').match(/<dialog\b/g)?.length, 1);
  assert.match(ask, /view: isIos\(\) \? 'steps' : 'ask', must: true/);
  assert.match(ask, /onCancel=\{event => \{ if \(must\) event\.preventDefault\(\); \}\}/, '自己跳出來的一定要按按鈕才能繼續（擁有者 2026-12-24 指定）');
});

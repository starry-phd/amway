import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { Card, Field, Page, Sheet, Switch, Tip } from '../app/web/ui';

const HELP = '這是功能說明';

test('功能說明都收在驚嘆號裡，不直接寫在畫面上', () => {
  const places = {
    開關: h(Switch, { label: '音效', hint: HELP, checked: true, onChange() {} }),
    欄位: h(Field, { label: '語言', hint: HELP, children: props => h('input', props) }),
    卡片: h(Card, { title: '錄音檔', hint: HELP, children: '內容' }),
    頁面: h(Page, { title: '介面設定', hint: HELP, children: '內容' })
  };
  for (const [name, element] of Object.entries(places)) {
    const page = html(element);
    assert.ok(!page.includes(HELP), `${name}：說明不該直接出現`);
    assert.equal(page.match(/class="ui-tip"/g)?.length, 1, `${name}：要有一個自己的驚嘆號`);
    assert.match(page, /aria-label="[^"]+的說明"/, `${name}：螢幕報讀要知道是哪一項的說明`);
  }
});

test('點開關那一列是切換開關，不是打開驚嘆號', () => {
  const page = html(h(Switch, { label: '省電模式', hint: HELP, checked: false, onChange() {} }));
  const [, target] = page.match(/<label for="([^"]+)"/) ?? [], [, input] = page.match(/<input id="([^"]+)"[^>]*role="switch"/) ?? [];
  assert.ok(target, '沒寫 for，瀏覽器會把點擊送給 label 裡第一個按鈕，也就是驚嘆號'); assert.equal(target, input);
  // 其他地方也一樣：label 裡面，驚嘆號或按鈕排在要點的東西前面，就一定要指名
  const WEB = new URL('../app/web/', import.meta.url);
  for (const file of readdirSync(WEB, { recursive: true }).map(String).filter(name => name.endsWith('.tsx')))
    for (const [label] of readFileSync(new URL(file, WEB), 'utf8').matchAll(/<label\b[\s\S]*?<\/label>/g)) {
      const first = label.match(/<(Tip|button|Button|input|select|textarea|Input|Select|Textarea)\b/)?.[1];
      if (/^(Tip|button)$/i.test(first ?? '')) assert.match(label, /^<label[^>]*htmlFor=/, `${file}：${label.slice(0, 80)}`);
    }
});

test('金額、剩幾次、錯誤要直接看得到，不能藏進驚嘆號', () => {
  assert.match(html(h(Switch, { label: '產生逐字稿', note: '需付費，最高 US$0.05', checked: true, onChange() {} })), /需付費/);
  assert.match(html(h(Field, { label: '問題', note: '今天還能試 3 次', children: props => h('input', props) })), /還能試 3 次/);
  assert.match(html(h(Field, { label: '密碼', note: '今天還能試 3 次', error: '密碼太短', children: props => h('input', props) })), /密碼太短/);
});

test('沒有說明就沒有驚嘆號', () => {
  assert.doesNotMatch(html(h(Switch, { label: '自動播放', checked: false, onChange() {} })), /ui-tip/);
  assert.match(html(h(Tip, { about: '離線播放', children: HELP })), /aria-expanded="false"/);
  assert.equal(html(h(Sheet, { open: false, onClose() {}, title: '選單', hint: HELP, children: '' })), '');
});

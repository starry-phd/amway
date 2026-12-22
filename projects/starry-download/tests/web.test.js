import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import test from 'node:test';
import {example, guide} from '../web/js/apidoc.js';
import {findUrl, platformOf, PLATFORMS} from '../web/js/platforms.js';
import {splitCaption} from '../web/js/youtube.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('shared text yields the supported link', () => {
  assert.equal(findUrl('【看這個】https://weixin.qq.com/sph/AAes3OFGNS，超好看'), 'https://weixin.qq.com/sph/AAes3OFGNS');
  assert.equal(findUrl('部落格 https://example.org/a 影片 https://youtu.be/abc?si=1'), 'https://youtu.be/abc?si=1');
  assert.equal(findUrl('沒有連結'), '');
  assert.equal(platformOf('https://m.youtube.com/watch?v=1').name, 'YouTube');
  assert.equal(platformOf('https://youtube.com.evil.example/x'), null);
});

test('browser and server support the same hosts', () => {
  const server = [...read('server/platforms.py').split('HOSTS = {')[1].split('\n}')[0].matchAll(/'([a-z0-9.-]+\.[a-z.]+)'/g)].map(match => match[1]);
  const web = PLATFORMS.flatMap(({hosts}) => hosts).filter(host => host !== 'weixin.qq.com');
  assert.deepEqual(web.sort(), server.sort());
});

test('captions split into a title and full description', () => {
  assert.deepEqual(splitCaption('\n 第一行 #標籤\n第二行 <b>'), {title: '第一行', description: '第一行 #標籤\n第二行 b'});
  assert.equal(splitCaption('#只有標籤 #第二個').title, '#只有標籤');
  assert.equal(Array.from(splitCaption('字'.repeat(200)).title).length, 100);
});

test('every file and icon the page refers to exists', () => {
  const html = read('web/index.html') + read('web/settings.html');
  const scripts = readdirSync(new URL('../web/js/', import.meta.url)).map(name => read(`web/js/${name}`)).join('\n');
  for (const [, path] of html.matchAll(/(?:href|src)="(\/[^"#]+)"/g)) assert.ok(['', '.html'].some(end => existsSync(new URL(`../web${path}${end}`, import.meta.url))), path);
  for (const {icon} of PLATFORMS) assert.ok(existsSync(new URL(`../web/platforms/${icon}.svg`, import.meta.url)), icon);
  for (const [, name] of scripts.matchAll(/(?:icon|panelButton)\('([a-z]+)'/g)) assert.match(html, new RegExp(`id="i-${name}"`));
  assert.doesNotMatch(html, /<script(?![^>]*src=)|\sstyle="|\son[a-z]+="/, '內容安全政策不允許行內程式與樣式');
});

test('the documented API example is valid code', () => {
  assert.doesNotThrow(() => new Function(example('https://download.starry.phd', 'k')));
  assert.ok(guide('https://download.starry.phd', 'k').includes(example('https://download.starry.phd', 'k')));
});

import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import test from 'node:test';
import {example, guide} from '../web/js/apidoc.js';
import {capturedUrl, findUrl, isTemporary, platformOf, PLATFORMS} from '../web/js/platforms.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('shared text yields the supported link', () => {
  assert.equal(findUrl('【看這個】https://weixin.qq.com/sph/AAes3OFGNS，超好看'), 'https://weixin.qq.com/sph/AAes3OFGNS');
  assert.equal(findUrl('部落格 https://example.org/a 影片 https://youtu.be/abc?si=1'), 'https://youtu.be/abc?si=1');
  assert.equal(findUrl('沒有連結'), '');
  assert.equal(platformOf('https://m.youtube.com/watch?v=1').name, 'YouTube');
  assert.equal(platformOf('https://youtube.com.evil.example/x'), null);
});

test('data copied from res-downloader becomes a usable link', () => {
  const item = {Id: 'a', Url: 'https://finder.video.qq.com/251/20302/stodownload?encfilekey=K&token=T', DecodeKey: '2136343393', Classify: 'video',
    Description: "《大健康 100%》 it's #健康\n第二行", CoverUrl: 'http://wxapp.tc.qq.com/251/c?token=A&idx=1', OtherData: {wx_file_formats: 'xWT111#xWT112'}};
  const copied = encodeURIComponent(JSON.stringify(item));
  const url = findUrl(`${copied}\n`);
  assert.equal(url, capturedUrl(JSON.stringify(item)));
  const [media, extra] = url.split('#');
  assert.equal(media, item.Url);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(extra)), {key: item.DecodeKey, title: item.Description, cover: item.CoverUrl, formats: 'xWT111,xWT112'});
  assert.equal(findUrl(url), url, '放進輸入框後再讀一次要得到同一個網址');
  assert.ok(isTemporary(url) && !isTemporary('https://weixin.qq.com/sph/abc') && !isTemporary('https://youtu.be/a'));
  for (const bad of [{...item, Url: 'https://evil.example/a?token=T'}, {...item, Classify: 'image'}, {}]) assert.equal(capturedUrl(encodeURIComponent(JSON.stringify(bad))), '');
  assert.equal(findUrl('%7Bbroken'), '');
});

test('data copied from res-downloader 4.0 becomes the same kind of link', () => {
  const item = {id: 'r1', groupKey: 'wechat:video:feed:1', kind: 'media.video', title: '《大健康》 #健康', coverUrl: 'http://wxapp.tc.qq.com/251/c?token=A',
    tracks: [{id: 'video-primary', role: 'video', url: 'https://finder.video.qq.com/251/20302/stodownload?encfilekey=K&token=T', processors: [{type: 'plugin-wasm', options: {processor: 'isaac64-prefix', seed: '2136343393'}}]}],
    metadata: {'wechat.fileFormats': ['xWT111', 'xWT112'], createdAt: 1797807604000}};
  const copy = value => findUrl(encodeURIComponent(JSON.stringify(value)));
  const [media, extra] = copy(item).split('#');
  assert.equal(media, item.tracks[0].url);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(extra)), {key: '2136343393', title: item.title, cover: item.coverUrl, formats: 'xWT111,xWT112', time: '1797807604'});
  // 沒有加密、沒有版本清單也要能用；圖片、直播與其他網站的不收。
  assert.match(copy({...item, metadata: {}, tracks: [{...item.tracks[0], processors: []}]}), /#key=&title=[^]+&formats=$/);
  for (const bad of [{...item, kind: 'media.image'}, {...item, kind: 'stream.live'}, {...item, tracks: []}, {...item, tracks: [{...item.tracks[0], url: 'https://evil.example/a?token=T'}]}]) assert.equal(capturedUrl(encodeURIComponent(JSON.stringify(bad))), '');
});

test('browser and server support the same hosts', () => {
  const server = [...read('server/platforms.py').split('HOSTS = {')[1].split('\n}')[0].matchAll(/'([a-z0-9.-]+\.[a-z.]+)'/g)].map(match => match[1]);
  const web = PLATFORMS.flatMap(({hosts}) => hosts).filter(host => !host.endsWith('qq.com'));
  assert.deepEqual(web.sort(), server.sort());
});

test('every file and icon the page refers to exists', () => {
  const html = read('web/index.html') + read('web/settings.html') + read('web/accounts.html') + read('web/videos.html') + read('web/playlists.html') + read('web/sort.html') + read('web/rewrite.html');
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

test('every window that lists a cost asks once more before using quota', () => {
  // 擁有者 2026-12-26 指定：按了確認以後，再跳一次視窗寫出上傳次數、點數、LBC 各會用掉多少、還剩多少。
  for (const file of readdirSync(new URL('../web/js/', import.meta.url)).filter(name => name.endsWith('.js') && name !== 'cost.js')) {
    const code = read(`web/js/${file}`).replace(/^import .*$/gm, ''), times = pattern => (code.match(pattern) || []).length;
    assert.ok(times(/\b(?:agreeToSpend|spendTable)\(/g) >= times(/\bcostBox\(/g), `${file}：有 costBox() 的視窗，送出前要呼叫 agreeToSpend()`);
  }
  assert.match(read('web/js/cost.js'), /if \(await agreeToSpend\(cost\)\) \{ await run\(\)[^]+costBox\(cost\), h\('div'/, 'confirmCost()：第一個視窗就要列出，按了再確認一次');
});

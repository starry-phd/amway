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

const { SKINS, DEFAULT_SKIN } = await import('../app/web/skins/registry');
const { skin, startSkin, chooseSkin, freshSkins, part, RANDOM } = await import('../app/web/skins/runtime');
/** 測試環境讀不了樣式檔，真的介面都載不起來，剛好就是「下載失敗」。這裡指定哪幾款下載得到，換成什麼都不畫的假介面。 */
const real = new Map(SKINS.map(({ id, load }) => [id, load]));
const online = (...ids: string[]) => { for (const item of SKINS) item.load = ids.includes(item.id) ? async () => ({ default: { parts: {}, dark: false, paint: { light: '#fff', dark: '#000' }, mount: () => () => {}, welcome() {}, aroundNav() {} } as never }) : real.get(item.id)!; };

test('每一款介面都登記完整，資料夾和代碼一致', () => {
  const ids = SKINS.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes(DEFAULT_SKIN));
  for (const { id, name, slogan } of SKINS) {
    assert.ok(name && slogan, id);
    assert.ok(existsSync(new URL(`skins/${id}/index.ts`, WEB)) && existsSync(new URL(`skins/${id}/Preview.tsx`, WEB)), id);
    // 每一款都有自己設計的錄音圖卡，而且用到才下載
    assert.match(read(`skins/${id}/index.ts`), /\n  poster: \(\) => import\('\.\/poster'\),/, id);
    const poster = read(`skins/${id}/poster.ts`);
    for (const fact of ['title', 'speaker', 'summary', 'sharer', 'note', 'link', 'warm']) assert.match(poster, new RegExp(`\\b${fact}\\b`), `${id} 的圖卡少了 ${fact}`);
    assert.doesNotMatch(poster, /\.filter = /, 'iPhone 的畫布不能用 filter');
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

test('選過才算選過；記得住；下載失敗先用別款頂著，全部失敗才算失敗', async () => {
  assert.equal(skin.get().chosen, false);
  online();
  await assert.rejects(startSkin(), '每一款都下載不到：交給 main.tsx 重試');
  online('ink');
  await startSkin();
  assert.equal(skin.get().id, 'ink');
  assert.equal(root.dataset.skin, 'ink');
  assert.equal(disk.has('echo_skin'), false, '沒有選就不能記住，下次還要再試預設那款');
  await assert.rejects(chooseSkin('cosmos'));
  assert.equal(skin.get().chosen, false);
  await chooseSkin('ink');
  assert.equal(disk.get('echo_skin'), '"ink"');
  assert.equal(skin.get().chosen, true);
});

test('原本選的那款已經拿掉：先用預設那款，並請他重新選', async () => {
  const { skin: later, startSkin: start } = await (async () => { disk.clear(); disk.set('echo_skin', '"flat"'); disk.set('echo_skin_turns', '["ink","flat"]'); online(DEFAULT_SKIN); return import(`../app/web/skins/runtime?${'gone'}`) as Promise<typeof import('../app/web/skins/runtime')>; })();
  assert.equal(later.get().chosen, false, '沒選過才會出現選擇畫面');
  await start();
  assert.equal(later.get().id, DEFAULT_SKIN);
  assert.doesNotMatch(readFileSync(new URL('skins/registry.ts', WEB), 'utf8'), /'flat'|平面經典/, '擁有者 2026-12-24 指定徹底移除');
});

test('有新的介面就要重選一次；選過、沒選過、資料壞掉都不會亂問', async () => {
  const all = SKINS.map(({ id }) => id), set = (key: string, value: unknown) => disk.set(key, JSON.stringify(value));
  disk.clear();
  assert.deepEqual(freshSkins(), [], '沒選過的人走第一次的流程');
  set('echo_skin', 'cosmos');
  assert.deepEqual(freshSkins(), all.filter(id => id !== 'cosmos'), '以前選過、還沒有記錄的人');
  set('echo_skin_seen', all.filter(id => id !== 'ink'));
  assert.deepEqual(freshSkins(), ['ink']);
  skin.set({ chosen: true, fresh: ['ink'] });
  online('theatre');
  await chooseSkin('theatre');
  assert.deepEqual(skin.get().fresh, []);
  assert.deepEqual(freshSkins(), [], '選過就不再問');
  assert.deepEqual(JSON.parse(disk.get('echo_skin_seen')!), all);
  set('echo_skin_seen', 'x');
  assert.deepEqual(freshSkins(), all.filter(id => !['cosmos', 'theatre'].includes(id)));
  set('echo_skin_seen', [...all, '以前有過的']);
  assert.deepEqual(freshSkins(), [], '拿掉一款不用重問');
});

test('隨機：記得住、每次打開輪到下一款、沒下載成功就用上次那款', async () => {
  const all = SKINS.map(({ id }) => id), set = (key: string, value: unknown) => disk.set(key, JSON.stringify(value)), seen = () => JSON.parse(disk.get('echo_skin_turns')!);
  disk.clear();
  // 只剩紙雕沒輪過：一定輪到它
  online('paper');
  skin.set({ id: 'cosmos', chosen: false, random: false });
  set('echo_skin_turns', all.filter(id => id !== 'paper'));
  await chooseSkin(RANDOM);
  assert.equal(disk.get('echo_skin'), '"random"');
  assert.deepEqual([skin.get().id, skin.get().random, skin.get().chosen], ['paper', true, true]);
  assert.equal(seen().at(-1), 'paper');
  assert.deepEqual(freshSkins(), [], '選隨機也算選過');
  // 再按一次一定會換成別款；換不成就維持原狀，不會記成已經輪過
  const before = disk.get('echo_skin_turns');
  await assert.rejects(chooseSkin(RANDOM));
  assert.equal(disk.get('echo_skin_turns'), before);
  // 打開網站：輪到的那款沒下載成功，用上次那款
  skin.set({ id: 'cosmos' });
  await startSkin();
  assert.deepEqual([skin.get().id, disk.get('echo_skin'), disk.get('echo_skin_turns')], ['paper', '"random"', before]);
  // 有新的一款，選隨機的會員一樣會被問一次
  set('echo_skin_seen', all.filter(id => id !== 'ink'));
  assert.deepEqual(freshSkins(), ['ink']);
  // 記錄壞掉也不會打不開；改選某一款就不再隨機
  set('echo_skin_turns', 'x');
  await startSkin();
  assert.equal(skin.get().id, 'paper');
  await chooseSkin('paper');
  assert.deepEqual([skin.get().random, disk.get('echo_skin')], [false, '"paper"']);
});

test('零件：由目前這款介面提供，每一款都要做齊', () => {
  const Art = part('CrownArt'), html = () => renderToStaticMarkup(createElement(Art, {}));
  const wear = (parts: object) => skin.set({ module: { ...skin.get().module, parts: parts as never } });
  wear({});
  assert.equal(html(), '', '介面還沒載入完，什麼都不畫');
  wear({ CrownArt: () => createElement('b', null, '立體') });
  assert.equal(html(), '<b>立體</b>');
  const names = [...read('skins/types.ts').match(/export type SkinParts = \{([\s\S]*?)\n\};/)![1].matchAll(/^  (\w+): /gm)].map(match => match[1]);
  assert.equal(names.length, 9);
  for (const { id } of SKINS) { const parts = read(`skins/${id}/index.ts`).match(/^  parts: \{(.+)\},$/m)![1]; for (const name of names) assert.match(parts, new RegExp(`\\b${name}\\b`), `${id} 少了 ${name}`); }
});

test('換成別款後，原本那款的樣式不會留下影響', () => {
  const files = readdirSync(WEB, { recursive: true }).map(String).filter(name => name.endsWith('.css'));
  const names = files.flatMap(file => [...read(file).matchAll(/@keyframes ([\w-]+)/g)].map(match => match[1]));
  assert.deepEqual(names.filter((name, i) => names.indexOf(name) !== i), [], '兩個動畫同名會互相蓋掉');
  // 每一條規則不是寫在自己的 [data-skin] 底下，就是只有自己那一款的類別
  const mine = (id: string, short: string) => new RegExp(`^(?:html\\[data-skin=${id}\\]|\\.${short}p?\\b)`);
  const own: Record<string, RegExp> = {
    kit: /^(?:html\[data-lite\] |\[data-[\w-]+(?:=[\w-]+)?\] > )?\.(?:shell|kc|show|hall|stand|veil|drop|lead)\b/,
    theatre: mine('theatre', 'th'), neon: mine('neon', 'ne'), vinyl: mine('vinyl', 'vi'), clay: mine('clay', 'cl'), paper: mine('paper', 'pa'), simple: mine('simple', 'si'),
    cosmos: /^(?:html\[data-(?:skin=cosmos|lite)\]|\.(?:cosmos|star|ring|orb|orbit|medal|podium|cell|crown-art|tilting)\b)/,
    ink: /^(?:html\[data-skin=ink\]|(?:html\[data-lite\] |\[data-open\] )?\.(?:ink|ip)-?)/
  };
  const mineToo = files.filter(name => /^skins\/\w+\//.test(name) && !/^skins\/cosmos\/|\/fonts\//.test(name)).map(name => name.slice(6));
  for (const file of ['cosmos/cosmos.css', ...mineToo]) {
    const id = file.split('/')[0];
    const css = read(`skins/${file}`).replace(/\/\*[\s\S]*?\*\//g, '');
    let depth = 0, text = '';
    const selectors: string[] = [], stack: string[] = [];
    for (const letter of css) {
      if (letter === '{') { const head = text.trim(); if (!stack.some(item => !/^@(media|supports|layer|container)/.test(item))) selectors.push(head); stack.push(head); depth += 1; text = ''; }
      else if (letter === '}') { stack.pop(); depth -= 1; text = ''; }
      else if (letter === ';') text = '';
      else text += letter;
    }
    assert.equal(depth, 0, file);
    assert.deepEqual(selectors.filter(head => !head.startsWith('@') && !head.split(/,(?![^(]*\))/).every(one => own[id].test(one.trim()))), [], file);
  }
});

test('至尊簡約：字和別款一樣大、只有一個重點色、每一種字都看得清楚', () => {
  const css = read('skins/simple/simple.css').replace(/\/\*[\s\S]*?\*\//g, ''), all = [css, read('skins/simple/summon/summon.css')].join();
  assert.doesNotMatch(css, /html\[data-skin=simple\][^{]*\{[^{}&]*font-size|& \.text-(?:sm|xs) \{/, '字的大小和其他款一樣，不另外放大（擁有者 2026-12-25 指定）');
  assert.match(css, /--spacing: min\(\.25rem, 4px\)/, '字放大時只放大字；框和間距跟著變大，「播放」會被擠到畫面外（擁有者 2026-12-24 回報）');
  assert.match(css, /\.si-lead-photo \{[^}]*aspect-ratio: 1;/, '首頁的照片不裁切，臉才會完整');
  assert.doesNotMatch(css, /text-wrap: (?:balance|pretty|wrap)/, '要寫 text-wrap-style，不然會把「不換行」的字拆成兩行');
  assert.doesNotMatch(all, /url\(|radial-gradient|conic-gradient\(|backdrop-filter/, '不花俏：沒有背景圖和光暈');
  // WCAG 的對比：一般的字至少 7（AAA）
  const light = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  const contrast = (a: string, b: string) => { const [low, high] = [light(a), light(b)].sort((x, y) => x - y); return (high + .05) / (low + .05); };
  const blocks = [...css.matchAll(/--page: [^}]+/g)].map(([block]) => Object.fromEntries([...block.matchAll(/--(page|surface|sunken|tint|ink|muted): (#\w{6})/g)].map(match => [match[1], match[2]])));
  assert.equal(blocks.length, 2, '淺色和深色');
  for (const colors of blocks) for (const text of ['ink', 'muted']) for (const back of ['page', 'surface', 'sunken', 'tint']) assert.ok(contrast(colors[text], colors[back]) >= 7, `${text} 在 ${back} 上：${contrast(colors[text], colors[back]).toFixed(1)}`);
  const red = css.match(/data-palette=rose\] \{ --brand: (#\w{6})/)![1];
  assert.ok(contrast('#ffffff', red) >= 6, '按鈕上的白字');
});

test('窄手機把字放大：錄音卡換成左欄照片、右欄給字，字級 1 倍不受影響', () => {
  const kit = read('skins/kit/card.css');
  const limit = Number(kit.match(/@container \(max-width: ([\d.]+)rem\)/)![1]);
  // 320px 寬、字級 1 倍，扣掉頁面兩邊各 1rem 是 18rem；390px、1.25 倍是 17.5rem
  assert.ok(limit > 17.5 && limit < 18, `${limit}rem`);
  assert.match(kit, /\.kc-title > a \{ -webkit-line-clamp: calc\(2 \+ \(var\(--font-zoom, 1\) - 1\) \* 30\)/, '字級 1 倍兩行，放大就完整寫出來');
  for (const { id } of SKINS) {
    const css = read(`skins/${id}/${id}.css`), parts = readdirSync(new URL(`skins/${id}/`, WEB)).includes('parts.tsx') ? read(`skins/${id}/parts.tsx`) : '';
    assert.doesNotMatch(css, /\.track-grid \{ grid-template-columns: 1fr/, `${id}：要寫 minmax(0, 1fr)，不然手機轉向後卡片會停在原來的寬度`);
    if (!parts.includes('<CardTitle') || id === 'simple') continue; // 至尊簡約有自己的排法
    assert.match(parts, /className="kc-slot /, `${id} 的卡片外層少了 kc-slot`);
    assert.ok(css.includes(`@container (max-width: ${limit}rem) {`), `${id} 要和 kit/card.css 用同一個寬度`);
    assert.doesNotMatch(css, /\.kc-title \{[^}]*padding-right/, `${id}：讓給「收藏」的寬度寫 --corner`);
  }
});

test('永遠沒有上方工具列：每一款、手機和電腦都只有底部選單', () => {
  const frames = [...readdirSync(new URL('skins/', WEB), { recursive: true }).map(name => `skins/${name}`).filter(name => /\/(?:Frame|shell)\.tsx$/.test(name))];
  assert.ok(frames.length === SKINS.length + 1, frames.join());
  for (const file of [...frames, 'shell/Layout.tsx']) {
    assert.doesNotMatch(read(file), /<header|top-bar|打開選單/, `${file} 不可以有上方工具列（擁有者 2026-12-24 指定永遠移除）`);
    assert.doesNotMatch(read(file), /lg:hidden|max-lg:/, `${file} 的底部選單在電腦上也要看得到，那是唯一的選單`);
  }
  for (const file of ['skins/kit/shell.tsx', 'skins/cosmos/Frame.tsx', 'skins/ink/Frame.tsx']) { assert.match(read(file), /<Layout dock=/, file); assert.match(read(file), /aria-label="底部選單"/, file); }
  for (const file of readdirSync(WEB, { recursive: true }).map(String).filter(name => name.endsWith('.css'))) assert.doesNotMatch(read(file), /\.(?:shell-top|shell-bar|cosmos-top|ink-top|top-bar)\b/, file);
});

test('「我的」是主選單：底部選單上沒有的頁面都在這裡，訪客也打得開', () => {
  const me = read('features/me/Me.tsx'), dock = read('skins/kit/dock.ts');
  for (const page of ['settings', 'battery', 'history', 'favorites', 'card', 'team', 'speakers', 'crowns', 'studio', 'manage', 'guide', 'changelog']) assert.match(me, new RegExp(`<Row href=\\{to\\.${page}\\}`), `「我的」少了 ${page}`);
  for (const need of ['<Appearance />', 'install()', 'askLogin()', 'logout()', 'formatBatteries(me.batteries)', 'author.open']) assert.ok(me.includes(need), `「我的」少了 ${need}`);
  assert.match(dock, /id: 'me', label: '我的', icon: User, href: to\.me \}/, '訪客按「我的」也要進得去，不是跳出登入');
  for (const page of ['home', 'rankings', 'notifications']) assert.match(dock, new RegExp(`href: (?:me \\? )?to\\.${page}\\b`), `底部選單少了 ${page}`);
});

test('字型：有授權檔，登記的檔案都在，不連到外面', () => {
 for (const path of ['ink/fonts', ...readdirSync(new URL('skins/kit/fonts/', WEB)).map(name => `kit/fonts/${name}`)]) {
  const folder = new URL(`skins/${path}/`, WEB), files = readdirSync(folder), css = read(`skins/${path}/${files.find(name => name.endsWith('.css'))}`);
  assert.ok(files.includes('OFL.txt'));
  const listed = [...css.matchAll(/url\(["']?\.\/([^"')]+)/g)].map(match => match[1]);
  assert.deepEqual([...new Set(listed)].sort(), files.filter(name => name.endsWith('.woff2')).sort());
  assert.doesNotMatch(css, /https?:/, path);
 }
});

test('水墨款：龍盤著的時候骨架完整，接起來沒有斷開', async () => {
  const { coiled, GAP, JOINTS } = await import('../app/web/skins/kit/dragon');
  for (const size of [20, 60]) {
    const joints = coiled(200, 300, size);
    assert.equal(joints.length, JOINTS);
    for (let i = 1; i < joints.length; i += 1) { const far = Math.hypot(joints[i].x - joints[i - 1].x, joints[i].y - joints[i - 1].y); assert.ok(far > size * GAP * .7 && far < size * GAP * 1.4, `${size} 第 ${i} 節：${far}`); }
  }
});

test('每一區都認得出來，背景和換頁才會跟著換', async () => {
  const { areaOf } = await import('../app/web/skins/kit/areas');
  const areas = ['/', '/rankings', '/track/abc', '/speakers', '/me', '/settings'].map(areaOf);
  assert.equal(areas[0], 'home');
  assert.ok(areas.every(Boolean) && new Set(areas).size >= 5, areas.join());
});

test('每個獎銜都有寶石色', async () => {
  const { gemOf } = await import('../app/web/skins/kit/gems');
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

test('選介面的預覽圖不放文字說明，至尊簡約用版面畫出來', () => {
  const preview = read('skins/simple/Preview.tsx').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(preview, /[\u4e00-\u9fff]|<text/, '擁有者 2026-12-25 指定：預覽圖不要有文字');
});

test('錄音只有一層：沒有放大的播放器，也沒有上一場、下一場和整個系列', () => {
  for (const gone of ['player/PlayerSheet.tsx', 'features/track/series.ts']) assert.ok(!existsSync(new URL(gone, WEB)), gone);
  const page = ['features/track/TrackPage.tsx', 'features/track/Hero.tsx', 'features/track/Listen.tsx', 'features/track/Side.tsx', 'player/Controls.tsx', 'player/MiniPlayer.tsx'].map(read).join('\n');
  assert.doesNotMatch(page, /上一場|>下一場|整個系列/, '擁有者 2026-12-25 指定移除');
  assert.doesNotMatch(read('player/lockScreen.ts'), /nexttrack|previoustrack/);
  assert.match(read('features/transcript/TranscriptPanel.tsx'), /allowed = Boolean\(useMe\(\)\?\.canEditTranscripts\) && track\.access === 'play';[\s\S]*useTranscript\(track\.id, allowed && \(open \|\| !track\.hasTranscript\)\)/, '逐字稿只給指定的人，收著的時候不讀內容');
});

test('問 AI 是主打：首頁、錄音頁、「我的」第一列都有，留言框預設問 AI', () => {
  assert.match(read('features/home/Home.tsx'), /<AskBar /);
  assert.match(read('features/track/Hero.tsx'), /<Listen track=\{track\}><AskButton /);
  assert.match(read('features/me/Me.tsx'), /<nav aria-label="主選單"[^>]*>\s*<Row href=\{to\.ask\}/);
  assert.match(read('features/track/TrackPage.tsx'), /linked === 'comments' \? 'note' : 'ask'/);
});

test('小手機：按鈕的字不從中間折斷，播放列放不下的標題會自己移動，搜尋框的提示不被切掉', () => {
  assert.match(read('ui/index.tsx'), /ui-btn ui-btn-\$\{variant\}[^`]*break-keep/);
  assert.match(read('ui/index.tsx'), /<footer className="flex flex-wrap [^"]*\[&>\.ui-btn\.w-full\]:flex-1/, '視窗底部兩個按鈕平分，放不下就換行');
  assert.match(read('player/MiniPlayer.tsx'), /<Sliding>\{track\.title\}<\/Sliding>/);
  assert.match(read('features/shared/SearchBox.tsx'), /text \? 'pr-12' : 'pr-4'/, '沒有打字時不必留清除按鈕的位置');
});

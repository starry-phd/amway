/**
 * 更新影片資訊：已經上傳的影片勾選一批，把標題、說明、標籤、封面換成現在的「欄位對應」。影片不重新上傳，網址不變。
 * 按「更新這些」會先列出會改什麼、改完的樣子，確認了才送出；之後由伺服器在背景一支一支改，見 worker/rewrite.js。
 */
import {loadSession, setupTheme} from './account.js';
import {api} from './api.js';
import {$, busy, button, clock, day, dialog, h, icon, keepFresh, sign, term, tip, toast} from './dom.js';
import {outcome} from './fields-card.js';
import {fill} from './fields.js';
import {PLATFORMS} from './filters.js';
import {lane, LOGOS} from './sync-card.js';

const STATES = {old: '可更新', fresh: '已最新', waiting: '更新中', failed: '失敗'};
const LOOKS = {old: 'waiting', fresh: 'done', waiting: 'working', failed: 'failed'};
const PAGE = 60;
/** YouTube 一天的額度大約能改幾支。換封面要多花一倍。上傳也用同一份額度，所以抓少一點。 */
const YOUTUBE_PER_DAY = {true: 90, false: 180};
const count = number => number.toLocaleString();
const logo = (name, label = '') => h('img', {src: `/platforms/${LOGOS[name]}.svg`, alt: label, title: label, width: 20, height: 20});
/** 一支影片整體算哪一種：最需要注意的優先。 */
const stateOf = ({platforms}) => ['failed', 'waiting', 'old'].find(name => Object.values(platforms).some(({state}) => state === name)) || 'fresh';

/** 確認視窗：選要改哪些平台、要不要換封面，並看得到改完的樣子。run 收到 {platforms, cover}。 */
function confirmRewrite(source, chosenVideos, run) {
  const videos = [...chosenVideos].sort((one, two) => Object.keys(two.platforms).length - Object.keys(one.platforms).length); // 傳到最多平台的先當範例
  const {fields, extras} = source.settings, names = Object.keys(PLATFORMS).filter(name => videos.some(({platforms}) => platforms[name]));
  const inputs = names.map(name => h('input', {type: 'checkbox', value: name, checked: true, onchange: () => draw()})), picked = () => inputs.filter(({checked}) => checked).map(({value}) => value);
  const cover = h('input', {type: 'checkbox', checked: true, onchange: () => draw()}), covers = h('label', {className: 'check'}, cover, '封面也一起換', tip('封面也一起換', '換成雲端硬碟裡那支影片旁邊的 -cover 圖檔。', 'YouTube 換封面要多花一倍的額度。封面沒有要改時可以不勾，一天能更新的支數會多一倍。'));
  const effects = h('ul', {className: 'effects'}), tabs = h('div', {className: 'tabs', role: 'tablist'}), title = h('strong'), result = h('dl', {className: 'outcome'});
  let shown = names[0], index = 0, sample = null;
  const other = button('看下一支', () => busy(other, () => load(index + 1)), 'btn small');
  const yes = button('', () => busy(yes, async () => { await run({platforms: picked(), cover: cover.checked}); node.close(); }), 'btn sun');

  function draw() {
    const chosen = picked(), youtube = chosen.includes('youtube') ? videos.filter(({platforms}) => platforms.youtube).length : 0, days = Math.ceil(youtube / YOUTUBE_PER_DAY[cover.checked && fields.youtube.includes('cover')]);
    const here = videos[index], open = chosen.filter(name => here.platforms[name]);
    yes.disabled = !chosen.length;
    yes.textContent = chosen.length ? `確認更新 ${count(videos.filter(({platforms}) => chosen.some(name => platforms[name])).length)} 支` : '至少選一個平台';
    covers.hidden = !chosen.some(name => fields[name].includes('cover'));
    effects.replaceChildren(...[
      '平台上現在的標題、說明、標籤和日期，會被蓋掉，換成最新的「欄位對應」。你在平台上自己改過的也會蓋掉。',
      '影片不重新上傳。網址、觀看次數、誰看得到、播放清單都不變。',
      days > 1 && `YouTube 每天有額度，和上傳共用，大約要 ${days} 天，會自動接著改。`,
      '不花錢，關掉網頁也會繼續。',
    ].filter(Boolean).map(line => h('li', {}, line)));
    if (!open.includes(shown)) shown = open[0] || shown;
    tabs.replaceChildren(...open.map(name => h('button', {type: 'button', role: 'tab', 'aria-selected': String(name === shown), onclick: () => { shown = name; draw(); }}, logo(name), PLATFORMS[name])));
    title.textContent = here.title;
    result.hidden = !sample || !open.length;
    if (!result.hidden) result.replaceChildren(...outcome(shown, fill(shown, fields[shown], sample, extras[shown]), cover.checked ? '換成雲端硬碟裡的' : '不換'));
  }
  const load = async next => {
    index = next % videos.length;
    ({sample} = await api(`/api/sync/${source.id}/fields?id=${videos[index].id}`));
    draw();
  };
  const node = dialog(`更新 ${count(videos.length)} 支影片的資訊`,
    h('fieldset', {className: 'chips even'}, h('legend', {}, '更新哪些平台'), inputs.map(input => h('label', {className: 'chip tick'}, input, h('span', {}, icon('check'), `${PLATFORMS[input.value]} ${count(videos.filter(({platforms}) => platforms[input.value]).length)} 支`)))), covers, effects,
    h('section', {className: 'preview'}, h('h3', {}, '更新後的樣子'), h('div', {className: 'sum-line'}, title, videos.length > 1 && other), tabs, result),
    h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
  node.classList.add('renewing');
  draw();
  load(0).catch(error => toast(error.message, 'bad'));
}

function rewriter(sources, wanted) {
  let source = sources.find(({id}) => id === wanted.get('source')) || sources[0], data = null, view = '', asked = 0, shown = [], drawn = 0, readAt = 0, typing;
  const ticked = new Set(), path = () => `/api/sync/${source.id}/rewrite`;

  const account = h('select', {'aria-label': '同步帳號', hidden: sources.length < 2, onchange: () => { source = sources.find(({id}) => id === account.value); void load(); }}, sources.map(({id, name}) => h('option', {value: id}, name)));
  account.value = source.id;
  const tabs = h('div', {className: 'states', role: 'group', 'aria-label': '依狀況篩選'});
  const words = h('input', {type: 'search', placeholder: '搜尋標題', 'aria-label': '搜尋影片', enterKeyHint: 'search', oninput: () => { clearTimeout(typing); typing = setTimeout(draw, 250); }});
  const group = h('select', {'aria-label': '分類', onchange: () => draw()});
  const all = h('input', {type: 'checkbox', onchange: () => { for (const {id} of shown) if (all.checked) ticked.add(id); else ticked.delete(id); draw(false); }});
  const allText = h('span', {role: 'status'}), allRow = h('label', {className: 'check all', hidden: true}, all, allText);
  const list = h('ul', {className: 'sorting'}), empty = h('p', {hidden: true}), end = h('li', {className: 'end', 'aria-hidden': 'true'});

  // ---------- 進度 ----------
  const headline = h('strong'), detail = h('p'), lanes = h('ul', {className: 'lanes', 'aria-label': '各平台的進度'});
  const act = (body, message) => async event => busy(event.currentTarget, async () => { data = await api(path(), body); toast(message); draw(false); });
  const stop = button('停止', event => confirm('停止更新？已經改好的會保留，還沒改的不改了。') && act({action: 'stop'}, '已經停止')(event), 'btn small'), retry = button('', act({action: 'retry'}, '幾分鐘內就會開始'), 'btn small');
  const live = h('div', {className: 'live', role: 'status'}, h('i', {'aria-hidden': 'true'}), h('div', {}, headline, detail), h('div', {className: 'row'}, stop, retry));
  const status = h('section', {className: 'box', hidden: true}, live, lanes);
  function drawProgress() {
    const now = data?.progress;
    status.hidden = !now;
    if (!now) return;
    const {total, done, failed, left, platforms, pauses} = now, held = name => pauses.find(({platform}) => platform === name), waiting = Object.entries(platforms).filter(([, one]) => one.total > one.done + one.failed), stuck = left > 0 && (held('') || waiting.every(([name]) => held(name)));
    const until = pause => new Date(pause.until).toLocaleString('zh-TW', {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'});
    live.dataset.tone = left ? stuck ? 'wait' : 'work' : failed ? 'bad' : 'done';
    headline.textContent = left ? stuck ? '先休息，會自動接著更新' : `正在更新 ${count(done + failed)}／${count(total)}` : failed ? `更新完了，${count(failed)} 項沒有成功` : '都更新好了';
    detail.textContent = left ? '關掉網頁也會繼續。' : failed ? '原因寫在下面的影片裡。' : '';
    detail.hidden = !detail.textContent;
    stop.hidden = !left;
    retry.hidden = Boolean(left) || !failed;
    retry.textContent = `重試失敗的 ${count(failed)} 項`;
    live.querySelector('.row').hidden = stop.hidden && retry.hidden;
    lanes.replaceChildren(...Object.keys(PLATFORMS).filter(name => platforms[name]).map(name => [name, platforms[name]]).map(([name, one]) => {
      const pause = held(name), note = [pause && `${pause.reason}（${until(pause)}）`, one.failed > 0 && `${count(one.failed)} 支沒有成功`].filter(Boolean);
      return lane(name, one, {live: one.total > one.done + one.failed && !pause, held: pause, note: note.join('；')});
    }));
  }

  // ---------- 下面固定的一條 ----------
  const chosen = h('strong', {role: 'status'}), go = button('更新這些', () => {
    const videos = data.videos.filter(({id}) => ticked.has(id));
    confirmRewrite(source, videos, async body => {
      data = await api(path(), {videos: videos.map(({id}) => id), ...body});
      ticked.clear();
      draw(false);
      toast('排進去了，幾分鐘內就會開始');
      scrollTo({top: 0, behavior: 'smooth'});
    });
  }, 'btn sun');
  const bar = h('div', {className: 'pick-bar', hidden: true}, h('div', {}, chosen, button('取消勾選', () => { ticked.clear(); draw(false); }, 'link')), h('div', {}, go));
  function drawBar() {
    const here = shown.filter(({id}) => ticked.has(id)).length;
    bar.hidden = !ticked.size;
    document.body.toggleAttribute('data-picking', ticked.size > 0);
    chosen.textContent = `已勾 ${count(ticked.size)} 支`;
    all.checked = here > 0 && here === shown.length;
    all.indeterminate = here > 0 && here < shown.length;
  }

  // ---------- 影片 ----------
  function row(video) {
    const state = stateOf(video), entries = Object.entries(video.platforms), problems = entries.filter(([, {error, note}]) => error || note).map(([name, {error, note}]) => `${PLATFORMS[name]}：${error || note}`);
    const box = h('input', {type: 'checkbox', checked: ticked.has(video.id), 'aria-label': `勾選「${video.title}」`, onchange: () => { if (box.checked) ticked.add(video.id); else ticked.delete(video.id); node.toggleAttribute('data-on', box.checked); drawBar(); }});
    const about = [day(video.publishedAt), video.duration && clock(video.duration).replace(/^0(?=\d:)/, '')].filter(Boolean).join('・');
    const node = h('li', {dataset: {video: video.id, ...(ticked.has(video.id) && {on: ''})}},
      h('label', {className: 'what'}, box, h('span', {}, h('strong', {}, video.title || '未命名影片'), h('small', {}, about))),
      h('p', {className: 'why'}, h('em', {dataset: {look: LOOKS[state]}}, STATES[state]), problems.length > 0 && h('span', {className: entries.some(([, {error}]) => error) ? 'bad' : ''}, problems.join('；')),
        h('span', {className: 'seen'}, entries.map(([name, {url, state: one}]) => {
          const image = logo(name, `${PLATFORMS[name]}：${STATES[one]}`);
          return h('i', {dataset: {result: {old: 'old', fresh: 'done', waiting: 'working', failed: 'failed'}[one]}}, url ? h('a', {href: url, target: '_blank', rel: 'noopener', 'aria-label': `在 ${PLATFORMS[name]} 看「${video.title}」`}, image) : image);
        }))));
    return node;
  }
  const watcher = new IntersectionObserver(entries => { if (entries.at(-1).isIntersecting) next(); }, {rootMargin: '900px'});
  function next() {
    end.before(...shown.slice(drawn, drawn += PAGE).map(row));
    watcher.disconnect();
    if (drawn >= shown.length) end.remove(); else watcher.observe(end); // 重新觀察，捲得很快時才不會停在半路
  }

  /** again 是 false 時捲到的位置與已經畫出來的列都留著。 */
  function draw(again = true) {
    if (!data) return;
    drawProgress();
    const totals = Object.fromEntries(Object.keys(STATES).map(name => [name, data.videos.filter(video => stateOf(video) === name).length])), before = group.value, used = new Map();
    if (view && !totals[view]) view = '';
    tabs.replaceChildren(...[['', '全部', data.videos.length], ...Object.entries(STATES).map(([name, label]) => [name, label, totals[name]])]
      .map(([name, label, total]) => h('button', {type: 'button', dataset: {renew: name}, 'aria-pressed': String(view === name), onclick: () => { view = name; draw(); }}, h('strong', {}, count(total)), label)));
    for (const {lists} of data.videos) for (const id of lists) used.set(id, (used.get(id) || 0) + 1);
    group.replaceChildren(h('option', {value: ''}, '全部分類'), ...source.lists.filter(({id}) => used.has(id)).map(({id, name}) => h('option', {value: id}, `${name}（${count(used.get(id))}）`)));
    group.value = used.has(before) ? before : '';
    const texts = words.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    shown = data.videos.filter(video => (!view || stateOf(video) === view) && (!group.value || video.lists.includes(group.value)) && texts.every(word => video.title.toLowerCase().includes(word)));
    allText.textContent = `全選這 ${count(shown.length)} 支`;
    allRow.hidden = !shown.length;
    empty.hidden = shown.length > 0;
    empty.textContent = data.videos.length ? '找不到符合的影片，換個條件試試看。' : '這個帳號還沒有上傳過影片。';
    const most = again ? 0 : drawn;
    list.replaceChildren(end);
    drawn = 0;
    do next(); while (drawn < most && drawn < shown.length);
    drawBar();
  }

  async function load(quiet = false) {
    const turn = ++asked;
    if (!quiet) {
      data = null;
      view = '';
      ticked.clear();
      for (const node of [bar, allRow, empty, status]) node.hidden = true;
      tabs.replaceChildren();
      list.replaceChildren(h('li', {className: 'wait'}, '載入中…'));
    }
    try {
      const found = await api(path());
      if (turn !== asked) return;
      data = found;
      readAt = Date.now();
      for (const id of ticked) if (!data.videos.some(video => video.id === id)) ticked.delete(id);
      draw(!quiet);
      if (sources.length > 1) history.replaceState(null, '', `${location.pathname}?source=${source.id}`);
    } catch (error) { if (turn === asked && !quiet) list.replaceChildren(h('li', {className: 'wait'}, `沒有讀到：${error.message}`, button('再試一次', () => load(), 'link'))); }
  }
  void load();
  // 更新中只問進度（讀很少列），影片最多一分鐘重讀一次，全部做完時再讀一次；沒有在更新就不問。
  keepFresh(() => data?.progress?.left ? 15 : 300, async () => {
    if (!data?.progress?.left) return;
    const {progress} = await api(`${path()}?progress=1`).catch(() => ({}));
    if (progress === undefined || !data) return;
    data.progress = progress;
    if (!progress?.left || Date.now() - readAt > 60000) await load(true); else drawProgress();
  });
  return [status, h('section', {className: 'box'}, account, tabs, h('div', {className: 'filters'}, words, group), allRow, list, empty), bar];
}

const box = (title, text, label, href) => h('section', {className: 'box'}, h('h2', {}, title), h('p', {}, text), h('div', {className: 'row'}, h('a', {className: 'btn sun', href}, label)));

setupTheme();
$('h1').append(tip('更新影片資訊',
  '改了「欄位對應」以後，已經上傳的影片不會自己變。在這裡勾選影片，一次換成最新的設定。',
  term('會換掉的', '標題、說明、標籤、封面、日期。內容來自雲端硬碟裡每支影片的 .json 和封面圖，不查微信、不花錢。'),
  term('不會變的', '影片檔、網址、觀看次數、誰看得到、播放清單。'),
  sign('waiting', '可更新', '傳上去之後，欄位對應改過了，或以前沒有記錄是用哪一份設定。'), sign('done', '已最新', '和現在的欄位對應一樣。改過 .json 或封面圖的，也可以勾起來再更新一次。'), sign('working', '更新中', '排好了，正在一支一支改。'), sign('failed', '失敗', '原因寫在影片下面，按「重試」再試一次。'),
  term('平台圖示', '這支影片傳到了哪些平台，點一下就打開。黃框是更新中，紅框是失敗。'),
  term('要改欄位對應', '到「微信帳號」，打開帳號裡的「欄位對應」。')));
const member = await loadSession(), root = $('#rewrite');
if (!member?.isOwner) root.replaceChildren(member ? box('這裡只有頻道擁有者能用', '你的帳號可以正常下載和收藏。', '回首頁', '/') : box('請先登入', '登入擁有者帳號後，就能更新影片資訊。', '登入', '/auth/login'));
else {
  try {
    const sources = (await api('/api/sync')).sources.filter(({settings}) => !settings.hidden);
    root.replaceChildren(...sources.length ? rewriter(sources, new URLSearchParams(location.search)) : [box('還沒有上傳過影片', '加入微信帳號、上傳影片以後，就能在這裡更新。', '微信帳號', '/accounts')]);
  } catch (error) { root.replaceChildren(h('p', {}, error.message)); }
}

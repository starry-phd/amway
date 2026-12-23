/** 影片庫：同步帳號的每一支影片有沒有傳好，一眼就看得到；可以搜尋，也能分享到 LINE。 */
import {loadSession, setupTheme} from './account.js';
import {api} from './api.js';
import {$, clock, h, lasting, toast} from './dom.js';
import {LOGOS, NAMES} from './sync-card.js';

const STATES = {synced: '已同步', partial: '部分同步', waiting: '未同步', working: '同步中', failed: '異常', excluded: '不同步'};
const RESULTS = {done: '已上傳', waiting: '還沒傳', working: '上傳中', failed: '上傳失敗'};
/** 長度的選項：從幾秒到不滿幾秒。 */
const LENGTHS = {'': '全部長度', '0-60': '不到 1 分鐘', '60-180': '1～3 分鐘', '180-600': '3～10 分鐘', '600-0': '10 分鐘以上', own: '自訂長度…'};
const SORTS = {new: '最新的在前', old: '最舊的在前', longest: '最長的在前', shortest: '最短的在前'};
const day = value => value ? new Date(value).toLocaleDateString('zh-TW', {year: 'numeric', month: 'numeric', day: 'numeric'}) : '';

/** 分享給別人看得到的網址：私人的影片和雲端硬碟只有自己打得開。 */
function shareable({platforms}) {
  const open = ['youtube', 'gjw', 'odysee'].map(name => platforms[name]).find(item => item?.state === 'done' && item.url && item.privacy !== 'private');
  return open?.url;
}

function row(video) {
  const url = shareable(video);
  const results = Object.entries(video.platforms);
  const reasons = results.filter(([, item]) => item.error || item.note).map(([name, item]) => `${NAMES[name]}：${item.error || item.note}`);
  if (!reasons.length && video.error) reasons.push(video.error);
  return h('li', {dataset: {state: video.state}},
    h('strong', {title: video.title}, video.title || '未命名影片'),
    url && h('a', {className: 'line', href: `https://line.me/R/share?text=${encodeURIComponent(`${video.title}\n${url}`)}`, target: '_blank', rel: 'noopener', 'aria-label': `把「${video.title}」分享到 LINE`}, 'LINE'),
    h('div', {className: 'about'},
      h('span', {className: 'state'}, STATES[video.state]),
      h('span', {className: 'when'}, [day(video.publishedAt), video.duration && clock(video.duration)].filter(Boolean).join('・')),
      results.length > 0 && h('ul', {className: 'results'}, results.map(([name, item]) => {
        const label = `${NAMES[name]}：${name === 'gdrive' && item.state === 'done' ? '已存好' : RESULTS[item.state]}`, logo = h('img', {src: `/platforms/${LOGOS[name]}.svg`, alt: label, title: label, width: 20, height: 20});
        return h('li', {dataset: {result: item.state}}, item.url ? h('a', {href: item.url, target: '_blank', rel: 'noopener'}, logo) : logo);
      }))),
    reasons.length > 0 && h('p', {className: results.some(([, item]) => item.error) || video.error ? 'reason bad' : 'reason'}, reasons.join('；'), video.state === 'waiting' || video.state === 'partial' ? '（會自動再試）' : ''));
}

function library(sources, wanted) {
  let source = sources.find(({id}) => id === wanted.get('source')) || sources[0];
  let state = Object.hasOwn(STATES, wanted.get('state') || '') ? wanted.get('state') : '', page = 1, asked = 0;

  const words = h('input', {type: 'search', value: wanted.get('q') || '', placeholder: '搜尋標題，繁體簡體都可以', 'aria-label': '搜尋影片', enterKeyHint: 'search', oninput: () => { clearTimeout(typing); typing = setTimeout(load, 300); }});
  let typing;
  // 長度：常用的用選的，自訂的填幾分鐘
  const options = names => Object.entries(names).map(([value, label]) => h('option', {value}, label));
  const [from, to] = ['min', 'max'].map(name => Math.max(0, Math.round(Number(wanted.get(name)))) || 0), given = `${from}-${to}`;
  const minute = (label, seconds) => h('input', {type: 'number', min: 0, max: 600, step: 'any', inputMode: 'decimal', placeholder: '不限', 'aria-label': label, value: seconds ? Math.round(seconds / 6) / 10 : '', oninput: () => { clearTimeout(typing); typing = setTimeout(load, 300); }});
  const [least, most] = [minute('至少幾分鐘', from), minute('不到幾分鐘', to)], own = h('div', {className: 'span own'}, least, '到', most, '分鐘');
  const length = h('select', {'aria-label': '影片長度', onchange: () => { own.hidden = length.value !== 'own'; if (own.hidden) void load(); else least.focus(); }}, options(LENGTHS));
  length.value = given === '0-0' ? '' : Object.hasOwn(LENGTHS, given) ? given : 'own';
  own.hidden = length.value !== 'own';
  const range = () => length.value === 'own' ? [least, most].map(({value}) => Math.round(value * 60) || 0) : (length.value || '0-0').split('-').map(Number);
  const sort = h('select', {'aria-label': '排序', onchange: () => load()}, options(SORTS));
  if (Object.hasOwn(SORTS, wanted.get('sort') || '')) sort.value = wanted.get('sort');
  const list = h('select', {'aria-label': '播放清單', onchange: () => load()});
  const account = h('select', {'aria-label': '同步帳號', hidden: sources.length < 2, onchange: () => { source = sources.find(({id}) => id === account.value); fillLists(); void load(); }}, sources.map(({id, name}) => h('option', {value: id}, name)));
  account.value = source.id;
  const fillLists = () => list.replaceChildren(h('option', {value: ''}, '全部播放清單'), ...source.lists.map(({id, title}) => h('option', {value: id}, title)));
  fillLists();
  if (wanted.get('list')) list.value = wanted.get('list');
  if (!list.value) list.value = '';

  const tabs = h('div', {className: 'states', role: 'group', 'aria-label': '依狀況篩選'});
  const videos = h('ul', {className: 'videos'});
  const empty = h('p', {hidden: true}), sum = h('strong', {className: 'sum-line', role: 'status'});
  const more = h('button', {className: 'btn more', type: 'button', hidden: true, onclick: () => load(page + 1)}, '再看 100 支');
  const retry = h('button', {className: 'btn sun', type: 'button', hidden: true, onclick: async () => {
    retry.disabled = true;
    try { await api(`/api/sync/${source.id}`, {action: 'retry'}); toast('已排入，會自動重新上傳'); await load(); } catch (error) { toast(error.message, 'bad'); }
    retry.disabled = false;
  }}, '全部重試');

  const showTabs = counts => tabs.replaceChildren(...[['', '全部', counts.all], ...Object.entries(STATES).map(([name, label]) => [name, label, counts[name]])]
    .filter(([name, , total]) => total || !name || name === state || ['synced', 'waiting', 'failed'].includes(name)) // 最重要的三種一定看得到，沒有也顯示 0
    .map(([name, label, total]) => h('button', {type: 'button', dataset: {state: name}, 'aria-pressed': String(state === name), onclick: () => { state = name; void load(); }}, h('strong', {}, total.toLocaleString()), label)));

  async function load(next = 1) {
    const [min, max] = range(), turn = ++asked, query = new URLSearchParams({page: next, ...(state && {state}), ...(words.value.trim() && {q: words.value.trim()}), ...(list.value && {list: list.value}), ...(min && {min}), ...(max && {max}), ...(sort.value !== 'new' && {sort: sort.value})});
    try {
      const data = await api(`/api/sync/${source.id}/videos?${query}`);
      if (turn !== asked) return; // 已經改問別的了
      page = next;
      showTabs(data.counts);
      const rows = data.videos.map(row);
      if (next === 1) videos.replaceChildren(...rows); else videos.append(...rows);
      more.hidden = !data.more;
      empty.hidden = videos.children.length > 0;
      sum.textContent = `${data.counts[state || 'all'].toLocaleString()} 支，共 ${lasting(data.seconds)}`;
      empty.textContent = words.value.trim() || min || max ? '找不到符合的影片，換個條件試試看。' : '這裡沒有影片。';
      retry.hidden = state !== 'failed' || !data.counts.failed;
      query.delete('page');
      if (sources.length > 1) query.set('source', source.id);
      history.replaceState(null, '', `${location.pathname}${query.size ? `?${query}` : ''}`);
    } catch (error) { if (turn === asked) toast(error.message, 'bad'); }
  }
  void load();
  // 同步中的狀況會變，停在第一頁時自動更新。
  setInterval(() => { if (!document.hidden && page === 1 && ![words, least, most].includes(document.activeElement)) void load(); }, 30000);

  return h('section', {className: 'box'}, tabs, h('div', {className: 'filters'}, words, account, list, length, sort, own), sum, h('div', {className: 'row'}, retry), h('p', {className: 'legend'}, '彩色圖示：已傳好，點一下可以打開。灰色：還沒傳。'), videos, empty, more);
}

const box = (title, text, label, href) => h('section', {className: 'box'}, h('h2', {}, title), h('p', {}, text), h('div', {className: 'row'}, h('a', {className: 'btn sun', href}, label)));

setupTheme();
const member = await loadSession();
const root = $('#videos');
if (!member?.isOwner) root.replaceChildren(member ? box('這裡只有頻道擁有者能用', '你的帳號可以正常下載和收藏。', '回首頁', '/') : box('請先登入', '登入擁有者帳號後，就能看到同步的影片。', '登入', '/auth/login'));
else {
  try {
    const {sources} = await api('/api/sync');
    root.replaceChildren(sources.length ? library(sources, new URLSearchParams(location.search)) : box('還沒有同步帳號', '加入一個視頻號帳號後，這裡就會列出每一支影片。', '去加入', '/accounts'));
  } catch (error) { root.replaceChildren(h('p', {}, error.message)); }
}

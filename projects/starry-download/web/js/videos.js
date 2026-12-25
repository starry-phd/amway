/** 影片庫：同步帳號的每一支影片有沒有傳好，一眼就看得到；可以搜尋，也能分享到 LINE。 */
import {loadSession, setupTheme} from './account.js';
import {api} from './api.js';
import {$, busy, button, clock, day, h, keepFresh, lasting, sign, size, term, tip, toast} from './dom.js';
import {EACH, sumCosts, uploadCost} from './cost.js';
import {aside, confirmChanges, count, othersOf, pick} from './placing.js';
import {buyShares} from './shares.js';
import {LOGOS, NAMES, unsortedNote} from './sync-card.js';

const STATES = {synced: '已同步', partial: '部分同步', waiting: '未同步', working: '同步中', failed: '異常', unsorted: '待分類', excluded: '不同步'};
const RESULTS = {done: '已上傳', waiting: '還沒傳', working: '上傳中', failed: '上傳失敗'};
/** 長度的選項：從幾秒到不滿幾秒。 */
const LENGTHS = {'': '全部長度', '0-60': '不到 1 分鐘', '60-180': '1～3 分鐘', '180-600': '3～10 分鐘', '600-0': '10 分鐘以上', own: '自訂長度…'};
/** 雲端硬碟裡實際檔案大小的選項：從幾 MB 到不滿幾 MB。 */
const SIZES = {'': '全部大小', '0-10': '不到 10 MB', '10-30': '10～30 MB', '30-100': '30～100 MB', '100-0': '100 MB 以上', own: '自訂大小…', low: '不是最高畫質的'};
const SORTS = {new: '最新優先', old: '最舊優先', longest: '最長優先', shortest: '最短優先', largest: '檔案大優先', smallest: '檔案小優先'};
/** 分享給別人看得到的網址：私人的影片和雲端硬碟只有自己打得開。 */
function shareable({platforms}) {
  const open = ['youtube', 'gjw', 'odysee'].map(name => platforms[name]).find(item => item?.state === 'done' && item.url && item.privacy !== 'private');
  return open?.url;
}

/** 微信的公開連結。還沒取得的要付費，按下去先問過才取得。 */
function wechat(video, source) {
  const logo = label => h('img', {src: '/platforms/wechat.svg', alt: label, title: label, width: 20, height: 20});
  if (video.share) return h('li', {dataset: {result: 'done'}}, h('a', {href: video.share, target: '_blank', rel: 'noopener'}, logo('打開微信視頻號')));
  if (video.share === '') return h('li', {dataset: {result: 'waiting'}}, logo('微信沒有提供這支的連結'));
  const buy = h('button', {type: 'button', 'aria-label': `視頻號連結，需付費：${video.title}`, onclick: () => busy(buy, async () => {
    if (!await buyShares([{source, id: video.id}], (_, links) => { video.share = links[video.id]; })) return;
    item.replaceWith(wechat(video, source));
    toast(video.share ? '拿到連結了，再按一次微信圖示就會打開' : '微信沒有提供這支的連結');
  })}, logo(''), '需付費'), item = h('li', {dataset: {result: 'waiting'}}, buy);
  return item;
}

/** choice 是 {on: 有沒有勾, tick, change, named: 分類的名稱}；圖文和沒有存的重複影片不能放進分類，沒有 choice。 */
function row(video, source, choice) {
  const url = shareable(video);
  const results = Object.entries(video.platforms);
  const reasons = results.filter(([, item]) => item.error || item.note).map(([name, item]) => `${NAMES[name]}：${item.error || item.note}`);
  if (!reasons.length && video.error) reasons.push(video.error);
  return h('li', {dataset: {state: video.state}},
    h('label', {className: 'name'}, h('input', {type: 'checkbox', disabled: !choice, checked: Boolean(choice?.on), 'aria-label': `勾選「${video.title}」`, onchange: event => choice.tick(event.target.checked)}), h('strong', {title: video.title}, video.title || '未命名影片')),
    url && h('a', {className: 'line', href: `https://line.me/R/share?text=${encodeURIComponent(`${video.title}\n${url}`)}`, target: '_blank', rel: 'noopener', 'aria-label': `把「${video.title}」分享到 LINE`}, 'LINE'),
    h('div', {className: 'about'},
      h('span', {className: 'state'}, STATES[video.state]),
      h('span', {className: 'when'}, [day(video.publishedAt), video.duration && clock(video.duration).replace(/^0(?=\d:)/, ''), video.size && size(video.size).replace(/(\d\d)\.\d/, '$1').replace(' ', '')].filter(Boolean).join(' ')),
      choice && h('button', {className: 'shelf', type: 'button', 'aria-label': `改「${video.title}」的分類，現在是${choice.named || '還沒有分類'}`, onclick: choice.change}, choice.named || '選分類'),
      h('ul', {className: 'results'}, wechat(video, source), results.map(([name, item]) => {
        const label = `${NAMES[name]}：${name === 'gdrive' && item.state === 'done' ? '已存好' : RESULTS[item.state]}`, logo = h('img', {src: `/platforms/${LOGOS[name]}.svg`, alt: label, title: label, width: 20, height: 20});
        return h('li', {dataset: {result: item.state}}, item.url ? h('a', {href: item.url, target: '_blank', rel: 'noopener'}, logo) : logo);
      }))),
    reasons.length > 0 && h('p', {className: results.some(([, item]) => item.error) || video.error ? 'reason bad' : 'reason'}, reasons.join('；'), video.state === 'waiting' || video.state === 'partial' ? '（會自動再試）' : ''),
    video.better && h('p', {className: 'reason'}, `不是最高畫質：微信有 ${size(video.better)}，目前存到 ${size(video.size)}`));
}

function library(sources, wanted) {
  let source = sources.find(({id}) => id === wanted.get('source')) || sources[0];
  let state = Object.hasOwn(STATES, wanted.get('state') || '') ? wanted.get('state') : '', page = 1, asked = 0, shown = [];
  const ticked = new Map(); // 勾選的影片，換條件或自動更新時都留著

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
  // 大小：雲端硬碟裡的實際檔案，還沒存的沒有大小
  const [light, heavy] = [['至少幾 MB', 'minMB'], ['不到幾 MB', 'maxMB']].map(([label, name]) => h('input', {type: 'number', min: 0, max: 100000, step: 1, inputMode: 'numeric', placeholder: '不限', 'aria-label': label,
    value: Math.max(0, Math.round(Number(wanted.get(name)))) || '', oninput: () => { clearTimeout(typing); typing = setTimeout(load, 300); }}));
  const ownSize = h('div', {className: 'span own'}, light, '到', heavy, 'MB');
  const weight = h('select', {'aria-label': '檔案大小', onchange: () => { ownSize.hidden = weight.value !== 'own'; if (ownSize.hidden) void load(); else light.focus(); }}, options(SIZES));
  const weighed = `${Number(light.value)}-${Number(heavy.value)}`;
  weight.value = wanted.get('low') ? 'low' : weighed === '0-0' ? '' : Object.hasOwn(SIZES, weighed) ? weighed : 'own';
  ownSize.hidden = weight.value !== 'own';
  const sizes = () => weight.value === 'low' ? [0, 0] : weight.value === 'own' ? [light, heavy].map(({value}) => Math.round(value) || 0) : (weight.value || '0-0').split('-').map(Number);
  const sort = h('select', {'aria-label': '排序', onchange: () => load()}, options(SORTS));
  if (Object.hasOwn(SORTS, wanted.get('sort') || '')) sort.value = wanted.get('sort');
  const list = h('select', {'aria-label': '播放清單', onchange: () => load()});
  const account = h('select', {'aria-label': '同步帳號', hidden: sources.length < 2, onchange: () => { source = sources.find(({id}) => id === account.value); renew.href = `/rewrite?source=${source.id}`; ticked.clear(); fillLists(); remind(); void load(); }}, sources.map(({id, name}) => h('option', {value: id}, name)));
  account.value = source.id;
  const fillLists = () => { const before = list.value; list.replaceChildren(h('option', {value: ''}, '全部播放清單'), ...source.lists.map(({id, title}) => h('option', {value: id}, title))); list.value = before; if (list.selectedIndex < 0) list.value = ''; };
  fillLists();
  if (wanted.get('list')) list.value = wanted.get('list');
  if (!list.value) list.value = '';

  const reminder = h('div', {className: 'problems'}), remind = () => reminder.replaceChildren(...[unsortedNote(source)].filter(Boolean));
  remind();
  const tabs = h('div', {className: 'states', role: 'group', 'aria-label': '依狀況篩選'});
  const videos = h('ul', {className: 'videos'});
  const empty = h('p', {hidden: true}), sum = h('strong', {role: 'status'});
  const more = h('button', {className: 'btn more', type: 'button', hidden: true, onclick: () => load(page + 1)}, '再看 100 支');
  const retry = h('button', {className: 'btn sun', type: 'button', hidden: true, onclick: async () => {
    retry.disabled = true;
    try { await api(`/api/sync/${source.id}`, {action: 'retry'}); toast('已排入，會自動重新上傳'); await load(); } catch (error) { toast(error.message, 'bad'); }
    retry.disabled = false;
  }}, '全部重試');

  const renew = h('a', {className: 'btn small', href: `/rewrite?source=${source.id}`}, '更新影片資訊');

  // ---------- 改分類 ----------
  /** 圖文和沒有存的重複影片不能放進分類：它們是「不同步」，雲端硬碟也沒有檔案。 */
  const movable = video => video.state !== 'excluded' || Boolean(video.platforms.gdrive?.url);
  const nameOf = id => source.lists.find(one => one.id === id)?.name || '';
  const all = h('input', {type: 'checkbox', onchange: () => { for (const video of shown.filter(movable)) if (all.checked) ticked.set(video.id, video); else ticked.delete(video.id); drawRows(); }});
  const allText = h('span', {role: 'status'}), allRow = h('label', {className: 'check all', hidden: true}, all, allText);
  const chosen = h('strong', {role: 'status'}), bar = h('div', {className: 'pick-bar', hidden: true}, h('div', {}, chosen, button('取消勾選', () => { ticked.clear(); drawRows(); }, 'link')),
    h('div', {}, button('改分類', () => change([...ticked.values()]), 'btn sun')));
  const choiceOf = video => movable(video) ? {on: ticked.has(video.id), named: nameOf(video.lists[0]), change: () => change([video]), tick: on => { if (on) ticked.set(video.id, video); else ticked.delete(video.id); drawBar(); }} : null;
  const drawRows = () => { videos.replaceChildren(...shown.map(video => row(video, source.id, choiceOf(video)))); drawBar(); };
  function drawBar() {
    const able = shown.filter(movable), here = able.filter(({id}) => ticked.has(id)).length;
    allRow.hidden = !able.length;
    allText.textContent = `全選列出的 ${count(able.length)} 支`;
    all.checked = here > 0 && here === able.length;
    all.indeterminate = here > 0 && here < able.length;
    bar.hidden = !ticked.size;
    document.body.toggleAttribute('data-picking', ticked.size > 0);
    chosen.textContent = `已勾 ${count(ticked.size)} 支`;
  }
  /** 改放到別的分類：選一個，列出「原本 → 改成」，確認後才送出。微信分好的也能改。 */
  async function change(picked) {
    let drafts = [], touched = false;
    const lists = () => [...source.lists.map(({id, name, all: total, enabled}) => ({id, name, total, enabled})), ...drafts], same = new Set(picked.map(({lists: [now = '']}) => now));
    const make = (name, from) => { const id = `new:${name}`; drafts.push({id, name, from, total: 0, enabled: false, draft: true}); return id; };
    const answer = await pick({title: picked.length === 1 ? '改放到哪個分類？' : `這 ${count(picked.length)} 支改放到哪個分類？`, source, lists, others: othersOf(sources, source.id), chosen: same.size === 1 ? [...same][0] : '', make,
      drop: id => { drafts = drafts.filter(one => one.id !== id); },
      changed: async (_, gone) => { touched = true; if (gone) for (const video of picked) video.lists = video.lists.filter(id => id !== gone); await refetch(); }});
    if (touched) await load(); // 分類改名或刪掉了
    if (!answer) return;
    const to = lists().find(({id}) => id === answer), moved = picked.filter(({lists: [now]}) => now !== to.id);
    if (!moved.length) { toast(`本來就在「${to.name}」`); return; }
    const from = new Map();
    for (const video of moved) from.set(video.lists[0] || '', [...from.get(video.lists[0] || '') || [], video]);
    const on = name => moved.filter(({platforms}) => platforms[name]?.state === 'done').length, unsent = moved.filter(({state: now}) => !['synced', 'partial'].includes(now)).length;
    const {publish, targets, privacy} = source.settings, titled = privacy === 'public' ? 0 : on('odysee');
    // 原本沒有分類、或分類沒有勾的，改放以後會開始傳。
    const fresh = moved.filter(({state: now, lists: [list]}) => !['synced', 'partial'].includes(now) && !source.lists.find(one => one.id === list)?.enabled).length;
    confirmChanges(`改 ${count(moved.length)} 支影片的分類`, [
      ...[...from].map(([id, mine]) => { const total = id ? source.lists.find(one => one.id === id).all : source.excluded.unsorted; return [id ? nameOf(id) : '還沒有分類的', total, Math.max(0, total - mine.length), mine.map(({title}) => title)]; }),
      [to.draft ? `${to.name}（新分類）` : to.name, to.total, to.total + moved.length, moved.map(({title}) => title)],
    ], [
      '雲端硬碟裡的影片、封面、.json 會自動搬到新分類的資料夾，不花錢。',
      on('youtube') > 0 && `已經在 YouTube 的 ${count(on('youtube'))} 支，會換到新的播放清單，原本的會拿掉。`,
      on('odysee') > 0 && source.settings.privacy !== 'public' && `已經在 Odysee 的 ${count(on('odysee'))} 支，標題最前面會換成「${source.settings.prefix}${to.name}」。`,
      aside(to, source.name),
      on('gjw') > 0 && '已經在乾淨世界的，原本的播放清單要自己移除。',
      unsent > 0 && !to.enabled && `還沒傳的 ${count(unsent)} 支，要勾下面的分類才會傳。`,
    ].filter(Boolean), '確認修改', async send => {
      await api(`/api/sync/${source.id}/sort`, {add: [{...to.draft ? {name: to.name} : {list: to.id}, videos: moved.map(({id}) => id), move: true, ...(send.has(to.id) && {send: true})}]});
      toast(`${count(moved.length)} 支改好了，雲端硬碟和平台幾分鐘內會跟著換`);
      for (const {id} of moved) ticked.delete(id);
      await refetch();
      await load();
    }, to.enabled ? [] : [[to.id, to.name, null]], send => sumCosts({youtube: on('youtube') * EACH.youtube.move, odysee: titled * EACH.odysee.update},
      publish && fresh > 0 && (to.enabled || send.has(to.id)) && uploadCost(Object.fromEntries(targets.map(name => [name, fresh])))));
  }
  /** 分類的名稱、數量變了，重新讀帳號。 */
  async function refetch() {
    sources = (await api('/api/sync')).sources.filter(({settings}) => !settings.hidden);
    source = sources.find(({id}) => id === source.id) || source;
    fillLists();
    remind();
  }

  const showTabs = counts => tabs.replaceChildren(...[['', '全部', counts.all], ...Object.entries(STATES).map(([name, label]) => [name, label, counts[name]])]
    .filter(([name, , total]) => total || !name || name === state || ['synced', 'waiting', 'failed'].includes(name)) // 最重要的三種一定看得到，沒有也顯示 0
    .map(([name, label, total]) => h('button', {type: 'button', dataset: {state: name}, 'aria-pressed': String(state === name), onclick: () => { state = name; void load(); }}, h('strong', {}, total.toLocaleString()), label)));

  async function load(next = 1) {
    const [min, max] = range(), [minMB, maxMB] = sizes(), turn = ++asked, query = new URLSearchParams({page: next, ...(state && {state}), ...(words.value.trim() && {q: words.value.trim()}), ...(list.value && {list: list.value}), ...(min && {min}), ...(max && {max}), ...(minMB && {minMB}), ...(maxMB && {maxMB}), ...(weight.value === 'low' && {low: 1}), ...(sort.value !== 'new' && {sort: sort.value})});
    try {
      const data = await api(`/api/sync/${source.id}/videos?${query}`);
      if (turn !== asked) return; // 已經改問別的了
      page = next;
      showTabs(data.counts);
      renew.hidden = !(data.counts.synced || data.counts.partial);
      shown = next === 1 ? data.videos : [...shown, ...data.videos];
      for (const video of data.videos) if (ticked.has(video.id)) ticked.set(video.id, video);
      if (next === 1) drawRows(); else { videos.append(...data.videos.map(video => row(video, source.id, choiceOf(video)))); drawBar(); }
      more.hidden = !data.more;
      empty.hidden = videos.children.length > 0;
      sum.textContent = `${data.counts[state || 'all'].toLocaleString()} 支・${lasting(data.seconds)}${data.bytes ? `・${size(data.bytes)}` : ''}`;
      empty.textContent = words.value.trim() || min || max || weight.value ? '找不到符合的影片，換個條件試試看。' : '這裡沒有影片。';
      retry.hidden = state !== 'failed' || !data.counts.failed;
      query.delete('page');
      if (sources.length > 1) query.set('source', source.id);
      history.replaceState(null, '', `${location.pathname}${query.size ? `?${query}` : ''}`);
    } catch (error) { if (turn === asked) toast(error.message, 'bad'); }
  }
  void load();
  // 同步中的狀況會變，停在第一頁時自動更新。
  keepFresh(() => 60, () => { if (page === 1 && ![words, least, most, light, heavy].includes(document.activeElement)) void load(); });

  return h('section', {className: 'box'}, tabs, reminder, h('div', {className: 'filters'}, words, account, list, length, weight, own, ownSize), h('div', {className: 'sum-line'}, sum, sort), h('div', {className: 'row'}, retry, renew), allRow, videos, empty, more, bar);
}

const box = (title, text, label, href) => h('section', {className: 'box'}, h('h2', {}, title), h('p', {}, text), h('div', {className: 'row'}, h('a', {className: 'btn sun', href}, label)));

setupTheme();
$('h1').append(tip('影片庫', sign('synced', '已同步', '選的平台都傳好了。'), sign('partial', '部分同步', '有的平台還沒傳。'), sign('waiting', '未同步', '還沒傳。'), sign('working', '同步中', '正在上傳。'), sign('failed', '異常', '上傳失敗。'), sign('unsorted', '待分類', '還沒有分類，放進分類後才會傳。'), sign('excluded', '不同步', '不符合你設定的條件，不會傳。'),
  '每支影片下面依序是狀況、發布日期、長度、檔案大小和分類。', term('改分類', '點影片下面的分類名稱就能改；要一次改很多支，先勾起來再按「改分類」。微信分好的也能改，每支影片只能有一個分類。已經上傳的會跟著換。'), '彩色圖示點一下就會打開，灰色是還沒傳到那個平台。', '微信圖示旁的「需付費」是取得這支影片的公開連結，每支只付一次，按下去會先顯示金額。'));
const member = await loadSession();
const root = $('#videos');
if (!member?.isOwner) root.replaceChildren(member ? box('這裡只有頻道擁有者能用', '你的帳號可以正常下載和收藏。', '回首頁', '/') : box('請先登入', '登入擁有者帳號後，就能看到同步的影片。', '登入', '/auth/login'));
else {
  try {
    const all = (await api('/api/sync')).sources, sources = all.filter(({settings}) => !settings.hidden);
    root.replaceChildren(sources.length ? library(sources, new URLSearchParams(location.search)) : all.length ? box('帳號都隱藏了', '到「微信帳號」最下面的「已隱藏的帳號」，按「恢復顯示」。', '去恢復', '/accounts') : box('還沒有同步帳號', '加入一個視頻號帳號後，這裡就會列出每一支影片。', '去加入', '/accounts'));
  } catch (error) { root.replaceChildren(h('p', {}, error.message)); }
}

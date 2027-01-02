/**
 * 待分類：播放清單頁的第一個分頁，所有關於未分類的事都只在這裡（擁有者 2026-12-27 指定），其他頁面不提。
 * 微信那邊沒有分類的影片，每支列出最適合的前三個，第一名先選好。按「確認」放進去；上面可以一鍵確認一批，也可以勾選一批改放。
 * 只列這個視頻號自己的播放清單，不混別的視頻號的。會用到額度、會多傳影片或一次好幾支的，都先列出「原本 → 改成」。放好的隨時可以移出來。
 */
import {api} from './api.js';
import {busy, button, clock, day, h, icon, sign, term, tip, toast} from './dom.js';
import {EACH, moveCost, retagNote, sumCosts, uploadCost} from './cost.js';
import {eraseVideos} from './erase.js';
import {confirmChanges, count, pick} from './placing.js';
import {renameVideo} from './renaming.js';

const LEVELS = {high: '很像', maybe: '可能', low: '沒把握', none: '看不出來'};
const levelOf = video => video.level || 'none';
const LOOKS = {high: 'done', maybe: 'working', low: 'waiting', none: 'failed'};
const PAGE = 60;
/** 把對到的字標出來。 */
const marked = (text, words) => {
  const found = [...words].sort((one, other) => other.length - one.length).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return found.length ? text.split(new RegExp(`(${found.join('|')})`, 'gi')).map((part, index) => index % 2 ? h('mark', {}, part) : part) : text;
};

/** 「!」的說明。 */
export const sortTip = () => tip('待分類',
  '微信那邊沒有分類的影片，每支列出最適合的前三個播放清單，第 1 個先幫你選好。對的就按「確認」，不對就點別的，或按「其他…」。',
  term('只列自己的', '只列這個視頻號的播放清單，微信原本就有的優先，不會混到別的視頻號。你自己建立的，比微信的都像才會排在第 3 個。'),
  term('每一列的「!」', '看這支的檔名、標題、標籤、說明，以及為什麼建議這三個。'),
  term('依據', '先看 # 標籤，再看標題，最後看說明，和已經分好的影片比對。全部用已經存好的資料算，不查微信、不花錢。'),
  sign('done', '很像', '拿已經分好的影片試過，第 1 個大約十支對九支以上。'), sign('working', '可能', '大約十支對七、八支，看一下標題再決定。'), sign('waiting', '沒把握', '大約對一半，請自己選。'), sign('failed', '看不出來', '標題、標籤、說明都沒有線索，要請你自己選。'),
  term('一次放很多支', '按「一鍵確認」，或勾選幾支再按下面的按鈕，會先列出放到哪裡、各幾支。'),
  term('放好以後', '會放進「帳號名稱-清單名稱」這個播放清單，雲端硬碟的檔案也會搬過去。放錯了，到「我放好的」移出來。'),
  term('改名', '這裡的名稱、雲端硬碟的影片、封面和 .json 一起改；已經上傳的，可以選平台的標題要不要一起改。以後重讀微信清單也不會改回去。'),
  term('永久刪除', '雲端硬碟的檔案、清單紀錄，以及已經上傳的影片都會刪掉，拿不回來。按下去會先列出會刪掉什麼。'),
  term('改放已經上傳的', 'YouTube 會自動換到新的播放清單，Odysee 會換標題最前面的名稱。乾淨世界原本的播放清單要自己移除。'));

/** sources 是 /api/sync 的帳號，first 是先看哪一個。changed 收到（還有幾支沒分類, 有沒有改了東西）。 */
export function sorter(sources, first, changed) {
  const left = new Map(sources.map(({id, excluded}) => [id, excluded.unsorted])), total = () => [...left.values()].reduce((sum, value) => sum + value, 0);
  let source = sources.find(({id}) => id === first) || sources.find(({id}) => left.get(id)) || sources[0], data = null, view = '', asked = 0, shown = [], drawn = 0;
  let drafts = [], stale = false; // 還沒送出的新分類；刪掉有影片的分類以後，要重新讀一次
  const places = new Map(), ticked = new Set(); // 每支影片要放到哪些分類；勾選了哪幾支
  const old = () => view === 'sorted';

  const lists = () => [...data.lists, ...drafts], nameOf = id => lists().find(list => list.id === id)?.name || '';
  const make = name => { const id = `new:${name}`; if (!drafts.some(one => one.id === id)) drafts.push({id, name, total: 0, enabled: false, draft: true}); return id; };
  /** 選分類。改名或刪除以後，已經勾好的留著。 */
  const ask = (title, chosen) => pick({title, source, lists, chosen, make,
    drop: id => forget(id),
    changed: (rows, gone, inside) => {
      data.lists = rows.map(one => ({...one, more: data.lists.find(({id}) => id === one.id)?.more || 0}));
      if (gone) forget(gone);
      stale ||= Boolean(gone && inside);
      changed(total(), true);
    }});
  /** 這個分類不在了：選了它的影片取消勾選。 */
  function forget(id) {
    drafts = drafts.filter(one => one.id !== id);
    for (const [video, where] of places) if (where.includes(id)) { places.delete(video); ticked.delete(video); }
    draw(false);
  }
  const placesOf = video => places.get(video.id) || (old() ? video.lists : video.picks.slice(0, 1).map(({list}) => list));

  // ---------- 篩選 ----------
  const tabs = h('div', {className: 'states', role: 'group', 'aria-label': '依把握程度篩選'});
  let typing;
  const words = h('input', {type: 'search', placeholder: '搜尋標題或 # 標籤', 'aria-label': '搜尋影片', enterKeyHint: 'search', oninput: () => { clearTimeout(typing); typing = setTimeout(draw, 250); }});
  const account = h('div', {className: 'accounts', role: 'group', 'aria-label': '視頻號', hidden: sources.length < 2});
  const drawAccounts = () => account.replaceChildren(...sources.map(one => h('button', {type: 'button', 'aria-pressed': String(one === source), onclick: () => { source = one; void load(); }}, one.name, h('b', {}, count(left.get(one.id))))));
  const group = h('select', {'aria-label': '分類', onchange: () => draw()});
  const all = h('input', {type: 'checkbox', onchange: () => {
    const on = all.checked;
    for (const video of shown) tick(video, on);
    draw(false);
  }}), allText = h('span', {role: 'status'}), allLabel = h('label', {className: 'check all'}, all, allText);
  /** 一鍵確認：全部一起看時只放很像的，選了某一種把握程度就是列出來的這些。 */
  const sure = () => old() ? [] : shown.filter(video => placesOf(video).length && (view || video.level === 'high'));
  const quick = button('', () => putIn(sure()), 'btn sun'), allRow = h('div', {className: 'all-row', hidden: true}, allLabel, quick);
  const list = h('ul', {className: 'sorting'}), empty = h('p', {hidden: true}), end = h('li', {className: 'end', 'aria-hidden': 'true'});

  // ---------- 下面固定的一條 ----------
  const chosen = h('strong', {role: 'status'}), go = button('', () => old() ? takeOut() : putTicked(), 'btn sun'), other = button('改放到…', () => moveTicked(), 'btn');
  const erasing = button('永久刪除', () => busy(erasing, () => wipe(rowsTicked())), 'link erase');
  const bar = h('div', {className: 'pick-bar', hidden: true}, h('div', {}, chosen, erasing, button('取消勾選', () => { ticked.clear(); draw(false); }, 'link')), h('div', {}, other, go));

  const tick = (video, on) => on ? ticked.add(video.id) : ticked.delete(video.id);
  async function choose(videos, before = [], tick = false) {
    const answer = await ask(videos.length === 1 ? '放到哪個分類？' : `這 ${count(videos.length)} 支放到哪個分類？`, before[0]);
    if (answer) for (const video of videos) { places.set(video.id, [answer]); if (tick) ticked.add(video.id); }
    drafts = drafts.filter(({id}) => [...places.values()].some(where => where.includes(id)));
    draw(false);
  }
  const rowsTicked = () => (old() ? data.sorted : data.videos).filter(({id}) => ticked.has(id));
  /** 看不出來的先問放到哪裡，選好再按一次。 */
  const putTicked = () => { const lost = rowsTicked().filter(video => !placesOf(video).length); return lost.length ? choose(lost, [], true) : putIn(rowsTicked()); };
  const moveTicked = () => old() ? moveOld(rowsTicked()) : choose(rowsTicked(), [], true);

  /** 永久刪除：先列出會刪掉什麼，確認了才刪。 */
  async function wipe(videos) {
    const {id} = source;
    if (!await eraseVideos(videos.map(video => ({source: id, id: video.id})), videos.filter(({id: one}) => !shown.some(video => video.id === one)).length)) return;
    const gone = new Set(videos.map(video => video.id));
    for (const video of gone) { places.delete(video); ticked.delete(video); }
    for (const video of videos) for (const inside of video.lists || []) { const one = data.lists.find(list => list.id === inside); if (one) one.total = Math.max(0, one.total - 1); }
    data.videos = data.videos.filter(video => !gone.has(video.id));
    data.sorted = data.sorted.filter(video => !gone.has(video.id));
    tell();
    changed(total(), true);
    draw(false);
  }

  // ---------- 一支影片 ----------
  const read = new Map(); // 看過的依據，同一支不重讀
  /** 「!」：判斷的依據，給擁有者自己看。點開才讀。 */
  async function basis(video, ids) {
    const key = `${source.id}/${video.id}/${ids}`;
    if (!read.has(key)) read.set(key, api(`/api/sync/${source.id}/sort?video=${video.id}&lists=${ids.map(encodeURIComponent)}`).catch(error => { read.delete(key); throw error; }));
    const {video: {file, title, caption, tags, topic, place, reasons}} = await read.get(key), hits = reasons[0]?.words || [];
    const text = (label, words, whole) => words && h('p', {className: 'basis'}, h('b', {}, label), whole ? words : marked(words, hits));
    return [
      ...reasons.map(({list: id, named, words: same, like}, index) => h('div', {className: 'reason-of'}, h('p', {}, h('b', {}, old() ? nameOf(id) : `${index + 1} ${nameOf(id)}`)),
        named && h('p', {}, '有寫到這個清單的名稱'), same.length > 0 && h('p', {}, `對到的字：${same.join('、')}`), like.length > 0 && h('p', {}, `最像的影片：${like.map(name => `「${name || '未命名影片'}」`).join('')}`), !named && !same.length && h('p', {}, '沒有找到線索'))),
      text('檔名', file || (file === null ? '現在讀不到，等一下再看' : '還沒存到雲端硬碟'), !file), text('標題', title || '沒有標題'), text('# 標籤', tags.length ? tags.map(tag => `#${tag.replace(/^[#＃]/, '')}`).join(' ') : '沒有標籤', !tags.length), text('說明', caption.trim() || '沒有說明', !caption.trim()),
      text('微信合集', topic), text('標記地點', place), hits.length > 0 && h('p', {className: 'basis'}, h('mark', {}, '這個顏色'), old() ? ' 是對到的字。' : ' 是第 1 名對到的字。')];
  }
  function row(video) {
    const on = ticked.has(video.id), where = placesOf(video);
    const box = h('input', {type: 'checkbox', checked: on, 'aria-label': `勾選「${video.title}」`, onchange: () => { tick(video, box.checked); redraw(video); }});
    const choice = (id, rank) => {
      const active = where.includes(id);
      return h('button', {type: 'button', 'aria-pressed': String(active), onclick: () => {
        if (old()) return moveOld([video], video.lists);
        places.set(video.id, [id]);
        return redraw(video);
      }}, rank ? h('b', {}, String(rank)) : icon('check'), h('span', {}, nameOf(id)));
    };
    const ranks = old() ? [] : video.picks.map(({list: id}) => id), level = levelOf(video);
    const yes = button('確認', () => busy(yes, () => putIn([video])), 'btn sun');
    yes.disabled = !where.length;
    const drop = button('刪除', () => busy(drop, () => wipe([video])), 'btn erase');
    drop.setAttribute('aria-label', `永久刪除「${video.title || '未命名影片'}」`);
    const retitle = button('改名', () => busy(retitle, async () => {
      const title = await renameVideo(source.id, video.id);
      if (!title) return;
      video.title = title;
      for (const key of read.keys()) if (key.startsWith(`${source.id}/${video.id}/`)) read.delete(key);
      redraw(video);
    }), 'btn plain');
    retitle.setAttribute('aria-label', `改「${video.title || '未命名影片'}」的名稱`);
    const about = [day(video.publishedAt), video.duration && clock(video.duration).replace(/^0(?=\d:)/, '')].filter(Boolean).join('・');
    return h('li', {dataset: {video: video.id, level: video.level ?? '', ...(on && {on: '1'})}},
      h('label', {className: 'what'}, box, h('span', {}, h('strong', {}, video.title || '未命名影片'), h('small', {}, !old() && h('em', {dataset: {look: LOOKS[level]}}, LEVELS[level]), about, tip(`「${video.title || '未命名影片'}」的判斷依據`, () => basis(video, old() ? video.lists : ranks))))),
      video.saved && h('a', {className: 'watch', href: `/api/sync/${source.id}/watch?id=${video.id}`, target: '_blank', rel: 'noopener', 'aria-label': `在雲端硬碟看「${video.title}」`}, h('img', {src: '/platforms/googledrive.svg', alt: '', width: 20, height: 20})),
      h('div', {className: 'places'}, ranks.map((id, index) => choice(id, index + 1)), where.filter(id => !ranks.includes(id)).map(id => choice(id)), !old() && button(video.picks.length ? '其他…' : '自己選…', () => choose([video], where)), h('div', {className: 'last'}, retitle, !old() && drop, !old() && yes, old() && drop)));
  }
  const redraw = video => { list.querySelector(`[data-video="${video.id}"]`)?.replaceWith(row(video)); drawBar(); };

  // ---------- 畫面 ----------
  const watcher = new IntersectionObserver(entries => { if (entries.at(-1).isIntersecting) next(); }, {rootMargin: '900px'});
  function next() {
    end.before(...shown.slice(drawn, drawn += PAGE).map(row));
    watcher.disconnect();
    if (drawn >= shown.length) end.remove(); else watcher.observe(end); // 重新觀察，捲得很快時才不會停在半路
  }
  function drawTabs() {
    const totals = Object.fromEntries(Object.keys(LEVELS).map(level => [level, data.videos.filter(video => levelOf(video) === level).length]));
    tabs.replaceChildren(...[['', '全部', data.videos.length], ...Object.entries(LEVELS).map(([level, label]) => [level, label, totals[level]]), ['sorted', '我放好的', data.sorted.length]]
      .map(([name, label, total]) => h('button', {type: 'button', dataset: {level: name}, 'aria-pressed': String(view === name), onclick: () => show(name)}, h('strong', {}, count(total)), label)));
  }
  function show(name) {
    if (old() !== (name === 'sorted')) { ticked.clear(); places.clear(); drafts = []; group.value = ''; }
    view = name;
    draw();
  }
  function drawGroups() {
    const totals = new Map(), before = group.value;
    for (const video of old() ? data.sorted : inView()) for (const id of old() ? video.lists : video.picks.slice(0, 1).map(({list: one}) => one)) totals.set(id, (totals.get(id) || 0) + 1);
    group.replaceChildren(h('option', {value: ''}, old() ? '全部分類' : '建議放到：全部'), ...data.lists.filter(({id}) => totals.has(id)).map(({id, name}) => h('option', {value: id}, `${name}（${count(totals.get(id) || 0)}）`)));
    group.value = before;
    if (group.selectedIndex < 0) group.value = '';
  }
  const inView = () => old() ? data.sorted : data.videos.filter(video => !view || levelOf(video) === view);
  const matches = video => {
    const wantedWords = words.value.replace(/[#＃]/g, ' ').trim().toLowerCase().split(/\s+/).filter(Boolean), text = `${video.title} ${(video.tags || []).join(' ')}`.toLowerCase();
    const mine = old() ? video.lists : video.picks.slice(0, 1).map(({list: id}) => id);
    return wantedWords.every(word => text.includes(word)) && (!group.value || mine.includes(group.value));
  };
  function drawBar() {
    const total = ticked.size, here = shown.filter(({id}) => ticked.has(id)).length;
    bar.hidden = !total;
    document.body.toggleAttribute('data-picking', total > 0);
    chosen.textContent = `已勾 ${count(total)} 支`;
    go.textContent = old() ? '移出分類' : '確認放進去';
    const many = sure().length;
    quick.hidden = !many || total > 0;
    quick.textContent = view ? `一鍵確認這 ${count(many)} 支` : `一鍵確認很像的 ${count(many)} 支`;
    all.checked = here > 0 && here === shown.length;
    all.indeterminate = here > 0 && here < shown.length;
  }
  /** again 是 false 時只更新勾選，捲到的位置與已經畫出來的列都留著。 */
  function draw(again = true) {
    if (!data) return;
    drawTabs();
    drawGroups();
    shown = inView().filter(matches);
    allText.textContent = `全選 ${count(shown.length)} 支`;
    allRow.hidden = !shown.length;
    empty.hidden = shown.length > 0;
    empty.textContent = words.value.trim() || group.value ? '找不到符合的影片，換個條件試試看。' : old() ? '還沒有自己放好的影片。' : view ? '這一類沒有影片。' : '這個視頻號的影片都分好了 🎉';
    const most = again ? 0 : drawn;
    list.replaceChildren(end);
    drawn = 0;
    do next(); while (drawn < most && drawn < shown.length);
    drawBar();
  }

  // ---------- 送出 ----------
  const byList = videos => {
    const found = new Map();
    for (const video of videos) for (const id of placesOf(video)) found.set(id, [...found.get(id) || [], video]);
    return lists().filter(({id}) => found.has(id)).map(one => [one, found.get(one.id)]);
  };
  /** 放好以後會不會傳到影音平台：分類要有勾在「要傳哪些影片」裡，長度等條件也要符合。 */
  const opened = () => { const open = new Set(data.lists.filter(({enabled}) => enabled).map(({id}) => id)); return ids => (ids || []).some(id => open.has(id)); };
  const ready = video => video.fits && !video.sent;
  function effects(videos) {
    const open = opened(), notes = ['雲端硬碟裡的影片、封面、.json 會自動搬過去，不花錢。'];
    const say = (text, test) => { const total = videos.filter(test).length; if (total) notes.push(text(count(total))); };
    say(total => `${total} 支會自動排進同步，傳到影音平台${source.settings.publish ? '' : '（第 2 階段打開以後才開始）'}。`, video => ready(video) && open(placesOf(video)) && !open(video.lists));
    say(total => `${total} 支原本會傳，改放以後要勾下面的分類才會傳。`, video => ready(video) && !open(placesOf(video)) && open(video.lists));
    say(total => `${total} 支已經上傳過，YouTube 會自動換到新的播放清單，Odysee 的標題也會換成新的名稱。`, video => video.sent && video.lists);
    say(total => `${total} 支不符合「要傳哪些影片」的長度或其他條件，放好也不會傳。`, video => !video.fits);
    return notes;
  }
  /** 還沒勾選要傳的分類，勾了會多傳幾支：原本就在裡面的，加上這次放進去的。 */
  const closedIn = groups => { const open = opened(); return groups.filter(([one]) => !one.enabled).map(([one, videos]) => [one.id, one.name, (one.more || 0) + videos.filter(video => ready(video) && !open(placesOf(video))).length]); };
  const send = async (body, text) => {
    const answer = await api(`/api/sync/${source.id}/sort`, body);
    toast(text);
    changed(total(), true);
    return answer;
  };
  const addOf = (groups, send) => groups.map(([{id, name, draft}, videos]) => ({...draft ? {name} : {list: id}, ...(send.has(id) && {send: true}), videos: videos.map(video => video.id)}));
  /** 一支、不用額度、也不會多傳影片的，按「確認」就放進去：那一列已經寫出要放到哪裡。其他的先列出「原本 → 改成」。 */
  function putIn(videos) {
    if (!videos.length) return null;
    const groups = byList(videos), closed = closedIn(groups), {publish, targets} = source.settings, sending = videos.filter(video => ready(video) && opened()(placesOf(video))).length;
    const costOf = chosen => {
      const total = sending + closed.filter(([id]) => chosen.has(id)).reduce((sum, [, , more]) => sum + more, 0);
      return sumCosts({youtube: videos.filter(({youtube}) => youtube).length * EACH.youtube.list, odysee: videos.filter(({odysee}) => odysee).length * EACH.odysee.update}, publish && uploadCost(Object.fromEntries(targets.map(name => [name, total]))));
    };
    const run = async chosen => {
      const {to, lists: fresh} = await send({add: addOf(groups, chosen)}, videos.length === 1 ? `放進「${groups[0][0].name}」了` : `${count(videos.length)} 支放好了`), real = new Map(groups.map(([{id}], index) => [id, to[index]]));
      const moved = new Set(videos.map(({id}) => id));
      // 不必整份重讀：建議留到下次打開再重算。其他影片選到一半的留著。
      data.sorted = [...videos.map(video => ({...video, lists: [...new Set(placesOf(video).map(id => real.get(id)))], filed: false})), ...data.sorted];
      data.videos = data.videos.filter(({id}) => !moved.has(id));
      for (const id of moved) { places.delete(id); ticked.delete(id); }
      for (const [video, where] of places) places.set(video, where.map(id => real.get(id) || id));
      drafts = drafts.filter(({id}) => !real.has(id));
      const more = new Map([...data.lists.map(one => [one.id, one.more]), ...closed.map(([id, , total]) => [real.get(id), total])]);
      data.lists = fresh.map(one => ({...one, more: one.enabled ? 0 : more.get(one.id) || 0}));
      tell();
      if (stale) await load(view); else draw(false);
    };
    const cost = costOf(new Set());
    if (videos.length === 1 && !closed.length && !cost.youtube && !cost.uploads && !cost.odysee) return run(new Set());
    return confirmChanges(`把 ${count(videos.length)} 支放進播放清單`, [
      ['待分類', data.videos.length, data.videos.length - videos.length],
      ...groups.map(([one, mine]) => [one.draft ? `${one.name}（新分類）` : one.name, one.total, one.total + mine.length, mine.map(({title}) => title)]),
    ], [...effects(videos)], '確認放進去', run, closed, costOf);
  }
  /** 放好的改放到別的分類。 */
  async function moveOld(videos, before = []) {
    const chosen = await ask(videos.length === 1 ? '改放到哪個分類？' : `這 ${count(videos.length)} 支改放到哪個分類？`, before[0]), answer = chosen && [chosen];
    if (stale) { await load(view); return; } // 剛才刪掉了有影片的分類
    if (!answer) { drafts = []; return; }
    const [add, remove] = [new Map(), new Map()], put = (map, id, video) => map.set(id, [...map.get(id) || [], video]);
    for (const video of videos) {
      for (const id of answer) if (!video.lists.includes(id)) put(add, id, video);
      for (const id of video.lists) if (!answer.includes(id)) put(remove, id, video);
    }
    const groupsOf = map => lists().filter(({id}) => map.has(id)).map(one => [one, map.get(one.id)]), [into, from] = [groupsOf(add), groupsOf(remove)];
    if (!into.length && !from.length) { drafts = []; return; }
    for (const video of videos) places.set(video.id, answer);
    const notes = effects(videos), closed = closedIn(into), open = opened(), sending = videos.filter(video => ready(video) && open(placesOf(video)) && !open(video.lists)).length, {publish, targets} = source.settings;
    places.clear();
    confirmChanges(`改放 ${count(videos.length)} 支影片`, [
      ...from.map(([one, mine]) => [one.name, one.total, one.total - mine.length, mine.map(({title}) => title)]),
      ...into.map(([one, mine]) => [one.draft ? `${one.name}（新分類）` : one.name, one.total, one.total + mine.length, mine.map(({title}) => title)]),
    ], [...notes, retagNote(source.settings, videos.filter(({youtube, odysee}) => youtube || odysee).length)].filter(Boolean), '確認改放', async chosen => {
      await send({add: addOf(into, chosen).map(change => ({...change, move: true}))}, `${count(videos.length)} 支改放好了`);
      await load(view);
    }, closed, chosen => {
      const total = sending + closed.filter(([id]) => chosen.has(id)).reduce((sum, [, , more]) => sum + more, 0);
      return sumCosts({youtube: videos.filter(({youtube}) => youtube).length * moveCost(source.settings), odysee: videos.filter(({odysee}) => odysee).length * EACH.odysee.update}, publish && uploadCost(Object.fromEntries(targets.map(name => [name, total]))));
    });
  }
  /** 移出分類。選了某一個分類時，只從那個分類移出來。 */
  function takeOut() {
    const videos = rowsTicked(), groups = new Map();
    for (const video of videos) for (const id of video.lists) if (!group.value || id === group.value) groups.set(id, [...groups.get(id) || [], video]);
    const from = [...groups].map(([id, mine]) => [data.lists.find(one => one.id === id), mine]).filter(([one]) => one);
    confirmChanges(`把 ${count(videos.length)} 支移出分類`, from.map(([one, mine]) => [one.name, one.total, one.total - mine.length, mine.map(({title}) => title)]), [
      '雲端硬碟裡的檔案會搬回「未分類」，影片不會刪掉。', '沒有分類的影片不會傳到影音平台，要再放進分類才會傳。', '已經放進 YouTube、乾淨世界播放清單的不會自動拿掉，要到那邊自己移除。',
      from.some(([one, mine]) => one.own && one.total === mine.length) && '自己新增的分類沒有影片以後，會跟著消失。'].filter(Boolean), '確認移出來', async () => {
      await send({remove: from.map(([{id}, mine]) => ({list: id, videos: mine.map(video => video.id)}))}, `${count(videos.length)} 支移出來了`);
      await load(view);
    });
  }

  function reset() {
    ticked.clear();
    places.clear();
    drafts = [];
    draw();
  }
  /** 還有幾支沒分類：上面的視頻號和頁面的分頁一起更新。 */
  function tell() {
    left.set(source.id, data.videos.length);
    drawAccounts();
    changed(total());
  }
  async function load(keep = '') {
    const turn = ++asked;
    data = null;
    stale = false;
    view = keep;
    group.value = '';
    bar.hidden = true;
    tabs.replaceChildren();
    drawAccounts();
    list.replaceChildren(h('li', {className: 'wait'}, '正在比對標籤、標題和說明…'));
    allRow.hidden = true;
    empty.hidden = true;
    try {
      const found = await api(`/api/sync/${source.id}/sort`);
      if (turn !== asked) return;
      data = found;
      tell();
      reset();
      if (sources.length > 1) history.replaceState(null, '', `${location.pathname}?source=${source.id}`);
    } catch (error) { if (turn === asked) list.replaceChildren(h('li', {className: 'wait'}, `沒有讀到：${error.message}`, button('再試一次', () => load(keep), 'link'))); }
  }
  void load();
  return h('div', {className: 'sorter'}, h('section', {className: 'box'}, account, tabs, h('div', {className: 'filters'}, words, group), allRow, list, empty), bar);
}

/**
 * 整理分類：微信那邊沒有分類的影片，每支列出最適合的前三個分類，由擁有者一支一支決定或勾選一批一起放，也可以新增分類。
 * 先勾好，按「放進分類」會列出「原本 → 改成」，確認了才送出。放好的隨時可以移出來。
 */
import {loadSession, setupTheme} from './account.js';
import {api} from './api.js';
import {isVague, NOT_VAGUE} from './category.js';
import {$, busy, button, clock, day, dialog, h, icon, sign, term, tip, toast} from './dom.js';

const LEVELS = {high: '很像', maybe: '可能', low: '沒把握', none: '看不出來'};
const levelOf = video => video.level || 'none';
const BY = {tags: '看標籤', title: '看標題', caption: '看說明'};
const LOOKS = {high: 'done', maybe: 'working', low: 'waiting', none: 'failed'};
const PAGE = 60;
const plain = name => name.replace(/[^\p{L}\p{M}\p{N}]+/gu, '').toLowerCase();
const count = number => number.toLocaleString();

/** 選分類的視窗，也可以新增。每支影片只能屬於一個播放清單，所以只能選一個。回傳 [編號]，取消是 null。 */
const pick = (title, lists, chosen, make) => new Promise(resolve => {
  let answer = null, picked = chosen[0] || '';
  const box = h('div', {className: 'list-chips'}), name = h('input', {type: 'text', maxLength: 30, placeholder: '新分類的名稱', 'aria-label': '新分類的名稱', enterKeyHint: 'done'});
  const chip = ({id, name: label, total}) => {
    const input = h('input', {type: 'radio', name: 'place', checked: picked === id, 'aria-label': `${label}，現在有 ${total} 支`, onchange: () => { picked = id; say(); }});
    return h('label', {className: 'list-chip'}, input, h('span', {}, icon('check'), h('i', {}, label), h('b', {}, count(total))));
  };
  const draw = () => { box.replaceChildren(...lists().map(chip)); say(); };
  const say = () => { yes.disabled = !picked; };
  const add = () => {
    const label = name.value.replace(/\s+/g, ' ').trim();
    if (!plain(label)) return name.focus();
    if (isVague(label)) return toast(NOT_VAGUE, 'bad');
    const same = lists().find(list => plain(list.name) === plain(label));
    if (same) toast(`已經有「${same.name}」，幫你選好了`);
    picked = same?.id || make(label);
    name.value = '';
    draw();
    return box.lastElementChild.scrollIntoView({block: 'nearest'});
  };
  const yes = h('button', {className: 'btn sun', type: 'button', onclick: () => { answer = [picked]; node.close(); }}, '放到這個分類');
  const node = dialog(title, box, h('form', {className: 'new-list', onsubmit: event => { event.preventDefault(); add(); }}, name, h('button', {className: 'btn small', type: 'submit'}, '新增分類')),
    h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
  node.classList.add('picker');
  node.addEventListener('close', () => resolve(answer));
  draw();
});

/** 列出「原本 → 改成」，按了確認才做。changes 是 [分類, 原本幾支, 改成幾支, 有哪些影片]；closed 是還沒勾選要傳的分類 [編號, 名稱, 勾了會多傳幾支]，直接在這裡問要不要傳，run 收到勾了哪些。 */
const confirmChanges = (title, changes, notes, yes, run, closed = []) => {
  const send = new Set(), all = button('全選', () => { for (const input of asking.querySelectorAll('input:not(:checked)')) input.click(); }, 'link');
  const asking = h('div', {className: 'asking'}, h('div', {className: 'part-head'}, h('strong', {}, closed.length > 1 ? '這些分類也要傳嗎？' : '這個分類也要傳嗎？', tip('這個分類也要傳嗎？', '「要傳哪些影片」還沒有勾這個分類，不勾就不會傳到影音平台。', '勾起來，這個分類裡所有符合條件的影片都會傳，數字是會多傳幾支。', '之後可以到「微信帳號」的「要傳哪些影片」改。')), closed.length > 1 && all),
    h('div', {className: 'list-chips'}, closed.map(([id, label, more]) => {
      const input = h('input', {type: 'checkbox', 'aria-label': `「${label}」也要傳，會多傳 ${more} 支`, onchange: () => { if (input.checked) send.add(id); else send.delete(id); }});
      return h('label', {className: 'list-chip'}, input, h('span', {}, icon('check'), h('i', {}, label), h('b', {}, `多傳 ${count(more)} 支`)));
    })));
  const go = button(yes, () => busy(go, async () => { await run(send); node.close(); }), 'btn sun');
  const node = dialog(title,
    h('ul', {className: 'moves'}, changes.map(([label, from, to, titles]) => {
      const line = [h('strong', {}, label), h('span', {}, `${count(from)} → ${count(to)} 支`)];
      return h('li', {}, titles ? h('details', {}, h('summary', {}, line), h('ol', {}, titles.map(text => h('li', {}, text)))) : h('div', {}, line));
    })),
    notes.length > 0 && h('ul', {className: 'effects'}, notes.map(note => h('li', {}, note))), closed.length > 0 && asking,
    h('div', {className: 'row ends'}, button('取消', () => node.close()), go));
};

function sorter(sources, wanted) {
  let source = sources.find(({id}) => id === wanted.get('source')) || sources[0], data = null, view = '', asked = 0, shown = [], drawn = 0;
  let drafts = []; // 還沒送出的新分類
  const places = new Map(), ticked = new Set(); // 每支影片要放到哪些分類；勾選了哪幾支
  const old = () => view === 'sorted';

  const lists = () => [...data.lists, ...drafts], nameOf = id => lists().find(list => list.id === id)?.name || '';
  const make = name => { const id = `new:${name}`; drafts.push({id, name, total: 0, enabled: false, draft: true}); return id; };
  const placesOf = video => places.get(video.id) || (old() ? video.lists : video.picks.slice(0, 1).map(({list}) => list));

  // ---------- 篩選 ----------
  const tabs = h('div', {className: 'states', role: 'group', 'aria-label': '依把握程度篩選'});
  let typing;
  const words = h('input', {type: 'search', placeholder: '搜尋標題或 # 標籤', 'aria-label': '搜尋影片', enterKeyHint: 'search', oninput: () => { clearTimeout(typing); typing = setTimeout(draw, 250); }});
  const account = h('select', {'aria-label': '同步帳號', hidden: sources.length < 2, onchange: () => { source = sources.find(({id}) => id === account.value); void load(); }}, sources.map(({id, name}) => h('option', {value: id}, name)));
  account.value = source.id;
  const group = h('select', {'aria-label': '分類', onchange: () => draw()});
  const all = h('input', {type: 'checkbox', onchange: () => {
    const on = all.checked;
    for (const video of shown) tick(video, on, true);
    const left = on ? shown.filter(({id}) => !ticked.has(id)).length : 0;
    if (left) toast(`有 ${left} 支看不出來，請按「自己選分類…」`);
    draw(false);
  }}), allText = h('span', {role: 'status'}), allRow = h('label', {className: 'check all', hidden: true}, all, allText);
  const lost = h('p', {className: 'remind', hidden: true}); // 看不出來的不多，另外提醒，免得埋在後面
  const list = h('ul', {className: 'sorting'}), empty = h('p', {hidden: true}), end = h('li', {className: 'end', 'aria-hidden': 'true'});

  // ---------- 下面固定的一條 ----------
  const chosen = h('strong', {role: 'status'}), go = button('', () => old() ? takeOut() : putIn(), 'btn sun'), other = button('改放到…', () => moveTicked(), 'btn');
  const bar = h('div', {className: 'pick-bar', hidden: true}, h('div', {}, chosen, button('取消勾選', () => { ticked.clear(); draw(false); }, 'link')), h('div', {}, other, go));

  /** 勾選時一定要有地方放：看不出來的先問放到哪裡。 */
  function tick(video, on, many = false) {
    if (!on) return ticked.delete(video.id);
    if (placesOf(video).length) return ticked.add(video.id);
    if (!many) void choose([video]);
    return null;
  }
  async function choose(videos, before = []) {
    const answer = await pick(videos.length === 1 ? '放到哪個分類？' : `這 ${count(videos.length)} 支放到哪個分類？`, lists, before, make);
    if (answer) for (const video of videos) { places.set(video.id, answer); ticked.add(video.id); }
    drafts = drafts.filter(({id}) => [...ticked].some(video => places.get(video)?.includes(id)));
    draw(false);
  }
  const rowsTicked = () => (old() ? data.sorted : data.videos).filter(({id}) => ticked.has(id));
  const moveTicked = () => old() ? moveOld(rowsTicked()) : choose(rowsTicked());

  // ---------- 一支影片 ----------
  function row(video) {
    const on = ticked.has(video.id), where = placesOf(video), hits = new Set((video.picks || []).filter(({list: id}) => where.includes(id)).flatMap(({tags}) => tags));
    const box = h('input', {type: 'checkbox', checked: on, 'aria-label': `勾選「${video.title}」`, onchange: () => { tick(video, box.checked); redraw(video); }});
    const choice = (id, rank) => {
      const active = on && where.includes(id);
      return h('button', {type: 'button', 'aria-pressed': String(active), onclick: () => {
        if (old()) return moveOld([video], video.lists);
        if (active && where.length === 1) ticked.delete(video.id);
        else { places.set(video.id, [id]); ticked.add(video.id); }
        return redraw(video);
      }}, rank ? h('b', {}, String(rank)) : icon('check'), h('span', {}, nameOf(id)));
    };
    const ranks = old() ? [] : video.picks.map(({list: id}) => id), first = video.picks?.[0];
    const about = [day(video.publishedAt), video.duration && clock(video.duration).replace(/^0(?=\d:)/, '')].filter(Boolean).join('・');
    return h('li', {dataset: {video: video.id, level: video.level ?? '', ...(on && {on: '1'})}},
      h('label', {className: 'what'}, box, h('span', {}, h('strong', {}, video.title || '未命名影片'), h('small', {}, about))),
      video.saved && h('a', {className: 'watch', href: `/api/sync/${source.id}/watch?id=${video.id}`, target: '_blank', rel: 'noopener', 'aria-label': `在雲端硬碟看「${video.title}」`}, h('img', {src: '/platforms/googledrive.svg', alt: '', width: 20, height: 20})),
      !old() && h('p', {className: 'why'}, h('em', {dataset: {look: LOOKS[levelOf(video)]}}, first ? `${LEVELS[video.level]}・${BY[first.by]}` : LEVELS.none), !first && h('strong', {}, '標題、標籤、說明都沒有線索'), video.tags.map((tag, index) => h('span', hits.has(index) ? {dataset: {hit: '1'}} : {}, `#${tag}`))),
      h('div', {className: 'places'}, ranks.map((id, index) => choice(id, index + 1)), where.filter(id => !ranks.includes(id)).map(id => choice(id)), !old() && button(video.picks.length ? '其他…' : '自己選分類…', () => choose([video], on ? where : []))));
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
    tabs.replaceChildren(...[['', '沒有分類', data.videos.length], ...Object.entries(LEVELS).map(([level, label]) => [level, label, totals[level]]), ['sorted', '我放好的', data.sorted.length]]
      .map(([name, label, total]) => h('button', {type: 'button', dataset: {level: name}, 'aria-pressed': String(view === name), onclick: () => show(name)}, h('strong', {}, count(total)), label)));
    lost.hidden = !totals.none || Boolean(view);
    lost.replaceChildren(h('span', {}, `${count(totals.none)} 支看不出來，要請你自己選`), button('列出來', () => { words.value = ''; group.value = ''; show('none'); }, 'btn small'));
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
    go.textContent = old() ? '移出分類' : '放進分類';
    all.checked = here > 0 && here === shown.length;
    all.indeterminate = here > 0 && here < shown.length;
  }
  /** again 是 false 時只更新勾選，捲到的位置與已經畫出來的列都留著。 */
  function draw(again = true) {
    if (!data) return;
    drawTabs();
    drawGroups();
    shown = inView().filter(matches);
    allText.textContent = `全選這 ${count(shown.length)} 支`;
    allRow.hidden = !shown.length;
    empty.hidden = shown.length > 0;
    empty.textContent = words.value.trim() || group.value ? '找不到符合的影片，換個條件試試看。' : old() ? '還沒有自己放好的影片。' : view ? '這一類沒有影片。' : '每一支影片都有分類了。';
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
    const open = opened(), notes = ['雲端硬碟裡的影片、封面、.json 會自動搬到分類的資料夾，不花錢。'];
    const say = (text, test) => { const total = videos.filter(test).length; if (total) notes.push(text(count(total))); };
    say(total => `${total} 支會自動排進同步，傳到影音平台${source.settings.publish ? '' : '（第 2 階段打開以後才開始）'}。`, video => ready(video) && open(placesOf(video)) && !open(video.lists));
    say(total => `${total} 支原本會傳，改放以後要勾下面的分類才會傳。`, video => ready(video) && !open(placesOf(video)) && open(video.lists));
    say(total => `${total} 支已經上傳過，下次同步時 YouTube 會自動換到新的播放清單，原本的會拿掉。`, video => video.sent && video.lists && open(placesOf(video)));
    say(total => `${total} 支不符合「要傳哪些影片」的長度或其他條件，放好也不會傳。`, video => !video.fits);
    return notes;
  }
  /** 還沒勾選要傳的分類，勾了會多傳幾支：原本就在裡面的，加上這次放進去的。 */
  const closedIn = groups => { const open = opened(); return groups.filter(([one]) => !one.enabled).map(([one, videos]) => [one.id, one.name, (one.more || 0) + videos.filter(video => ready(video) && !open(placesOf(video))).length]); };
  const send = async (body, text) => {
    const answer = await api(`/api/sync/${source.id}/sort`, body);
    toast(text);
    return answer;
  };
  const addOf = (groups, send) => groups.map(([{id, name, draft}, videos]) => ({...draft ? {name} : {list: id}, ...(send.has(id) && {send: true}), videos: videos.map(video => video.id)}));
  function putIn() {
    const videos = rowsTicked(), groups = byList(videos), closed = closedIn(groups);
    confirmChanges(`把 ${count(videos.length)} 支放進分類`, [
      ['沒有分類的', data.videos.length, data.videos.length - videos.length],
      ...groups.map(([one, mine]) => [one.draft ? `${one.name}（新分類）` : one.name, one.total, one.total + mine.length, mine.map(({title}) => title)]),
    ], effects(videos), '確認放進去', async chosen => {
      const {to, lists: fresh} = await send({add: addOf(groups, chosen)}, `${count(videos.length)} 支放好了`), real = new Map(groups.map(([{id}], index) => [id, to[index]]));
      const moved = new Set(videos.map(({id}) => id));
      // 不必整份重讀：建議留到下次打開再重算。
      data.sorted = [...videos.map(video => ({...video, lists: [...new Set(placesOf(video).map(id => real.get(id)))], filed: false})), ...data.sorted];
      data.videos = data.videos.filter(({id}) => !moved.has(id));
      const more = new Map([...data.lists.map(one => [one.id, one.more]), ...closed.map(([id, , total]) => [real.get(id), total])]);
      data.lists = fresh.map(one => ({...one, more: one.enabled ? 0 : more.get(one.id) || 0}));
      reset();
    }, closed);
  }
  /** 放好的改放到別的分類。 */
  async function moveOld(videos, before = []) {
    const answer = await pick(videos.length === 1 ? '改放到哪個分類？' : `這 ${count(videos.length)} 支改放到哪個分類？`, lists, before, make);
    if (!answer) { drafts = []; return; }
    const [add, remove] = [new Map(), new Map()], put = (map, id, video) => map.set(id, [...map.get(id) || [], video]);
    for (const video of videos) {
      for (const id of answer) if (!video.lists.includes(id)) put(add, id, video);
      for (const id of video.lists) if (!answer.includes(id)) put(remove, id, video);
    }
    const groupsOf = map => lists().filter(({id}) => map.has(id)).map(one => [one, map.get(one.id)]), [into, from] = [groupsOf(add), groupsOf(remove)];
    if (!into.length && !from.length) { drafts = []; return; }
    for (const video of videos) places.set(video.id, answer);
    const notes = effects(videos), closed = closedIn(into);
    places.clear();
    confirmChanges(`改放 ${count(videos.length)} 支影片`, [
      ...from.map(([one, mine]) => [one.name, one.total, one.total - mine.length, mine.map(({title}) => title)]),
      ...into.map(([one, mine]) => [one.draft ? `${one.name}（新分類）` : one.name, one.total, one.total + mine.length, mine.map(({title}) => title)]),
    ], notes, '確認改放', async chosen => {
      await send({add: addOf(into, chosen), remove: from.map(([{id}, mine]) => ({list: id, videos: mine.map(video => video.id)}))}, `${count(videos.length)} 支改放好了`);
      await load(view);
    }, closed);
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
  async function load(keep = '') {
    const turn = ++asked;
    data = null;
    view = keep;
    group.value = '';
    bar.hidden = true;
    tabs.replaceChildren();
    list.replaceChildren(h('li', {className: 'wait'}, '正在比對標籤、標題和說明…'));
    allRow.hidden = true;
    empty.hidden = true;
    try {
      const found = await api(`/api/sync/${source.id}/sort`);
      if (turn !== asked) return;
      data = found;
      reset();
      if (sources.length > 1) history.replaceState(null, '', `${location.pathname}?source=${source.id}`);
    } catch (error) { if (turn === asked) list.replaceChildren(h('li', {className: 'wait'}, `沒有讀到：${error.message}`, button('再試一次', () => load(keep), 'link'))); }
  }
  void load();
  return [h('section', {className: 'box'}, account, tabs, lost, h('div', {className: 'filters'}, words, group), allRow, list, empty), bar];
}

const box = (title, text, label, href) => h('section', {className: 'box'}, h('h2', {}, title), h('p', {}, text), h('div', {className: 'row'}, h('a', {className: 'btn sun', href}, label)));

setupTheme();
$('h1').append(tip('整理分類',
  '微信那邊沒有分類的影片，每支列出最適合的前三個分類，1 最適合。點分類就是選它，再按下面的「放進分類」。',
  term('只能一個', '每支影片只能屬於一個播放清單，所以只能放進一個分類。微信分好的不能改。'),
  term('依據', '先看 # 標籤，再看標題，最後看說明，和已經分好的影片比對。全部用已經存好的資料算，不查微信、不花錢。'),
  sign('done', '很像', '拿已經分好的影片試過，第 1 個大約十支對九支以上。'), sign('working', '可能', '大約十支對七、八支，看一下標題再決定。'), sign('waiting', '沒把握', '大約對一半，請自己選。'), sign('failed', '看不出來', '標題、標籤、說明都沒有線索，沒有建議，要請你自己選。'),
  sign('hit', '藍色的標籤', '和選的分類裡的影片一樣的標籤。'),
  term('一次放很多支', '上面先選「很像」或某一個分類，再按「全選」。「改放到…」可以一起改成別的分類，或新增分類。'),
  term('放好以後', '影片要有分類才會傳到影音平台，會放進「帳號名稱-分類」這個播放清單。雲端硬碟的檔案會搬到分類的資料夾；帳號還在存影片時，存完才搬。放錯了，到「我放好的」移出來。'),
  term('改放已經上傳的', 'YouTube 會自動換到新的播放清單。Odysee 的標題要到「更新已上傳的影片」更新；乾淨世界原本的播放清單要自己移除。')));
const member = await loadSession(), root = $('#sort');
if (!member?.isOwner) root.replaceChildren(member ? box('這裡只有頻道擁有者能用', '你的帳號可以正常下載和收藏。', '回首頁', '/') : box('請先登入', '登入擁有者帳號後，就能整理影片的分類。', '登入', '/auth/login'));
else {
  try {
    const sources = (await api('/api/sync')).sources.filter(({settings}) => !settings.hidden);
    root.replaceChildren(...sources.length ? sorter(sources, new URLSearchParams(location.search)) : [box('還沒有可以整理的帳號', '加入微信帳號、讀到影片以後，就能在這裡分類。', '微信帳號', '/accounts')]);
  } catch (error) { root.replaceChildren(h('p', {}, error.message)); }
}

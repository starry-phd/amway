/** 「要傳哪些影片」：長度、播放清單、標題、標籤與條件。改了就自動儲存，數量馬上跟著變，可以復原（擁有者 2026-12-24 指定，不必再按確認）。 */
import {api} from './api.js';
import {confirmCost, uploadCost} from './cost.js';
import {busy, button, dialog, h, icon, item, lasting, sign, term, tip, toast} from './dom.js';
import {lengthPicker, tellSpan} from './length.js';
import {tally} from './tally.js';
import {titleList} from './titles.js';

export const PLATFORMS = {youtube: 'YouTube', gjw: '乾淨世界', odysee: 'Odysee'};
const MOST = 80, FAST = 2000; // 不限支數時，一天大約能傳幾支：YouTube 有額度限制，其他平台沒有（2026-12-25 實測 Odysee 一支約 14 秒，長的影片會久一點）
export const daysFor = (waiting, perDay, targets = ['youtube']) => Math.ceil(waiting / (perDay || (targets.includes('youtube') ? MOST : FAST)));

const minutes = seconds => Math.round(seconds / 6) / 10;
/** 把一批的條件寫成一句話。 */
export function sentence({list, seconds, most, from, to, words, tags}, lists) {
  const date = value => value.replaceAll('-', '/');
  return [
    list && (lists.find(({id}) => id === list)?.name || '已經不在的清單'),
    seconds && most ? `${minutes(seconds)}～${minutes(most)} 分鐘` : seconds ? `${minutes(seconds)} 分鐘以上` : most ? `不到 ${minutes(most)} 分鐘` : '',
    from && to ? `${date(from)}～${date(to)}` : from ? `${date(from)} 以後` : to ? `${date(to)} 以前` : '',
    words && `標題有「${words}」`,
    tags && `標籤有「${tags.replaceAll(' ', '」或「')}」`,
  ].filter(Boolean).join('・') || '全部影片';
}

/** 對全部影片都有效的限制，寫成一句話。 */
export const limits = settings => [
  (settings.skipSeconds || settings.maxSeconds) && `長度 ${tellSpan(settings)}`, settings.without && `標題沒有「${settings.without.replaceAll(' ', '」「')}」`, settings.withoutTags && `標籤沒有「${settings.withoutTags.replaceAll(' ', '」「')}」`,
].filter(Boolean).join('、');

/** 停下來一會兒才執行，而且只留最後一次的結果。cancel 之後，還在路上的結果也不算。 */
function settle(run, apply) {
  let timer, turn = 0;
  const cancel = () => { clearTimeout(timer); turn++; };
  return {cancel, ask(...values) {
    cancel();
    const mine = turn;
    timer = setTimeout(async () => {
      const result = await run(...values).catch(error => ({error: error.message}));
      if (mine === turn) apply(result);
    }, 300);
  }};
}

/** 填 # 標籤的欄位：下面列出這個帳號用過的標籤，點一下就加進去，再點一次拿掉。「中國」是標籤裡有這些字，「#中國」是剛好就是這個標籤。 */
function tagField(id, label, value, {oninput = () => {}, onchange = () => {}} = {}) {
  const input = h('input', {type: 'text', maxLength: 200, value, placeholder: '例如：中國 #抽獎', oninput: () => { oninput(input.value); look(); }, onchange: () => onchange(input.value), onfocus: () => look()});
  const note = h('p', {}), row = h('div', {className: 'row'}), found = h('div', {className: 'tags', hidden: true}, note, row);
  const words = () => input.value.split(/\s+/).filter(Boolean);
  const typing = () => /\s$/.test(input.value) || (words().at(-1) || '#').startsWith('#') ? '' : words().at(-1); // 打到一半、還沒選標籤的字
  const paint = () => [...row.children].forEach(item => item.setAttribute('aria-pressed', String(words().includes(item.value))));
  const asking = settle(word => api(`/api/sync/${id}/tags?q=${encodeURIComponent(word)}`), ({tags = [], videos}) => {
    const word = typing();
    found.hidden = !tags.length;
    note.textContent = word ? `標籤裡有「${word}」的共 ${videos.toLocaleString()} 支。只要其中幾個標籤的話，點下面：` : '常用的標籤：';
    row.replaceChildren(...tags.map(({name, total}) => h('button', {className: 'btn small', type: 'button', value: `#${name}`,
      onmousedown: event => event.preventDefault(), // 焦點留在欄位裡，不會先把打到一半的字送出去
      onclick: event => {
        const tag = event.currentTarget.value, half = typing(), now = words();
        input.value = (now.includes(tag) ? now.filter(item => item !== tag) : [...half ? now.slice(0, -1) : now, tag]).join(' ');
        paint();
        oninput(input.value);
        onchange(input.value);
      }}, `#${name}`, h('small', {}, String(total)))));
    paint();
  });
  const look = () => asking.ask(typing());
  return {input, node: h('div', {className: 'field'}, h('label', {className: 'field'}, h('span', {}, label), input), found)};
}

/** 設定一批的條件，每一項都可以空著。preview 會算出符合幾支。 */
function batchDialog(id, title, batch, lists, preview, onsave) {
  const list = h('select', {}, h('option', {value: ''}, '全部清單'), lists.map(({id, name}) => h('option', {value: id}, name)));
  list.value = batch.list;
  const number = (label, value) => h('input', {type: 'number', min: 0, max: 600, step: 'any', inputMode: 'decimal', 'aria-label': label, placeholder: '不限', value: value ? minutes(value) : ''});
  const [least, most] = [number('至少幾分鐘', batch.seconds), number('不到幾分鐘', batch.most)];
  const [from, to] = [['從哪一天', batch.from], ['到哪一天', batch.to]].map(([label, value]) => h('input', {type: 'date', 'aria-label': label, value}));
  const words = h('input', {type: 'text', maxLength: 60, value: batch.words, placeholder: '例如：早餐'}), tags = tagField(id, '# 標籤有其中一個', batch.tags || '', {onchange: () => asking.ask()});
  const save = h('button', {className: 'btn sun', type: 'submit'}, '確定'), found = h('p', {className: 'found', role: 'status'}, '計算中…');
  const values = () => ({list: list.value, seconds: Math.round(least.value * 60), most: Math.round(most.value * 60), from: from.value, to: to.value, words: words.value, tags: tags.input.value});
  const asking = settle(() => preview({batches: [values()], rest: false}), ({error, count: matched}) => { found.textContent = error || `符合 ${matched.total.toLocaleString()} 支${matched.total ? `，共 ${lasting(matched.seconds)}` : '，請放寬條件'}`; });
  asking.ask();
  const node = dialog(title, h('form', {oninput: () => asking.ask(), onsubmit: event => {
    event.preventDefault();
    void busy(save, async () => {
      await onsave(values());
      node.close();
    });
  }},
  h('label', {className: 'field'}, h('span', {}, '播放清單'), list),
  h('div', {className: 'field'}, h('span', {}, '影片長度（分鐘）'), h('div', {className: 'span'}, least, '～', most)),
  h('div', {className: 'field'}, h('span', {}, '發布日期'), h('div', {className: 'span dates'}, from, '～', to)),
  h('label', {className: 'field'}, h('span', {}, '標題有這些字'), words), tags.node, found,
  h('div', {className: 'row ends'}, button('取消', () => node.close()), save)));
}

const REASONS = {twins: '重複，改傳另一支', unsorted: '還沒分類', short: '太短', long: '太長', words: '標題有不要的字', tags: '標籤有不要的字', lists: '清單沒勾', batches: '不符合條件'};
/** 這裡管的設定，改了就自動儲存。其他設定還是要按「確認修改」。 */
const OWN = ['skipSeconds', 'maxSeconds', 'without', 'withoutTags', 'batches', 'rest'];
const pick = (from, names) => Object.fromEntries(names.map(name => [name, from[name]]));
const same = (one, other) => JSON.stringify(one) === JSON.stringify(other);

/** 離開頁面前馬上存；還沒存完就先問一聲。 */
const open = new Set();
document.addEventListener('visibilitychange', () => { if (document.hidden) for (const box of open) box.save(); });
addEventListener('beforeunload', event => { for (const box of open) if (box.busy()) { box.save(); event.preventDefault(); } });

/**
 * apply 收到存好以後的整份資料。
 * 數量在瀏覽器裡算（tally.js），拖到一半也看得到；標題、標籤和條件要查資料庫，停下來一會兒才重算。
 */
export function filterBox(id, apply) {
  const path = `/api/sync/${id}`;
  let source = null, draft = {}; // draft 是平台設定那邊還沒確認的修改，也會影響數量
  let mine = {}, ticks = new Map(), sending = {mine: {}, ticks: new Map()}, sliding = null; // 改了還沒存的、正在存的、正在拖的
  let saving = null, timer = 0, past = [], undoing = false, undone = null, figures = null, basis = '', readAt = 0, readTotal = 0;

  const settings = () => ({...source.settings, ...draft, ...sending.mine, ...mine, ...sliding});
  const ticked = list => ticks.get(list.id) ?? sending.ticks.get(list.id) ?? list.enabled;
  const dirty = () => Object.keys(mine).length > 0 || ticks.size > 0;

  // ---------- 儲存 ----------
  /**
   * 同步開著的時候，條件一放寬就會馬上開始傳：先列出會多用掉多少，確認了才存（擁有者 2026-12-25 指定）。
   * 沒有多傳、或還沒打開同步的，照舊直接存，不必確認。
   */
  const agreed = async () => {
    const {publish, targets} = source.settings;
    if (!publish) return true;
    const next = await api(`${path}/preview`, {settings: {...source.settings, ...mine}, changes: [...ticks].map(([list, enabled]) => ({id: list, enabled}))}), left = ({platforms}, name) => platforms[name].total - platforms[name].done;
    const more = Object.fromEntries(targets.map(name => [name, Math.max(0, left(next, name) - left(source, name))])), most = Math.max(0, ...Object.values(more));
    if (!most) return true;
    return new Promise(resolve => {
      let yes = false;
      confirmCost({title: `會多傳 ${most.toLocaleString()} 支`, notes: ['同步開著，確認後幾分鐘內就會開始傳。', '按「取消」就改回原本的條件。'], cost: uploadCost(more), yes: '確認修改', run: () => { yes = true; }}).addEventListener('close', () => resolve(yes));
    });
  };
  const save = () => {
    clearTimeout(timer);
    if (saving || !dirty()) return saving;
    const before = {settings: pick(source.settings, OWN), on: new Set(source.lists.filter(({enabled}) => enabled).map(({id: list}) => list))}, again = undoing;
    undoing = false;
    saving = Promise.resolve().then(async () => { // 下一步才開始，畫面更新時 saving 才有值，不會閃一下舊的數量
      try {
        while (dirty()) { // 存的時候又改了，就接著存
          if (!await agreed()) {
            [mine, ticks] = [{}, new Map()];
            if (again) past.push(undone);
            return;
          }
          sending = {mine, ticks};
          [mine, ticks] = [{}, new Map()];
          draw();
          const {mine: changed, ticks: flips} = sending;
          if (Object.keys(changed).length) { const next = await api(path, {settings: changed}); sending = {mine: {}, ticks: flips}; apply(next); }
          if (flips.size) { const next = await api(`${path}/lists`, {changes: [...flips].map(([list, enabled]) => ({id: list, enabled}))}); sending = {mine: {}, ticks: new Map()}; apply(next); }
        }
        if (!again) past.push(before);
      } catch (error) {
        [mine, ticks, sending] = [{}, new Map(), {mine: {}, ticks: new Map()}];
        toast(`沒有存到，已改回原本的條件：${error.message}`, 'bad');
      } finally {
        saving = null;
        draw();
      }
    });
    return saving;
  };
  /** 改了什麼，和存好的一樣就不必存。wait 毫秒內又改的一起存。 */
  const change = (next, flips = [], wait = 0) => {
    const base = {...source.settings, ...sending.mine};
    for (const [name, value] of Object.entries(next)) if (same(value, base[name])) delete mine[name]; else mine[name] = value;
    for (const [list, enabled] of flips) if (enabled === (sending.ticks.get(list) ?? source.lists.find(({id: one}) => one === list).enabled)) ticks.delete(list); else ticks.set(list, enabled);
    clearTimeout(timer);
    timer = setTimeout(save, wait);
    draw();
  };
  const undo = () => {
    const was = past.pop();
    if (!was) return;
    undoing = true;
    undone = was;
    change(was.settings, source.lists.map(({id: list}) => [list, was.on.has(list)]));
  };
  const self = {save, busy: () => dirty() || Boolean(saving)};
  open.add(self);

  // ---------- 讀取計算用的資料 ----------
  const key = now => JSON.stringify([now.without, now.withoutTags, now.batches]);
  let trying = {}; // 正在打的字
  const figure = settle(async wanted => ({wanted: key(wanted), total: source.backup.total, found: await api(`${path}/figures`, {settings: pick(wanted, ['without', 'withoutTags', 'batches'])})}),
    ({error, wanted, total, found}) => {
      if (error) return toast(error, 'bad');
      [figures, basis, readAt, readTotal] = [found, wanted, Date.now(), total];
      return draw();
    });
  /** 打開這一項才讀。條件換了要重讀；影片變多了，一分鐘最多重讀一次。 */
  const read = () => {
    if (!node.open || !source) return;
    const wanted = {...settings(), ...trying};
    if (key(wanted) !== basis || (source.backup.total !== readTotal && Date.now() - readAt > 60000)) figure.ask(wanted);
  };

  // ---------- 畫面 ----------
  const total = h('b', {role: 'status'}), titles = titleList(id), detail = h('span'), state = h('small', {role: 'status'}), back = button('復原', undo, 'btn small');
  const bar = h('div', {className: 'tally-bar'}, h('button', {type: 'button', title: '看會傳的影片', onclick: titles.open}, h('strong', {}, total, icon('list')), detail), state, back);
  const span = lengthPicker(now => { sliding = now; draw(); }, now => { sliding = null; change(now); });

  const chips = h('div', {className: 'list-chips', role: 'group', 'aria-label': '播放清單'}), listCount = h('small');
  const setAll = enabled => change({}, source.lists.map(({id: list}) => [list, enabled]));
  const listBox = h('div', {className: 'filter-part'}, h('div', {className: 'part-head'}, h('strong', {}, '播放清單', tip('播放清單', '後面的數字是「已傳/全部」。例如 0/26，是 26 支都還沒傳；26/26 是都傳完了。', '全部，是指符合長度和其他條件的支數；每支影片只屬於一個播放清單。', sign('list-on', '紫色', '有勾，會傳。'), sign('list-off', '沒有顏色', '沒勾，不會傳。'), sign('list-empty', '淡色 0/0', '沒有符合條件的影片，不必勾。放寬長度或其他條件後，原本有勾的會自動變回紫色。'), term('怎樣算已傳', '連接中的平台都有了才算。之後才連接的平台，會自動補傳。'))), listCount, button('全選', () => setAll(true), 'link'), button('全不選', () => setAll(false), 'link')), chips);
  const chip = (label, onpick) => {
    const input = h('input', {type: 'checkbox', onchange: () => onpick(input.checked)}), number = h('b');
    return {node: h('label', {className: 'list-chip', onclick: () => input.disabled && toast(`「${label}」沒有符合條件的影片，放寬長度或其他條件就能勾`)}, input, h('span', {}, icon('check'), h('i', {}, label), number)), show(checked, sent, found, all) {
      // 沒有符合條件的影片時不顯示勾選，一眼看得出哪些清單真的會傳。勾選的設定留著，條件放寬就回來。
      input.checked = checked && found > 0;
      input.disabled = !found;
      number.replaceChildren(sent.toLocaleString(), h('small', {}, `/${found.toLocaleString()}`));
      input.setAttribute('aria-label', `${label}，已傳 ${sent} 支，符合條件的有 ${found} 支，全部 ${all} 支`);
      input.parentNode.toggleAttribute('data-none', !found);
    }};
  };
  let listChips = [], drawnLists = '';

  const rows = h('ol', {className: 'batches'}), rest = h('input', {type: 'checkbox', onchange: () => change({rest: rest.checked})}), restText = h('span'), restField = h('label', {className: 'check'}, rest, restText);
  let drawnBatches = '';
  const preview = wanted => api(`${path}/preview`, {settings: {...pick(settings(), OWN), ...wanted}, changes: source.lists.map(list => ({id: list.id, enabled: ticked(list)}))});
  const named = () => source.lists;
  const setBatches = batches => change({batches});
  const add = button('', () => batchDialog(id, '要傳哪些影片', {list: '', seconds: 0, most: 0, from: '', to: '', words: '', tags: ''}, named(), preview, batch => setBatches([...settings().batches, batch])), 'btn small');
  const row = (batch, index, batches) => {
    const others = batches.filter((_, place) => place !== index);
    return h('li', {}, h('strong', {}, `第 ${index + 1} 批`), h('span', {}, sentence(batch, named())), h('p', {className: 'batch-count'}),
      h('div', {className: 'row'},
        button('改條件', () => batchDialog(id, `第 ${index + 1} 批`, batch, named(), preview, next => setBatches(batches.map((one, place) => place === index ? next : one))), 'link'),
        index > 0 && button('往前移', () => setBatches([...others.slice(0, index - 1), batch, ...others.slice(index - 1)]), 'link'),
        button('刪掉', () => setBatches(others), 'link')));
  };
  const typing = next => { trying = {...trying, ...next}; read(); draw(); };
  const typed = next => { trying = {}; change(next); };
  const without = h('input', {type: 'text', maxLength: 100, placeholder: '例如：抽獎 直播', oninput: () => typing({without: without.value}), onchange: () => typed({without: without.value.trim()})});
  const unwanted = tagField(id, '# 標籤有這些的不傳', '', {oninput: withoutTags => typing({withoutTags}), onchange: withoutTags => typed({withoutTags: withoutTags.trim()})});
  const more = item('標題、標籤、日期', tip('標題、標籤、日期', term('標題', '用空格分開，有其中一個就不傳。'), term('# 標籤', '「中國」是標籤裡有這些字的都算；「#中國」是剛好就是這個標籤。'), term('條件', '一批一批由上往下傳，每一批可以選日期、播放清單、長度、標題和標籤。')),
    h('label', {className: 'field'}, h('span', {}, '標題有這些字的不傳'), without), unwanted.node, rows, restField, h('div', {className: 'row'}, add));

  const left = h('p', {className: 'left-out'}), see = h('a', {className: 'btn small', href: `/videos?source=${id}&state=excluded`}, '看不傳的影片');
  const clear = button('清除全部篩選', () => change({skipSeconds: 0, maxSeconds: 0, without: '', withoutTags: '', batches: [], rest: false}, source.lists.map(({id: list}) => [list, true])), 'btn small');
  const {node, value} = item('要傳哪些影片', tip('要傳哪些影片', '改了就自動儲存，按「復原」回到上一次。', '「會傳」是還沒傳的，已經傳過的不算。', '拖動時間軸選長度。上面的長條是各種長度還有幾支沒傳，亮的會傳，暗的不傳。', '只傳有分類的影片，而且分類要勾起來。還沒分類的，先到「整理分類」放進分類。', '第 2 階段打開時，改好就照新的條件傳。已經傳出去的影片不會撤下來。'),
    bar, span.node, titles.node, listBox, more.node, left, h('div', {className: 'acts'}, see, clear));
  node.addEventListener('toggle', () => { read(); });

  function draw() {
    if (!source) return;
    const now = {...settings(), ...trying}, on = new Set(source.lists.filter(ticked).map(({id: list}) => list));
    const ready = figures && basis === key(now), sum = ready ? tally(figures, now, on) : null;
    const settled = !dirty() && !saving && !sliding && !Object.keys(trying).length;
    const {count, excluded} = sum && !settled ? sum : source, waitingFor = !settled && !sum;
    const days = count.waiting && daysFor(count.waiting, now.perDay, source.settings.targets);
    total.textContent = `會傳 ${count.waiting.toLocaleString()} 支`;
    detail.textContent = [count.seconds > 0 && `共 ${lasting(count.seconds)}`, days && `約 ${days} 天傳完`, count.done > 0 && `已傳 ${count.done.toLocaleString()} 支`, count.failed > 0 && `失敗 ${count.failed.toLocaleString()} 支`].filter(Boolean).join('・') || (on.size ? '沒有符合的影片' : '先勾要傳哪些播放清單');
    value.textContent = count.waiting || !count.done ? `${count.waiting.toLocaleString()} 支${days ? `・約 ${days} 天` : ''}` : '都傳完了';
    bar.toggleAttribute('data-wait', waitingFor);
    state.textContent = waitingFor ? '計算中…' : saving || dirty() ? '儲存中…' : past.length ? '已儲存' : '';
    back.hidden = !past.length || Boolean(saving) || dirty();
    span.update(now, sum?.lengths);
    titles.update(figures, sum, now.order, new Map(source.lists.map(list => [list.id, shortTitle(list, source.settings.prefix)])));

    // 播放清單
    listBox.hidden = !source.lists.length;
    const shape = JSON.stringify(source.lists.map(({id: list, title, name}) => [list, title, name]));
    if (shape !== drawnLists) {
      drawnLists = shape;
      listChips = source.lists.map(list => chip(shortTitle(list, source.settings.prefix), enabled => change({}, [[list.id, enabled]], 500)));
      chips.replaceChildren(...listChips.map(({node: one}) => one));
    }
    let shown = 0;
    source.lists.forEach((list, index) => {
      const place = sum ? figures.lists.indexOf(list.id) : -1, [sent, found] = sum ? [sum.sent[place] ?? 0, sum.lists[place] ?? 0] : [list.done, list.total];
      listChips[index].show(on.has(list.id), sent, found, list.all);
      if (on.has(list.id) && found) shown += 1;
    });
    listCount.textContent = `勾了 ${shown} 個`;

    // 標題、標籤與條件
    const {batches} = now, drawn = JSON.stringify([batches, named().map(({id: list, name}) => [list, name])]);
    if (drawn !== drawnBatches) rows.replaceChildren(...batches.map(row));
    drawnBatches = drawn;
    const sizes = sum && !settled ? sum.batches : source.batches.map(({total: found}) => found), agree = same(batches, source.settings.batches);
    rows.querySelectorAll('.batch-count').forEach((one, index) => {
      const sent = agree && source.batches[index]?.platforms;
      one.textContent = sizes[index] === undefined || (!agree && !sum) ? '計算中…' : `共 ${sizes[index]} 支${sent ? `。已傳好：${Object.entries(sent).map(([name, done]) => `${PLATFORMS[name]} ${done}`).join('、')}` : ''}`;
    });
    restField.hidden = !batches.length;
    rest.checked = now.rest;
    restText.textContent = sizes[batches.length] === undefined ? '不符合的，最後也要傳' : `不符合的 ${sizes[batches.length]} 支，最後也要傳`;
    add.textContent = batches.length ? '再加一批' : '加條件（日期、清單、標題、標籤）';
    add.disabled = batches.length >= 20;
    if (document.activeElement !== without) without.value = now.without;
    if (document.activeElement !== unwanted.input) unwanted.input.value = now.withoutTags;
    more.value.textContent = [now.without && '標題', now.withoutTags && '標籤', batches.length && `${batches.length} 批`].filter(Boolean).join('、') || '沒有設定';

    const none = Object.entries(excluded).filter(([, number]) => number), missed = none.reduce((all, [, number]) => all + number, 0);
    left.textContent = missed ? `不傳 ${missed.toLocaleString()} 支：${none.map(([name, number]) => `${REASONS[name]} ${number.toLocaleString()}`).join('、')}` : '';
    left.hidden = see.hidden = !missed;
    clear.hidden = !limits(now) && !batches.length && on.size === source.lists.length;
  }

  return {
    node,
    /** 存好、確認沒有還沒存的，才可以打開第二階段。 */
    async flush() { await save(); },
    close() { save(); open.delete(self); },
    update(next, unconfirmed) { source = next; draft = pick({...next.settings, ...unconfirmed}, ['perDay', 'order']); read(); draw(); },
  };
}

/** 每一個清單的名稱開頭都一樣，選的時候不必重複寫；名稱最後就是原本的名稱時，只寫原本的。 */
const shortTitle = ({title, name}, prefix) => (name && title.endsWith(name) && name) || (prefix && title.startsWith(prefix) && title.slice(prefix.length).replace(/^[\s｜|・:：_-]+/, '')) || title || name;

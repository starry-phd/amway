/** 播放清單的管理器：所有視頻號的放在一起看，同名的排在同一張卡片，可以新增、改名、合併、刪除、決定要不要傳。每個視頻號仍然各自分開。 */
import {loadSession, setupTheme} from './account.js';
import {api} from './api.js';
import {isVague, NOT_VAGUE} from './category.js';
import {confirmCost, EACH, moreToSend, sumCosts, uploadCost} from './cost.js';
import {$, busy, button, dialog, h, tip, toast} from './dom.js';
import {aside, confirmChanges, count, dropShelf, isOwn, othersOf, pick, plain, renameShelf} from './placing.js';

const SORTS = {most: '影片多的在前面', least: '影片少的在前面', name: '依名稱', shared: '多個視頻號都有的在前面'};
const total = (rows, name) => rows.reduce((sum, {list}) => sum + list[name], 0);
const byName = (a, b) => a.name.localeCompare(b.name, 'zh-Hant-TW');
const ORDERS = {most: (a, b) => b.all - a.all || byName(a, b), least: (a, b) => a.all - b.all || byName(a, b), name: byName, shared: (a, b) => b.rows.length - a.rows.length || b.all - a.all};
const shelfOf = (source, list) => api(`/api/sync/${source.id}/sort?list=${encodeURIComponent(list.id)}`).then(answer => answer.list);

function manager(sources) {
  const opened = new Set();
  let source = '', send = '';
  const words = h('input', {type: 'search', placeholder: '搜尋播放清單', 'aria-label': '搜尋播放清單', enterKeyHint: 'search', oninput: () => draw()});
  const select = (label, options, change) => h('select', {'aria-label': label, onchange: event => { change(event.target.value); draw(); }}, options.map(([value, text]) => h('option', {value}, text)));
  const account = select('視頻號', [['', '全部視頻號'], ...sources.map(({id, name}) => [id, name])], value => { source = value; });
  account.hidden = sources.length < 2;
  const sending = select('要不要傳', [['', '全部'], ['on', '要傳的'], ['off', '沒有要傳的']], value => { send = value; });
  let order = 'most';
  const sort = select('排序', Object.entries(SORTS), value => { order = value; });
  const sum = h('strong', {role: 'status'}), cards = h('div', {className: 'members'}), empty = h('p', {hidden: true}, '沒有符合的播放清單。'), unsorted = h('div', {className: 'problems'});

  const refresh = async () => { sources = (await api('/api/sync')).sources.filter(({settings}) => !settings.hidden); draw(); };

  /** 要不要傳到影音平台。rows 是 [{source, list}]，可以一次改好幾個視頻號的。回傳有沒有改。 */
  async function flip(rows, on) {
    const changed = rows.filter(({list}) => list.enabled !== on);
    if (!changed.length) return false;
    const costs = on ? await Promise.all(changed.map(async ({source: whose, list}) => {
      const [more, {loose}] = await Promise.all([moreToSend(whose, [{id: list.id, enabled: true}]), shelfOf(whose, list)]);
      return {whose, more: Math.max(0, ...Object.values(more)), cost: sumCosts(uploadCost(more), whose.settings.publish && {youtube: loose * EACH.youtube.list})};
    })) : [];
    let done = false;
    const node = confirmCost({title: `「${changed[0].list.name}」${on ? '要傳' : '不傳'}`, yes: '確認修改', cost: sumCosts(...costs.map(({cost}) => cost)), notes: [
      ...changed.map(({source: {name}}) => `${name}：${on ? '不傳 → 要傳' : '要傳 → 不傳'}`),
      ...costs.map(({whose, more}) => whose.settings.publish ? more ? `${whose.name}會多傳 ${count(more)} 支，幾分鐘內開始。` : `${whose.name}現在沒有要多傳的影片，以後放進來的會自動傳。` : `${whose.name}還沒打開上傳，打開以後才會開始傳。`),
      !on && '還沒傳的就不傳了。已經在平台上的不動。',
    ], run: async () => {
      for (const {source: {id}, list} of changed) await api(`/api/sync/${id}/lists`, {changes: [{id: list.id, enabled: on}]});
      done = true;
      toast('改好了');
      await refresh();
    }});
    return new Promise(resolve => node.addEventListener('close', () => resolve(done)));
  }

  /** 整個併到同一個視頻號的另一個播放清單。 */
  async function merge(whose, list) {
    let drafts = [];
    const lists = () => [...whose.lists.filter(({id}) => id !== list.id).map(({id, name, all, enabled}) => ({id, name, total: all, enabled})), ...drafts];
    const others = othersOf(sources, whose.id).map(one => ({...one, lists: one.lists.filter(({name}) => plain(name) !== plain(list.name))}));
    const answer = await pick({title: `「${list.name}」併到哪個播放清單？`, source: whose, lists, others, chosen: '',
      make: (name, from) => { const id = `new:${name}`; drafts.push({id, name, from, total: 0, enabled: false, draft: true}); return id; },
      drop: id => { drafts = drafts.filter(one => one.id !== id); },
      changed: async () => { await refresh(); whose = sources.find(({id}) => id === whose.id) || whose; }});
    if (!answer) return;
    const to = lists().find(({id}) => id === answer), {total: moved, youtube, odysee} = await shelfOf(whose, list), {publish, targets, privacy, prefix} = whose.settings, titled = privacy === 'public' ? 0 : odysee;
    if (!moved) throw new Error('這個播放清單裡沒有影片');
    // 原本沒有要傳的，併過去以後可能會開始傳。
    const fresh = list.enabled ? 0 : Math.max(0, list.total - list.done);
    confirmChanges(`${whose.name}：合併播放清單`, [[list.name, moved, 0], [to.draft ? `${to.name}（新的）` : to.name, to.total, to.total + moved]], [
      '雲端硬碟裡的影片、封面、.json 會自動搬到那個資料夾，不花錢。',
      youtube > 0 && `已經在 YouTube 的 ${count(youtube)} 支，會換到新的播放清單。`,
      titled > 0 && `已經在 Odysee 的 ${count(titled)} 支，標題最前面會換成「${prefix}${to.name}」。`,
      aside(to, whose.name),
      isOwn(list) ? '合併以後，空的播放清單會自動拿掉；YouTube 上已經建立的會留著。' : '這是微信的播放清單，合併以後會變成 0 支，名稱還在。',
      list.enabled && !to.enabled && '還沒傳的，要勾下面的播放清單才會傳。',
    ].filter(Boolean), '確認合併', async chosen => {
      await api(`/api/sync/${whose.id}/sort`, {merge: {list: list.id, ...to.draft ? {name: to.name} : {to: to.id}, ...(chosen.has(to.id) && {send: true})}});
      toast(`${count(moved)} 支改好了，雲端硬碟和平台幾分鐘內會跟著換`);
      await refresh();
    }, to.enabled ? [] : [[to.id, to.name, null]], chosen => sumCosts({youtube: youtube * EACH.youtube.move, odysee: titled * EACH.odysee.update},
      publish && fresh > 0 && (to.enabled || chosen.has(to.id)) && uploadCost(Object.fromEntries(targets.map(name => [name, fresh])))));
  }

  /** 新增：可以一次加到好幾個視頻號，各自一個。 */
  function create() {
    const name = h('input', {type: 'text', maxLength: 30, placeholder: '例如：海外研討會', 'aria-label': '播放清單的名稱', oninput: () => say()});
    const picks = sources.map(one => ({one, input: h('input', {type: 'checkbox', checked: sources.length === 1 || one.id === source, onchange: () => say()}), note: h('span', {})}));
    const has = ({lists}) => lists.some(list => plain(list.name) === plain(name.value));
    const say = () => {
      for (const {one, input, note} of picks) { const taken = Boolean(plain(name.value)) && has(one); input.disabled = taken; note.textContent = taken ? `${one.name}（已經有了）` : one.name; }
      yes.disabled = !plain(name.value) || !picks.some(({input}) => input.checked && !input.disabled);
    };
    const yes = button('確認新增', () => busy(yes, async () => {
      if (isVague(name.value)) throw new Error(NOT_VAGUE);
      const wanted = picks.filter(({input}) => input.checked && !input.disabled).map(({one}) => one);
      try { for (const {id} of wanted) await api(`/api/sync/${id}/sort`, {create: name.value}); } finally { await refresh(); say(); }
      node.close();
      toast(`「${name.value.trim()}」加好了`);
    }), 'btn sun');
    const node = dialog('新增播放清單', h('form', {className: 'asking', onsubmit: event => { event.preventDefault(); if (!yes.disabled) yes.click(); }}, h('label', {className: 'field'}, h('span', {}, '名稱'), name),
      sources.length > 1 && h('fieldset', {className: 'field'}, h('legend', {}, '加到哪些視頻號', tip('加到哪些視頻號', '每個視頻號各自一個，影片不會混在一起。')), picks.map(({input, note}) => h('label', {className: 'check'}, input, note)))),
    h('ul', {className: 'effects'}, h('li', {}, '先是空的，到「影片庫」把影片改放進來。'), h('li', {}, '新的預設不傳，放好影片再勾「要傳」。')), h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
    say();
    name.focus();
  }

  const line = ({source: whose, list}) => {
    const box = h('input', {type: 'checkbox', checked: list.enabled, 'aria-label': `${whose.name}的「${list.name}」要傳`, onchange: () => busy(box, async () => { const on = box.checked; box.checked = list.enabled; await flip([{source: whose, list}], on); })});
    const act = (label, run) => { const node = button(label, () => busy(node, run), 'btn small'); return node; };
    const link = (label, href, out) => h('a', {className: 'btn small', href, ...(out && {target: '_blank', rel: 'noopener'})}, label);
    return h('li', {}, h('div', {className: 'whose'}, h('strong', {}, whose.name), h('span', {}, `已傳 ${count(list.done)}/${count(list.all)}`), h('label', {className: 'check'}, box, '要傳')),
      h('div', {className: 'acts'}, link('看影片', `/videos?source=${whose.id}&list=${encodeURIComponent(list.id)}`), list.playlistId && link('YouTube', `https://www.youtube.com/playlist?list=${encodeURIComponent(list.playlistId)}`, true),
        list.all > 0 && act('合併', () => merge(whose, list)), isOwn(list) && act('改名', () => renameShelf(whose.id, list, refresh)), isOwn(list) && act('刪除', () => dropShelf(whose.id, list, refresh))));
  };
  const card = ({key, name, all, rows}) => {
    const on = rows.filter(({list}) => list.enabled).length, every = (label, wanted) => { const node = button(label, () => busy(node, () => flip(rows, wanted)), 'btn small'); return node; };
    const node = h('details', {className: 'member', open: opened.has(key), ontoggle: () => { if (node.open) opened.add(key); else opened.delete(key); }}, h('summary', {}, h('strong', {}, name),
      h('span', {}, [`已傳 ${count(total(rows, 'done'))}/${count(all)}`, rows.length > 1 ? `${rows.length} 個視頻號` : rows[0].source.name, on === rows.length ? '要傳' : on ? `${on} 個要傳` : '不傳'].join('・'))),
    h('ul', {className: 'holders'}, rows.map(line)), rows.length > 1 && h('div', {className: 'acts every'}, on < rows.length && every('全部要傳', true), on > 0 && every('全部不傳', false)));
    return node;
  };
  function draw() {
    const seen = sources.filter(({id}) => !source || id === source), groups = new Map();
    for (const one of seen) for (const list of one.lists) {
      const key = plain(list.name), group = groups.get(key) || {key, name: list.name, rows: []};
      group.rows.push({source: one, list});
      groups.set(key, group);
    }
    const every = [...groups.values()].map(group => ({...group, all: total(group.rows, 'all')})), wanted = plain(words.value);
    const found = every.filter(({key, rows}) => key.includes(wanted) && (!send || rows.some(({list}) => list.enabled === (send === 'on')))).sort(ORDERS[order]);
    sum.textContent = `${count(found.length)} 個播放清單・${count(found.reduce((add, {all}) => add + all, 0))} 支影片`;
    cards.replaceChildren(...found.map(card));
    empty.hidden = found.length > 0;
    unsorted.replaceChildren(...seen.filter(({excluded}) => excluded.unsorted > 0).map(({id, name, excluded}) => h('p', {className: 'remind'}, h('span', {}, `${name} 待分類 ${count(excluded.unsorted)} 支`), h('a', {className: 'btn small', href: `/sort?source=${id}`}, '去分類'))));
  }
  draw();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !document.querySelector('dialog[open]')) refresh().catch(() => {}); }); // 從影片庫改完分類回來
  return h('section', {className: 'box'}, h('div', {className: 'finder'}, words, account, sending, sort), h('div', {className: 'part-head'}, sum, button('＋ 新增', create, 'btn sun')), cards, empty, unsorted);
}

const notice = (title, text, label, href) => h('section', {className: 'box'}, h('h2', {}, title), h('p', {}, text), h('div', {className: 'row'}, h('a', {className: 'btn sun', href}, label)));

setupTheme();
$('h1').append(tip('播放清單', '所有視頻號的播放清單都在這裡，名稱相同的放在同一張卡片。每個視頻號各自分開，影片不會混在一起。', '「已傳」是已經傳到影音平台的，後面是全部幾支。', '「要傳」打勾才會傳到影音平台。', '自己建立的可以改名、刪除；微信的不行，但可以合併到別的。'));
const member = await loadSession(), root = $('#shelves');
if (!member?.isOwner) root.replaceChildren(member ? notice('這裡只有頻道擁有者能用', '你的帳號可以正常下載和收藏。', '回首頁', '/') : notice('請先登入', '登入擁有者帳號後，就能管理播放清單。', '登入', '/auth/login'));
else {
  try {
    const all = (await api('/api/sync')).sources, sources = all.filter(({settings}) => !settings.hidden);
    root.replaceChildren(sources.length ? manager(sources) : notice(all.length ? '帳號都隱藏了' : '還沒有同步帳號', all.length ? '到「微信帳號」最下面按「恢復顯示」。' : '加入一個視頻號後，這裡就會列出它的播放清單。', '微信帳號', '/accounts'));
  } catch (error) { root.replaceChildren(h('p', {}, error.message)); }
}

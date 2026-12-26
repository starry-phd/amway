/** 放進分類用的視窗，整理分類和影片庫共用：選一個分類（也可以新增、改名、刪除），以及送出前列出「原本 → 改成」。 */
import {api} from './api.js';
import {isVague, NOT_VAGUE} from './category.js';
import {agreeToSpend, costBox, EACH} from './cost.js';
import {busy, button, dialog, h, icon, tip, toast} from './dom.js';

export const plain = name => name.replace(/[^\p{L}\p{M}\p{N}]+/gu, '').toLowerCase();
export const count = number => number.toLocaleString();

/** 自己建立的分類，可以改名和刪除；微信的不行。 */
export const isOwn = ({id}) => id.startsWith('own-');

/**
 * 把分類分成幾區：我建立的、兩個以上視頻號都有的、只有這個視頻號的、只有別的視頻號的。每個都記著哪些視頻號有、各有幾支。
 * lists 是這個帳號的；others 是別的帳號 {account, lists: [{name, total}]}。名稱相同就算同一個，但每個帳號的內容各自分開。
 */
export function shelvesOf(lists, others, account) {
  const all = new Map(lists.map(list => [plain(list.name), {...list, here: true, from: list.draft ? [] : [[account, list.total]]}]));
  for (const {account: whose, lists: theirs} of others) for (const {name, total} of theirs) {
    const key = plain(name), one = all.get(key) || {id: `other:${key}`, name, from: []};
    one.from.push([whose, total]);
    all.set(key, one);
  }
  const every = [...all.values()], mine = one => one.here && (one.draft || isOwn(one)), rest = every.filter(one => !mine(one)), alone = whose => ({from}) => from.length === 1 && from[0][0] === whose;
  return [{kind: 'mine', label: '我建立的', lists: every.filter(mine)}, {kind: 'shared', label: '兩個以上視頻號都有', lists: rest.filter(({from}) => from.length > 1)}, {kind: 'here', label: `只有${account}`, lists: rest.filter(alone(account))},
    ...others.map(({account: whose}) => ({kind: 'there', label: `只有${whose}`, lists: rest.filter(alone(whose))}))].filter(({lists: found}) => found.length);
}

/** 改名。list 是 {id, name}；after 收到改好以後的全部分類。 */
export async function renameShelf(source, list, after) {
  const {list: {odysee, made}} = await api(`/api/sync/${source}/sort?list=${list.id}`);
  const cost = {youtube: made ? EACH.youtube.rename : 0, odysee: odysee * EACH.odysee.update};
  const name = h('input', {type: 'text', maxLength: 30, value: list.name, 'aria-label': '新的名稱', oninput: () => { yes.disabled = !plain(name.value) || name.value.trim() === list.name; }});
  const yes = button('確認修改', () => busy(yes, async () => {
    if (isVague(name.value)) throw new Error(NOT_VAGUE);
    if (!await agreeToSpend(cost)) return;
    const {lists, note} = await api(`/api/sync/${source}/sort`, {rename: {list: list.id, name: name.value}});
    node.close();
    toast(note || '名稱改好了', note ? 'bad' : '');
    await after(lists);
  }), 'btn sun');
  yes.disabled = true;
  const node = dialog('改分類的名稱', h('form', {className: 'asking', onsubmit: event => { event.preventDefault(); if (!yes.disabled) yes.click(); }}, h('label', {className: 'field'}, h('span', {}, `「${list.name}」改成`), name)),
    h('ul', {className: 'effects'}, ['雲端硬碟的資料夾會一起改名。', made && 'YouTube 的播放清單會一起改名。', odysee > 0 && `已經在 Odysee 的 ${count(odysee)} 支，標題最前面會一起換。`].filter(Boolean).map(note => h('li', {}, note))),
    costBox(cost), h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
  name.select();
}

/** 刪除。after 收到剩下的全部分類，以及刪掉的編號與裡面原本有幾支。 */
export async function dropShelf(source, list, after) {
  const {list: {total, youtube, odysee}} = await api(`/api/sync/${source}/sort?list=${list.id}`);
  const yes = button('確認刪除', () => busy(yes, async () => {
    const {lists} = await api(`/api/sync/${source}/sort`, {delete: list.id});
    node.close();
    toast(`「${list.name}」刪掉了`);
    await after(lists, list.id, total);
  }), 'btn coral');
  const node = dialog(`刪除「${list.name}」`, h('ul', {className: 'effects'}, [
    total ? `裡面的 ${count(total)} 支會變成「待分類」，再分類才會傳。影片不會刪掉，雲端硬碟的檔案搬回「未分類」。` : '裡面沒有影片。',
    youtube + odysee > 0 && '已經傳到平台上的影片和播放清單都不動，要的話請自己到平台上刪。',
  ].filter(Boolean).map(note => h('li', {}, note))), h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
}

/**
 * 選分類的視窗，也可以新增。每支影片只能屬於一個播放清單，所以只能選一個。回傳編號，取消是 null。
 * source 是帳號 {id, name}；lists() 是這個帳號現在的分類（包含還沒送出的 draft），others 見 shelvesOf。
 * make(名稱, 從哪個視頻號來的) 新增一個還沒送出的，回傳編號；drop(編號) 拿掉還沒送出的；changed 在改名或刪除以後執行，參數見 dropShelf。
 */
export const pick = ({title, source, lists, others, chosen, make, drop, changed}) => new Promise(resolve => {
  let answer = null, picked = chosen || '';
  const box = h('div', {className: 'shelves'}), name = h('input', {type: 'text', maxLength: 30, placeholder: '新分類的名稱', 'aria-label': '新分類的名稱', enterKeyHint: 'done'});
  const chip = ({id, name: label, from, draft}) => {
    const input = h('input', {type: 'radio', name: 'place', checked: picked === id, 'aria-label': [label, ...from.map(([whose, total]) => `${whose} ${total} 支`)].join('，'), onchange: () => { picked = id; say(); }});
    return h('label', {className: 'list-chip'}, input, h('span', {}, icon('check'), h('i', {}, label, !draft && from.length > 1 && h('small', {}, from.map(([whose, total]) => h('u', {}, whose, h('b', {}, count(total)))))), (draft || from.length < 2) && h('b', {}, draft ? '新的' : count(from[0][1]))));
  };
  const after = async (rows, gone, total) => { if (gone === picked) picked = ''; await changed(rows, gone, total); draw(); };
  const mine = list => h('div', {className: 'mine'}, chip(list),
    button('改名', event => list.draft ? retype(list) : busy(event.currentTarget, () => renameShelf(source.id, list, after)), 'btn small'),
    button('刪除', event => { if (!list.draft) return busy(event.currentTarget, () => dropShelf(source.id, list, after)); drop(list.id); if (picked === list.id) picked = ''; return draw(); }, 'btn small'));
  /** 還沒送出的：放回輸入框重打。 */
  const retype = list => { drop(list.id); if (picked === list.id) picked = ''; name.value = list.name; draw(); name.focus(); };
  const ABOUT = {there: whose => tip(whose, `選了會在「${source.name}」建立同名的分類。每個視頻號各自分開，影片不會混在一起。`), shared: () => tip('兩個以上視頻號都有', '名稱相同，但每個視頻號各自分開，影片不會混在一起。數字是各有幾支。')};
  const draw = () => {
    const groups = shelvesOf(lists(), others, source.name);
    box.replaceChildren(...groups.map(({kind, label, lists: found}) => h('section', {dataset: {kind}}, (groups.length > 1 || kind === 'mine') && h('h3', {}, label, ABOUT[kind]?.(label)), h('div', {className: kind === 'mine' ? 'mines' : 'list-chips'}, found.map(kind === 'mine' ? mine : chip)))));
    say();
  };
  const say = () => { yes.disabled = !picked; };
  const show = () => box.querySelector('input:checked')?.closest('label').scrollIntoView({block: 'nearest'});
  const add = () => {
    const label = name.value.replace(/\s+/g, ' ').trim();
    if (!plain(label)) return name.focus();
    if (isVague(label)) return toast(NOT_VAGUE, 'bad');
    const same = shelvesOf(lists(), others, source.name).flatMap(({lists: found}) => found).find(list => plain(list.name) === plain(label));
    if (same) toast(`已經有「${same.name}」，幫你選好了`);
    picked = same?.id || make(label);
    name.value = '';
    draw();
    return show();
  };
  const yes = h('button', {className: 'btn sun', type: 'button', onclick: () => {
    const other = picked.startsWith('other:') && shelvesOf(lists(), others, source.name).flatMap(({lists: found}) => found).find(({id}) => id === picked);
    answer = other ? make(other.name, other.from.map(([whose]) => whose).join('、')) : picked;
    node.close();
  }}, '放到這個分類');
  const node = dialog(title, box, h('form', {className: 'new-list', onsubmit: event => { event.preventDefault(); add(); }}, name, h('button', {className: 'btn small', type: 'submit'}, '新增分類')),
    h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
  node.classList.add('picker');
  node.addEventListener('close', () => resolve(answer));
  draw();
  show();
});
/** 別的帳號有哪些分類，給 pick 的 others 用。sources 是 /api/sync 的帳號。 */
export const othersOf = (sources, id) => sources.filter(one => one.id !== id).map(({name, lists}) => ({account: name, lists: lists.map(({name: label, all}) => ({name: label, total: all}))}));
/** 從別的視頻號選來的分類，確認時要說清楚是另外建立的。 */
export const aside = (list, account) => list.draft && list.from && `「${list.name}」會在「${account}」新建一個，和「${list.from}」的分開，影片不會混在一起。`;

/** 列出「原本 → 改成」，按了確認才做。changes 是 [分類, 原本幾支, 改成幾支, 有哪些影片]；closed 是還沒勾選要傳的分類 [編號, 名稱, 勾了會多傳幾支（不知道就是 null）]，直接在這裡問要不要傳，run 收到勾了哪些。cost(勾了哪些) 是平台會用掉多少，見 cost.js。 */
export const confirmChanges = (title, changes, notes, yes, run, closed = [], cost = () => null) => {
  const send = new Set(), all = button('全選', () => { for (const input of asking.querySelectorAll('input:not(:checked)')) input.click(); }, 'link');
  const asking = h('div', {className: 'asking'}, h('div', {className: 'part-head'}, h('strong', {}, closed.length > 1 ? '這些分類也要傳嗎？' : '這個分類也要傳嗎？', tip('這個分類也要傳嗎？', '「要傳哪些影片」還沒有勾這個分類，不勾就不會傳到影音平台。', '勾起來，這個分類裡所有符合條件的影片都會傳，數字是會多傳幾支。', '之後可以到「微信帳號」的「要傳哪些影片」改。')), closed.length > 1 && all),
    h('div', {className: 'list-chips'}, closed.map(([id, label, more]) => {
      const input = h('input', {type: 'checkbox', 'aria-label': `「${label}」也要傳${more === null ? '' : `，會多傳 ${more} 支`}`, onchange: () => { if (input.checked) send.add(id); else send.delete(id); spend(); }});
      return h('label', {className: 'list-chip'}, input, h('span', {}, icon('check'), h('i', {}, label), more !== null && h('b', {}, `多傳 ${count(more)} 支`)));
    })));
  const spent = h('div', {}), spend = () => spent.replaceChildren(costBox(cost(send)) || '');
  const go = button(yes, () => busy(go, async () => { if (await agreeToSpend(cost(send))) { await run(send); node.close(); } }), 'btn sun');
  const node = dialog(title,
    h('ul', {className: 'moves'}, changes.map(([label, from, to, titles]) => {
      const line = [h('strong', {}, label), h('span', {}, `${count(from)} → ${count(to)} 支`)];
      return h('li', {}, titles ? h('details', {}, h('summary', {}, line), h('ol', {}, titles.map(text => h('li', {}, text)))) : h('div', {}, line));
    })),
    notes.length > 0 && h('ul', {className: 'effects'}, notes.map(note => h('li', {}, note))), closed.length > 0 && asking, spent,
    h('div', {className: 'row ends'}, button('取消', () => node.close()), go));
  spend();
  return node;
};

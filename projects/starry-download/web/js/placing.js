/** 放進分類用的視窗，播放清單頁和影片庫共用：選一個分類（也可以新增、改名、刪除），以及送出前列出「原本 → 改成」。 */
import {api} from './api.js';
import {isVague, NOT_VAGUE} from './category.js';
import {agreeToSpend, costBox, EACH} from './cost.js';
import {busy, button, dialog, h, icon, tip, toast} from './dom.js';

export const plain = name => name.replace(/[^\p{L}\p{M}\p{N}]+/gu, '').toLowerCase();
export const count = number => number.toLocaleString();

/** 自己建立的分類，可以改名和刪除；微信的不行。 */
export const isOwn = ({id}) => id.startsWith('own-');

/** 選分類時分兩區：這個視頻號在微信原本的在前面，自己建立的在後面。別的視頻號的不列（擁有者 2026-12-27 指定），以後長期同步才不會亂。 */
export const shelvesOf = (lists, account) => [{kind: 'here', label: `${account}在微信的`, lists: lists.filter(list => !list.draft && !isOwn(list))}, {kind: 'mine', label: '我建立的', lists: lists.filter(list => list.draft || isOwn(list))}].filter(({lists: found}) => found.length);

/** 改名。list 是 {id, name}；after 收到改好以後的全部分類。 */
export async function renameShelf(source, list, after) {
  const {list: {odysee, youtube, made}} = await api(`/api/sync/${source}/sort?list=${list.id}`);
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
    h('ul', {className: 'effects'}, ['雲端硬碟的資料夾會一起改名。', made && 'YouTube 的播放清單會一起改名。', odysee > 0 && `已經在 Odysee 的 ${count(odysee)} 支，標題最前面和 # 標籤會一起換。`, youtube > 0 && `已經在 YouTube 的 ${count(youtube)} 支，# 標籤不會自動換，免得用掉很多額度。要換的到「更新影片資訊」選。`].filter(Boolean).map(note => h('li', {}, note))),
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
 * source 是帳號 {id, name}；lists() 是這個帳號現在的分類（包含還沒送出的 draft）。
 * make(名稱) 新增一個還沒送出的，回傳編號；drop(編號) 拿掉還沒送出的；changed 在改名或刪除以後執行，參數見 dropShelf。
 */
export const pick = ({title, source, lists, chosen, make, drop, changed}) => new Promise(resolve => {
  let answer = null, picked = chosen || '';
  const box = h('div', {className: 'shelves'}), name = h('input', {type: 'text', maxLength: 30, placeholder: '新分類的名稱', 'aria-label': '新分類的名稱', enterKeyHint: 'done'});
  const chip = ({id, name: label, total, draft}) => {
    const input = h('input', {type: 'radio', name: 'place', checked: picked === id, 'aria-label': draft ? label : `${label}，${total} 支`, onchange: () => { picked = id; say(); }});
    return h('label', {className: 'list-chip'}, input, h('span', {}, icon('check'), h('i', {}, label), h('b', {}, draft ? '新的' : count(total))));
  };
  const after = async (rows, gone, total) => { if (gone === picked) picked = ''; await changed(rows, gone, total); draw(); };
  const mine = list => h('div', {className: 'mine'}, chip(list),
    button('改名', event => list.draft ? retype(list) : busy(event.currentTarget, () => renameShelf(source.id, list, after)), 'btn small'),
    button('刪除', event => { if (!list.draft) return busy(event.currentTarget, () => dropShelf(source.id, list, after)); drop(list.id); if (picked === list.id) picked = ''; return draw(); }, 'btn small'));
  /** 還沒送出的：放回輸入框重打。 */
  const retype = list => { drop(list.id); if (picked === list.id) picked = ''; name.value = list.name; draw(); name.focus(); };
  const draw = () => {
    const groups = shelvesOf(lists(), source.name);
    box.replaceChildren(...groups.map(({kind, label, lists: found}) => h('section', {dataset: {kind}}, (groups.length > 1 || kind === 'mine') && h('h3', {}, label), h('div', {className: kind === 'mine' ? 'mines' : 'list-chips'}, found.map(kind === 'mine' ? mine : chip)))));
    say();
  };
  const say = () => { yes.disabled = !picked; };
  const show = () => box.querySelector('input:checked')?.closest('label').scrollIntoView({block: 'nearest'});
  const add = () => {
    const label = name.value.replace(/\s+/g, ' ').trim();
    if (!plain(label)) return name.focus();
    if (isVague(label)) return toast(NOT_VAGUE, 'bad');
    const same = lists().find(list => plain(list.name) === plain(label));
    if (same) toast(`已經有「${same.name}」，幫你選好了`);
    picked = same?.id || make(label);
    name.value = '';
    draw();
    return show();
  };
  const yes = h('button', {className: 'btn sun', type: 'button', onclick: () => { answer = picked; node.close(); }}, '放到這個分類');
  const node = dialog(title, box, h('form', {className: 'new-list', onsubmit: event => { event.preventDefault(); add(); }}, name, h('button', {className: 'btn small', type: 'submit'}, '新增分類')),
    h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
  node.classList.add('picker');
  node.addEventListener('close', () => resolve(answer));
  draw();
  show();
});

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

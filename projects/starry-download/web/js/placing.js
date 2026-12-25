/** 放進分類用的兩個視窗，整理分類和影片庫共用：選一個分類（也可以新增），以及送出前列出「原本 → 改成」。 */
import {isVague, NOT_VAGUE} from './category.js';
import {busy, button, dialog, h, icon, tip, toast} from './dom.js';

const plain = name => name.replace(/[^\p{L}\p{M}\p{N}]+/gu, '').toLowerCase();
export const count = number => number.toLocaleString();

/** 選分類的視窗，也可以新增。每支影片只能屬於一個播放清單，所以只能選一個。回傳 [編號]，取消是 null。 */
export const pick = (title, lists, chosen, make) => new Promise(resolve => {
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

/** 列出「原本 → 改成」，按了確認才做。changes 是 [分類, 原本幾支, 改成幾支, 有哪些影片]；closed 是還沒勾選要傳的分類 [編號, 名稱, 勾了會多傳幾支（不知道就是 null）]，直接在這裡問要不要傳，run 收到勾了哪些。 */
export const confirmChanges = (title, changes, notes, yes, run, closed = []) => {
  const send = new Set(), all = button('全選', () => { for (const input of asking.querySelectorAll('input:not(:checked)')) input.click(); }, 'link');
  const asking = h('div', {className: 'asking'}, h('div', {className: 'part-head'}, h('strong', {}, closed.length > 1 ? '這些分類也要傳嗎？' : '這個分類也要傳嗎？', tip('這個分類也要傳嗎？', '「要傳哪些影片」還沒有勾這個分類，不勾就不會傳到影音平台。', '勾起來，這個分類裡所有符合條件的影片都會傳，數字是會多傳幾支。', '之後可以到「微信帳號」的「要傳哪些影片」改。')), closed.length > 1 && all),
    h('div', {className: 'list-chips'}, closed.map(([id, label, more]) => {
      const input = h('input', {type: 'checkbox', 'aria-label': `「${label}」也要傳${more === null ? '' : `，會多傳 ${more} 支`}`, onchange: () => { if (input.checked) send.add(id); else send.delete(id); }});
      return h('label', {className: 'list-chip'}, input, h('span', {}, icon('check'), h('i', {}, label), more !== null && h('b', {}, `多傳 ${count(more)} 支`)));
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

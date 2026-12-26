/** 「單次同步」的確認視窗：第 2 階段關著時，選這次要傳幾支，傳完自動停（擁有者 2026-12-24 指定）。 */
import {agreeToSpend, costBox, uploadCost} from './cost.js';
import {busy, button, dialog, h} from './dom.js';
import {daysFor} from './filters.js';

/** most 是還沒傳的支數；names 是會傳到哪些平台，to 是它們的名稱，off 是還不能傳的；run(count) 開始傳。 */
export function askOnce({most, names, to, off, privacy, perDay, first, run}) {
  const number = h('input', {type: 'number', min: 1, max: most, step: 1, value: most, inputMode: 'numeric', 'aria-label': '這次傳幾支', oninput: () => draw()});
  const picks = [...new Set([1, 5, 10].filter(count => count < most)), most].map(count => h('button', {type: 'button', className: 'choice', onclick: () => { number.value = count; draw(); }}, count === most ? `全部 ${most.toLocaleString()} 支` : `${count} 支`));
  const effects = h('ul', {className: 'effects'}), spent = h('div', {}), cost = () => uploadCost(Object.fromEntries(names.map(name => [name, Number(number.value)])));
  const yes = button('', () => busy(yes, async () => { if (await agreeToSpend(cost())) { await run(Number(number.value)); node.close(); } }), 'btn sun');
  const draw = () => {
    const count = Number(number.value), good = Number.isInteger(count) && count >= 1 && count <= most, days = good && perDay && count > perDay ? daysFor(count, perDay) : 0;
    yes.disabled = !good;
    yes.textContent = good ? `開始傳 ${count.toLocaleString()} 支` : `請填 1～${most}`;
    picks.forEach((pick, index) => pick.setAttribute('aria-pressed', String((index === picks.length - 1 ? most : parseInt(pick.textContent, 10)) === count)));
    effects.replaceChildren(...[
      `傳到 ${to.join('、')}，影片是「${privacy}」。${off.length ? `${off.join('、')}還不能傳，會略過。` : ''}`,
      count < most && `${first}。`,
      days && `每天最多 ${perDay} 支，大約 ${days} 天傳完。`,
      '傳完自動停，不花錢。',
    ].filter(Boolean).map(line => h('li', {}, line)));
    spent.replaceChildren(good && costBox(cost()) || '');
  };
  const node = dialog('單次同步', h('div', {className: 'asking once'}, h('label', {className: 'side'}, h('span', {}, '這次傳幾支'), number), h('div', {className: 'picks'}, picks)), effects, spent,
    h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
  draw();
}

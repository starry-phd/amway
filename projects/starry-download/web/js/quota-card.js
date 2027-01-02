/** 設定頁的「YouTube 額度」：全部頻道、單一頻道的自動作業每天最多用多少，其餘留給擁有者自己用。規則在 worker/quota.js。 */
import {api} from './api.js';
import {busy, button, channelText, dialog, h, say, section, term, toast} from './dom.js';

const count = number => number.toLocaleString(), KINDS = {units: ['點數', '點'], uploads: ['上傳次數', '次']};
const CHOICES = Array.from({length: 11}, (_, index) => index * 10);

export function quotaSection() {
  const body = h('div', {}, h('p', {}, '讀取中…'));
  let tube = null, channels = [];
  const part = (kind, share) => `${count(tube[kind].limit * share / 100)} ${KINDS[kind][1]}`;
  const words = (kind, share) => share === 100 ? '不限' : share ? `自動 ${share}%，留給我 ${100 - share}%` : '不自動用，全部留給我';
  const ruleText = (rule, kind) => rule ? words(kind, rule[kind]) : '照全部頻道';

  /** id 是 'all' 或頻道 id；主要頻道是空字串。 */
  function edit(id, name) {
    const one = id !== 'all', now = one ? tube.rules.channels[id] : tube.rules.all, start = now || tube.rules.all;
    const own = h('input', {type: 'checkbox', checked: Boolean(now), onchange: () => draw()}), picks = Object.fromEntries(Object.keys(KINDS).map(kind => [kind, h('select', {onchange: () => draw()},
      [...new Set([...CHOICES, start[kind]])].sort((a, b) => a - b).map(share => h('option', {value: share}, share === 100 ? '不限' : share ? `自動 ${part(kind, share)}・留 ${part(kind, 100 - share)}` : '不自動用，全部留給我')))]));
    for (const kind of Object.keys(KINDS)) picks[kind].value = String(start[kind]);
    const fields = h('div', {}, Object.entries(KINDS).map(([kind, [label]]) => h('label', {className: 'field'}, h('span', {}, `每天的${label}`), picks[kind]))), changes = h('ul', {className: 'changes'});
    const wanted = () => one && !own.checked ? null : Object.fromEntries(Object.keys(KINDS).map(kind => [kind, Number(picks[kind].value)]));
    const yes = button('確認修改', () => busy(yes, async () => {
      ({youtube: tube} = await api('/api/quota', {channel: id, ...wanted() || {follow: true}}));
      node.close();
      toast('改好了，今天就開始');
      show();
    }), 'btn sun');
    function draw() {
      const next = wanted(), rows = Object.entries(KINDS).filter(([kind]) => ruleText(now, kind) !== ruleText(next, kind));
      fields.hidden = one && !own.checked;
      yes.disabled = !rows.length;
      changes.replaceChildren(...rows.map(([kind, [label]]) => h('li', {}, h('b', {}, `${name} 的${label}`), h('span', {}, h('s', {}, ruleText(now, kind)), ' → ', h('em', {}, ruleText(next, kind))))));
    }
    const node = dialog(`${name}的 YouTube 額度`, one && h('label', {className: 'check'}, own, '這個頻道單獨設定'), fields, changes,
      one && h('ul', {className: 'effects'}, h('li', {}, '全部頻道共用每天 10,000 點、100 次，所以「全部頻道」的上限到了，這個頻道也會停。')), h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
    draw();
  }

  function show() {
    const row = (id, name, rule, used) => h('li', {}, h('div', {}, h('strong', {}, name),
      ...rule ? Object.entries(KINDS).map(([kind, [label]]) => h('span', {}, `${label}：${words(kind, rule[kind])}`)) : [h('span', {}, '照全部頻道')],
      h('span', {}, `今天用掉 ${count(used.units)} 點、上傳 ${count(used.uploads)} 次`)), h('button', {className: 'btn small', type: 'button', 'aria-label': `設定${name}的額度`, onclick: () => edit(id, name)}, '設定'));
    const {units, uploads} = tube.rules.all;
    say(node, units === uploads ? words('units', units) : `自動 ${units}% 點數、${uploads}% 上傳`);
    body.replaceChildren(h('ul', {className: 'keys'}, row('all', '全部頻道', tube.rules.all, {units: tube.units.used, uploads: tube.uploads.used}),
      channels.map(channel => row(channel.id, channelText(channel), tube.rules.channels[channel.id], tube.channels[channel.id] || {units: 0, uploads: 0}))));
  }
  const node = section('quota', 'YouTube 額度', ['YouTube 每天給 10,000 點、100 次上傳，所有頻道共用，台灣時間下午重新計算。',
    term('自動', '第 2 階段的自動上傳，和「慢慢更新」的舊影片。用到你設定的比例就停，隔天自動繼續。'),
    term('留給我', '自動作業不會碰的部分。你自己按的一鍵上傳、單次同步、改名、改分類都可以用。'),
    term('在 YouTube 網頁上傳', '不會用到點數，但是每個頻道一天能上傳幾支是一起算的，所以要留上傳次數。')], false, body);
  node.addEventListener('toggle', () => { // 打開才讀
    if (node.open && !tube) Promise.all([api('/api/quota'), api('/api/youtube/channels')]).then(([quota, found]) => { ({channels} = found); tube = quota.youtube; show(); }, error => body.replaceChildren(h('p', {}, error.message)));
  });
  return node;
}

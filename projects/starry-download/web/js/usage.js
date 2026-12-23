/** 設定頁的「TikHub 花費」：錢花在哪裡，以及同步一個帳號大約要多少錢。 */
import {api} from './api.js';
import {h} from './dom.js';
import {money, PRICE, queries} from './sync.js';

const KINDS = {
  lists: '讀播放清單', videos: '讀影片清單', links: '上傳前換新的下載網址', check: '檢查有沒有新影片', paste: '貼連結抓高畫質', add: '加入帳號', single: '查單支影片', other: '其他程式',
};
const PERIODS = {today: '今天', month: '這個月', all: '全部'};
const TWD = 33; // 概略匯率
const number = value => value.toLocaleString('zh-TW');
const twd = usd => (usd > 0 && usd * TWD < 1 ? '不到 NT$1' : `NT$${number(Math.round(usd * TWD))}`);
const sum = (rows, name) => rows.reduce((total, row) => total + (row[name] || 0), 0);

/** 依 name 分組，花最多的在前面。usd 是 null 表示不知道單價。 */
function grouped(rows, name) {
  const groups = new Map();
  for (const row of rows) groups.set(row[name], [...groups.get(row[name]) || [], row]);
  return [...groups].map(([key, items]) => ({key, count: sum(items, 'count'), usd: items.some(({usd}) => usd !== null) ? sum(items, 'usd') : null}))
    .sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1) || b.count - a.count);
}

function table(title, rows, label) {
  const line = (name, {count, usd}) => h('tr', {}, h('th', {scope: 'row'}, name), h('td', {}, `${number(count)} 次`), h('td', {}, usd === null ? '—' : twd(usd)));
  return h('table', {className: 'spend'},
    h('thead', {}, h('tr', {}, [title, '查詢', '約台幣'].map(name => h('th', {scope: 'col'}, name)))),
    h('tbody', {}, rows.map(item => line(label(item.key), item))),
    h('tfoot', {}, line('合計', {count: sum(rows, 'count'), usd: sum(rows, 'usd')})));
}

/** 同步一個帳號的費用：影片清單一頁約 15 支、播放清單一頁 20 支；之後每天檢查兩次。 */
function estimate(videos, lists) {
  const first = Math.ceil(videos / 15) + 1 + (lists ? Math.ceil(videos / 20) + 10 : 0);
  return {
    first: first * PRICE, monthly: (lists ? 100 : 66) * PRICE,
    upload: queries({waiting: videos, total: videos, short: 0}, Math.ceil(videos / 30)) * PRICE,
  };
}

function calculator() {
  const videos = h('input', {type: 'number', min: 1, max: 100000, value: 1000, inputMode: 'numeric', oninput: () => show()});
  const lists = h('input', {type: 'checkbox', checked: true, onchange: () => show()});
  const result = h('dl', {className: 'fill', 'aria-live': 'polite'});
  const show = () => {
    const {first, upload, monthly} = estimate(Math.min(100000, Math.max(1, Math.round(Number(videos.value)) || 1)), lists.checked);
    const lines = [['第一次讀清單', first], ['全部上傳', upload], ['之後每個月', monthly]];
    result.replaceChildren(...lines.map(([name, usd]) => h('div', {}, h('dt', {}, name), h('dd', {}, `約 ${twd(usd)}（${money(usd)}）`))));
  };
  show();
  return h('details', {}, h('summary', {}, '試算：同步一個帳號要多少錢'),
    h('div', {className: 'sync-settings'}, h('label', {className: 'field'}, h('span', {}, '帳號有幾支影片'), videos),
      h('label', {className: 'check'}, lists, '微信的合集變成播放清單'), result));
}

export function usageSection() {
  const body = h('div', {className: 'sync-body'}, h('p', {role: 'status'}, '讀取中…'));
  const daily = h('div', {});
  let data;

  const render = period => {
    const month = data.today.day.slice(0, 7);
    const rows = data.rows.filter(({day}) => period === 'all' || (period === 'today' ? day === data.today.day : day.startsWith(month)));
    const accounts = grouped(rows.filter(({account}) => account), 'account');
    if (!rows.length) return body.replaceChildren(h('p', {}, '還沒有花費。'));
    body.replaceChildren(table('花在哪裡', grouped(rows, 'kind'), key => KINDS[key] || KINDS.other),
      ...(accounts.length > 1 ? [table('哪個帳號', accounts, key => key)] : []));
  };

  const periods = h('fieldset', {className: 'chips', 'aria-label': '期間'}, Object.entries(PERIODS).map(([value, label]) => h('label', {className: 'chip'},
    h('input', {type: 'radio', name: 'spend-period', value, checked: value === 'month', onchange: () => data && render(value)}), h('span', {}, label))));

  const load = async () => {
    try {
      data = await api('/api/sync/usage');
      render(periods.querySelector(':checked').value);
      const days = grouped(data.rows, 'day').sort((a, b) => b.key.localeCompare(a.key));
      daily.replaceChildren(days.length ? table('日期', days, key => `${Number(key.slice(5, 7))} 月 ${Number(key.slice(8))} 日`) : h('p', {}, '還沒有花費。'));
    } catch (error) { body.replaceChildren(h('p', {className: 'warn'}, error.message)); }
  };
  void load();
  return h('section', {className: 'box', id: 'spend'}, h('h2', {}, 'TikHub 花費'), periods, body,
    h('details', {}, h('summary', {}, '每天花多少（台灣時間下午換日）'), daily), calculator());
}

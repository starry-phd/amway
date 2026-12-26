/** 設定頁的「Cloudflare 用量」：這期用了多少、會不會多收錢，以及用量保全的設定。 */
import {api} from './api.js';
import {h, keepFresh, say, section, toast} from './dom.js';
import {money, twd} from './pay.js';

const percent = share => share > 0 && share < 0.01 ? '不到 1%' : `${Math.floor(share * 100).toLocaleString('zh-TW')}%`;
const ago = time => { const minutes = Math.round((Date.now() - time) / 60000); return minutes < 1 ? '剛剛' : minutes < 60 ? `${minutes} 分鐘前` : `${Math.round(minutes / 60)} 小時前`; };
const PROBLEMS = {key: 'Cloudflare 不接受目前的金鑰，請換一把新的。', blind: '暫時查不到用量，正在重試。下面是上次查到的數字。'};

const row = ({name, share, extra, unknown}) => h('li', {dataset: share >= 1 ? {full: ''} : {}}, h('span', {}, name),
  h('b', {}, unknown ? '看不到' : share >= 1 ? extra > 0 ? `超過，${twd(extra).replace(/^NT/, '多 NT')}` : '用完了' : percent(share)), h('div', {className: 'bar'}, h('i', {style: `width: ${Math.min(100, share * 100)}%`})));

export function guardSection() {
  const body = h('div', {className: 'sync-body'}, h('p', {role: 'status'}, '讀取中…'));
  let state;

  /** 送出修改；成功後畫面換成新的狀態。 */
  const change = async (button, input, done) => {
    button.disabled = true;
    try { state = await api('/api/guard', input); toast(done); render(); } catch (error) { toast(error.message, 'bad'); }
    button.disabled = false;
  };

  const keyForm = () => {
    const key = h('input', {type: 'password', required: true, autocomplete: 'off', placeholder: '貼上金鑰', 'aria-label': 'Cloudflare 用量金鑰'});
    const submit = h('button', {className: 'btn sun', type: 'submit'}, '啟用');
    return [h('ol', {className: 'steps'},
      h('li', {}, '打開 ', h('a', {href: state.keyUrl, target: '_blank', rel: 'noopener'}, 'Cloudflare 建立金鑰'), '，內容都已經填好。', ...(state.accountName ? ['登入的帳號要能看到 ', h('strong', {}, state.accountName), '。'] : [])),
      h('li', {}, '到最下面按「Continue to summary（繼續顯示摘要）」，再按「Create Token（建立權杖）」。'),
      h('li', {}, '按「Copy（複製）」，貼到下面。這把金鑰只能看用量，不能改任何東西。')),
    h('form', {className: 'row', onsubmit: event => { event.preventDefault(); void change(submit, {key: key.value}, '用量保全已啟用'); }}, key, submit)];
  };

  const billDay = () => {
    const day = h('select', {'aria-label': '帳單日', onchange: async () => {
      if (!confirm(`帳單日：每月 ${state.cycleDay} 號 → 每月 ${day.value} 號\n\n確認修改？`)) { day.value = state.cycleDay; return; }
      await change(day, {cycleDay: Number(day.value)}, '已修改帳單日');
      day.value = state.cycleDay;
    }}, Array.from({length: 31}, (_, index) => h('option', {value: index + 1}, `每月 ${index + 1} 號`)));
    day.value = state.cycleDay;
    return h('label', {className: 'field'}, h('span', {}, '帳單從哪一天開始算'), day);
  };

  const pausedBox = () => {
    const button = h('button', {className: 'btn sun', type: 'button', onclick: () => {
      if (confirm('恢復繁星捕手？\n\n恢復後會繼續使用資料庫；開著同步的帳號會接著上傳，會用到 YouTube 額度和 Odysee 的幣。如果用量又異常，會再自動暫停並通知你。')) void change(button, {resume: true}, '已恢復');
    }}, '恢復繁星捕手');
    return h('div', {className: 'warn halted', role: 'alert'}, h('strong', {}, '繁星捕手已自動暫停'), h('p', {}, `${state.paused.reason}。`), button);
  };

  const account = () => state.accountName && h('p', {className: 'whose'}, h('span', {}, '帳號'), h('strong', {}, state.accountName));

  function render() {
    if (state.paused || state.stale) node.open = true; // 出事時不可以收著
    say(node, !state.ready ? '還沒啟用' : state.paused ? '已暫停' : state.stale || state.problem ? '需要處理' : `正常・額外費用 ${twd(state.extra)}`);
    if (!state.ready) return body.replaceChildren(...[account(), h('p', {}, '先貼上一把金鑰就能啟用：'), ...keyForm()].filter(Boolean));
    const opened = [...body.querySelectorAll('details[open]')].map(node => node.id), more = (id, title, ...children) => h('details', {id, open: opened.includes(id)}, h('summary', {}, title), ...children);
    const items = [...state.items].sort((a, b) => b.share - a.share), problem = state.stale ? '用量保全超過一小時沒有檢查了，請找 Claude 處理。' : PROBLEMS[state.problem];
    body.replaceChildren(...[
      account(), state.paused && pausedBox(), problem && h('p', {className: 'warn'}, problem),
      h('div', {className: 'sum'}, h('span', {}, '這期月費以外的費用（估計）'), h('strong', {}, `${money(state.extra)}（${twd(state.extra).replace(/^NT/, '約 NT')}）`),
        h('span', {}, `${state.paused ? '已暫停' : problem ? '需要處理' : '正常'}・${ago(state.checkedAt)}檢查`)),
      h('ul', {className: 'quota'}, items.slice(0, 5).map(row)),
      more('guard-all', '全部項目', h('ul', {className: 'quota'}, items.slice(5).map(row))),
      more('guard-set', '設定', h('div', {className: 'sync-settings'}, billDay(), h('div', {className: 'sync-body'}, h('h3', {}, '換一把金鑰'), ...keyForm()))),
    ].filter(Boolean));
  }

  const node = section('cloudflare', 'Cloudflare 用量', ['每 5 分鐘檢查一次用量。異常就通知你，並自動暫停繁星捕手，免得多花錢。'], false, body);
  const load = async () => { state = await api('/api/guard'); if (!body.contains(document.activeElement)) render(); };
  void load().catch(error => body.replaceChildren(h('p', {className: 'warn'}, error.message)));
  keepFresh(() => 300, () => { if (state) load().catch(() => {}); });
  return node;
}

/**
 * YouTube 固定欄位：微信沒有的資料（影片語言、類別、付費宣傳…），指定一次，每支影片都填一樣。
 * 確認時可以一起寫進已經上傳的影片：只改指定的這幾項，標題、說明、標籤都不動，見 worker/rewrite.js。
 */
import {api} from './api.js';
import {busy, button, dialog, h, icon, item, term, tip, toast} from './dom.js';
import {FIXED, fixedChanges, fixedText} from './fields.js';

/** YouTube 一天 10,000 點額度，改一支約 50 點。上傳也用同一份額度，所以抓少一點。 */
export const POINTS = 50, POINTS_PER_DAY = 9000;
const running = new Map();
/**
 * 請伺服器馬上接著改，做完一段再請下一段，不必等五分鐘一次的排程。做完、平台要休息，或過了十分鐘就停，其餘由排程接手。
 * 一個帳號同時只有一份在跑。onprogress 收到每一段做完後的進度。
 */
export function keepGoing(id, onprogress = () => {}) {
  if (!running.has(id)) running.set(id, (async () => {
    const until = Date.now() + 600000;
    for (let before = -1; Date.now() < until;) {
      const {progress} = await api(`/api/sync/${id}/rewrite`, {action: 'go'}), now = progress ? progress.done + progress.failed : 0;
      onprogress(progress);
      if (!progress?.left || now === before) return;
      before = now;
    }
  })().catch(() => {}).finally(() => running.delete(id))); // 沒接上也沒關係，排程會做
  return running.get(id);
}

/** 指定了哪些：[[欄位名稱, 內容], …]。 */
export const fixedLines = fixed => FIXED.filter(({id}) => fixed[id]).map(field => [field.name, fixedText(field, fixed[field.id])]);
const several = number => number.toLocaleString();
/** YouTube 不開放網站填的，只能到 YouTube Studio 改。 */
const CLOSED = ['影片地點', '字幕認證', '自動章節、自動地點、自動概念', 'Shorts 重混', '直播一起看', '留言、顯示喜歡人數', '片尾、資訊卡、測驗'];
const STUDIO = 'https://studio.youtube.com';

/** 第二步：列出「原本 → 改成」，選要不要寫進已經上傳的影片，按了確認才生效。 */
function confirmFixed(source, fixed, {back, saved}) {
  const changes = fixedChanges(source.settings.fixed, fixed), lines = fixedLines(fixed), sent = lines.length ? source.privacy.uploaded.youtube || 0 : 0, path = `/api/sync/${source.id}`;
  const apply = h('input', {type: 'checkbox', checked: sent > 0, disabled: !changes.length, onchange: () => draw()}), effects = h('ul', {className: 'effects'});
  const yes = button('', () => busy(yes, async () => {
    const next = changes.length ? await api(path, {settings: {fixed}}) : null, all = sent > 0 && apply.checked;
    if (all) await api(`${path}/rewrite`, {videos: 'all', platforms: ['youtube'], info: false, fixed: true});
    node.close();
    toast(all ? `開始寫進 ${several(sent)} 支影片` : '修改已經生效，之後上傳的影片會自動填');
    await saved(next, all);
  }), 'btn sun');
  function draw() {
    const all = sent > 0 && apply.checked, days = Math.ceil(sent * POINTS / POINTS_PER_DAY);
    yes.textContent = all ? `確認寫進 ${several(sent)} 支` : '確認修改';
    effects.replaceChildren(...[
      '之後上傳的影片會自動填。',
      all && '已經上傳的只改這幾項。標題、說明、標籤、封面、網址、觀看次數都不變。',
      all && '你在 YouTube 上自己改過的這幾項，會被蓋掉。',
      all && Boolean(fixed.license || fixed.embed) && '改授權或嵌入時，你在 YouTube Studio 自己勾的「AI 使用」可能會被清掉，寫完要再看一次。',
      all && days > 1 && `YouTube 每天有額度，和上傳共用，大約要 ${several(days)} 天，會自動接著寫。`,
      changes.some(([, , to]) => to === '不指定') && '改成「不指定」的，已經上傳的影片維持原樣。',
      all ? '不花錢，關掉網頁也會繼續。' : '不花錢。',
    ].filter(Boolean).map(line => h('li', {}, line)));
  }
  const row = (name, ...text) => h('li', {}, h('b', {}, name), h('span', {}, text));
  const node = dialog(changes.length ? '確認 YouTube 固定欄位' : '寫進已經上傳的影片',
    h('ul', {className: 'changes'}, changes.length ? changes.map(([name, from, to]) => row(name, h('s', {}, from), ' → ', h('em', {}, to))) : lines.map(([name, text]) => row(name, h('em', {}, text)))),
    sent > 0 && h('label', {className: 'check'}, apply, `也寫進已經上傳的 ${several(sent)} 支影片`), effects,
    h('div', {className: 'row ends'}, button('上一步', () => { node.close(); back(fixed); }), yes));
  node.classList.add('renewing');
  draw();
}

/** 第一步：每個欄位選一次。saved 在存好以後執行，收到更新過的帳號（沒有改設定時是 null），以及是不是也要寫進已經上傳的影片。 */
export function fixedDialog(source, saved, start = source.settings.fixed) {
  const fixed = {...start}, sent = source.privacy.uploaded.youtube || 0;
  const next = button('下一步', () => { node.close(); confirmFixed(source, fixed, {saved, back: chosen => fixedDialog(source, saved, chosen)}); }, 'btn sun');
  const draw = () => { next.disabled = !fixedChanges(source.settings.fixed, fixed).length && !(sent && fixedLines(fixed).length); };
  const selects = FIXED.map(({id, name, options, blank}) => {
    const select = h('select', {name: id, onchange: () => { fixed[id] = select.value; draw(); }}, h('option', {value: ''}, `不指定：${options[blank] || '留空白'}`), Object.entries(options).map(([value, label]) => h('option', {value}, label)));
    select.value = fixed[id];
    return h('label', {className: 'field'}, h('span', {}, name), select);
  });
  const node = dialog('YouTube 固定欄位', h('p', {}, '微信沒有這些資料。選一次，每支影片都填一樣。'), h('div', {className: 'pins-form'}, selects),
    h('div', {className: 'items'}, item('YouTube 不讓網站填的欄位', null, h('ul', {className: 'effects'}, CLOSED.map(name => h('li', {}, name))),
      h('p', {}, '要到 YouTube Studio 改：點「內容」，勾選影片，按「編輯」，選要改的項目。選單裡沒有的，只能打開影片一支一支改。'),
      h('a', {className: 'btn small', href: STUDIO, target: '_blank', rel: 'noopener'}, '打開 YouTube Studio')).node),
    h('div', {className: 'row ends'}, button('取消', () => node.close()), next));
  node.classList.add('renewing');
  node.querySelector('h2').append(tip('YouTube 固定欄位',
    term('不指定', '新上傳的照選單上寫的填，已經上傳的不改。'),
    term('付費宣傳', '影片有收錢宣傳、置入或贊助時，YouTube 規定要勾「含有」，觀眾會看到標示。'),
    term('類別、授權、允許嵌入', '上傳時本來就會填，要換成別的才需要指定。'),
    '每個微信帳號分開設定。只有 YouTube 有這些欄位，另外兩個平台不受影響。'));
  draw();
  return node;
}

/** 卡片上的入口：現在指定了幾項。 */
export function fixedRow(onclick) {
  const count = h('em');
  const node = h('button', {className: 'fields-row', type: 'button', onclick}, h('strong', {}, 'YouTube 固定欄位'), count, icon('next'));
  return {node, update: fixed => { const {length} = fixedLines(fixed); count.textContent = length ? `${length} 項` : '還沒指定'; }};
}

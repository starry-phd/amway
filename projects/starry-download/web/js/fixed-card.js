/**
 * 固定欄位：微信沒有的資料（語言、類別、授權…），YouTube 和 Odysee 各指定一次，每支影片都填一樣。
 * 確認時可以一起寫進已經上傳的影片：只改指定的這幾項，標題、說明、標籤都不動，見 worker/rewrite.js。
 */
import {api} from './api.js';
import {busy, button, dialog, h, icon, item, term, tip, toast} from './dom.js';
import {FIXED, fixedChanges, fixedText, PINNABLE, TARGETS} from './fields.js';

/** YouTube 一天 10,000 點額度，改一支約 50 點。上傳也用同一份額度，所以抓少一點。 */
export const POINTS = 50, POINTS_PER_DAY = 9000;
/** Odysee 改一支會從帳號裡扣的手續費，單位是 LBC（Odysee 的點數）。照 2026-12-25 改過的兩支算，說明很長的會多一些。 */
export const FEE = 0.0007;
/** 改 number 支大約要多少 LBC。 */
export const feeText = number => `Odysee 每改一支，會從你帳號裡的 LBC 扣一點手續費，${number.toLocaleString()} 支大約 ${Number((number * FEE).toPrecision(2))} LBC。`;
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

/** 這個平台指定了哪些：[[欄位名稱, 內容], …]。 */
export const fixedLines = (fixed, platform) => FIXED.filter(({id, target}) => target === platform && fixed[id]).map(field => [field.name, fixedText(field, fixed[field.id])]);
const several = number => number.toLocaleString();
/** 各平台不能在這裡填的欄位（closed）、為什麼（why），以及「!」裡的說明（terms）。warn 是寫進已經上傳的影片前要提醒的。 */
const ABOUT = {
  youtube: {
    closed: 'YouTube 不讓網站填的欄位', names: ['影片地點', '字幕認證', '自動章節、自動地點、自動概念', 'Shorts 重混', '直播一起看', '留言、顯示喜歡人數', '片尾、資訊卡、測驗'],
    why: '要到 YouTube Studio 改：點「內容」，勾選影片，按「編輯」，選要改的項目。選單裡沒有的，只能打開影片一支一支改。',
    link: ['打開 YouTube Studio', 'https://studio.youtube.com'],
    terms: [['付費宣傳', '影片有收錢宣傳、置入或贊助時，YouTube 規定要勾「含有」，觀眾會看到標示。'], ['類別、授權、允許嵌入', '上傳時本來就會填，要換成別的才需要指定。']],
    warn: (fixed, sent) => {
      const days = Math.ceil(sent * POINTS / POINTS_PER_DAY);
      return [Boolean(fixed.license || fixed.embed) && '改授權或嵌入時，你在 YouTube Studio 自己勾的「AI 使用」可能會被清掉，寫完要再看一次。', days > 1 && `YouTube 每天有額度，和上傳共用，大約要 ${several(days)} 天，會自動接著寫。`];
    },
  },
  odysee: {
    closed: '這裡沒有列的欄位', names: ['能見度：在「頻道與上傳設定」的「誰看得到」選', '留言、按讚和踩：一律關閉，所以「不喜歡」不用另外關', '押金：用 Odysee 規定的最低 0.001 LBC', '價格：不公開的影片不能設', '限制內容：要先在 Odysee 開頻道會員'],
    terms: [['授權', '別人能不能轉用你的影片。「版權所有」是都不行；「創用 CC」是照它寫的條件可以用，給了就很難收回。'], ['下載按鈕', '只是把按鈕藏起來，不是防止下載。'], ['小費和助推', '小費是觀眾送你的錢（Odysee 現在用 AR 幣），助推是用 LBC 讓影片排前面。']],
    warn: (fixed, sent) => [feeText(sent)],
  },
};

/** 第二步：列出「原本 → 改成」，選要不要寫進已經上傳的影片，按了確認才生效。 */
function confirmFixed(platform, source, fixed, {back, saved}) {
  const changes = fixedChanges(source.settings.fixed, fixed, platform), lines = fixedLines(fixed, platform), sent = lines.length ? source.privacy.uploaded[platform] || 0 : 0, path = `/api/sync/${source.id}`, label = TARGETS[platform];
  const apply = h('input', {type: 'checkbox', checked: sent > 0, disabled: !changes.length, onchange: () => draw()}), effects = h('ul', {className: 'effects'});
  const yes = button('', () => busy(yes, async () => {
    const next = changes.length ? await api(path, {settings: {fixed}}) : null, all = sent > 0 && apply.checked;
    if (all) await api(`${path}/rewrite`, {videos: 'all', platforms: [platform], info: false, fixed: true});
    node.close();
    toast(all ? `開始寫進 ${several(sent)} 支影片` : '修改已經生效，之後上傳的影片會自動填');
    await saved(next, all);
  }), 'btn sun');
  function draw() {
    const all = sent > 0 && apply.checked;
    yes.textContent = all ? `確認寫進 ${several(sent)} 支` : '確認修改';
    effects.replaceChildren(...[
      '之後上傳的影片會自動填。',
      all && '已經上傳的只改這幾項。標題、說明、標籤、封面、網址、觀看次數都不變。',
      all && `你在 ${label} 上自己改過的這幾項，會被蓋掉。`,
      ...all ? ABOUT[platform].warn(fixed, sent) : [],
      changes.some(([, , to]) => to === '不指定') && '改成「不指定」的，已經上傳的影片維持原樣。',
      `${all && platform === 'odysee' ? '不會另外收錢' : '不花錢'}${all ? '，關掉網頁也會繼續' : ''}。`,
    ].filter(Boolean).map(line => h('li', {}, line)));
  }
  const row = (name, ...text) => h('li', {}, h('b', {}, name), h('span', {}, text));
  const node = dialog(changes.length ? `確認 ${label} 固定欄位` : '寫進已經上傳的影片',
    h('ul', {className: 'changes'}, changes.length ? changes.map(([name, from, to]) => row(name, h('s', {}, from), ' → ', h('em', {}, to))) : lines.map(([name, text]) => row(name, h('em', {}, text)))),
    sent > 0 && h('label', {className: 'check'}, apply, `也寫進已經上傳的 ${several(sent)} 支影片`), effects,
    h('div', {className: 'row ends'}, button('上一步', () => { node.close(); back(fixed); }), yes));
  node.classList.add('renewing');
  draw();
}

/** 第一步：每個欄位選一次。saved 在存好以後執行，收到更新過的帳號（沒有改設定時是 null），以及是不是也要寫進已經上傳的影片。 */
export function fixedDialog(platform, source, saved, start = source.settings.fixed) {
  const fixed = {...start}, sent = source.privacy.uploaded[platform] || 0, label = TARGETS[platform], {closed, names, why, link, terms} = ABOUT[platform];
  const next = button('下一步', () => { node.close(); confirmFixed(platform, source, fixed, {saved, back: chosen => fixedDialog(platform, source, saved, chosen)}); }, 'btn sun');
  const draw = () => { next.disabled = !fixedChanges(source.settings.fixed, fixed, platform).length && !(sent && fixedLines(fixed, platform).length); };
  const selects = FIXED.filter(({target}) => target === platform).map(({id, name, options, blank}) => {
    const select = h('select', {name: id, onchange: () => { fixed[id] = select.value; draw(); }}, h('option', {value: ''}, `不指定：${options[blank] || '留空白'}`), Object.entries(options).map(([value, label]) => h('option', {value}, label)));
    select.value = fixed[id];
    return h('label', {className: 'field'}, h('span', {}, name), select);
  });
  const node = dialog(`${label} 固定欄位`, h('p', {}, '微信沒有這些資料。選一次，每支影片都填一樣。'), h('div', {className: 'pins-form'}, selects),
    h('div', {className: 'items'}, item(closed, null, h('ul', {className: 'effects'}, names.map(name => h('li', {}, name))),
      why && h('p', {}, why), link && h('a', {className: 'btn small', href: link[1], target: '_blank', rel: 'noopener'}, link[0])).node),
    h('div', {className: 'row ends'}, button('取消', () => node.close()), next));
  node.classList.add('renewing');
  node.querySelector('h2').append(tip(`${label} 固定欄位`, term('不指定', '新上傳的照選單上寫的填，已經上傳的不改。'), ...terms.map(([name, text]) => term(name, text)), '每個微信帳號分開設定，其他平台不受影響。'));
  draw();
  return node;
}

/** 卡片上的入口，一個平台一列：現在指定了幾項。沒有要傳、也沒有傳過的平台不列。onclick 收到平台。 */
export function fixedRows(onclick) {
  const rows = PINNABLE.map(platform => {
    const count = h('em');
    return {platform, count, node: h('button', {className: 'fields-row', type: 'button', onclick: () => onclick(platform)}, h('strong', {}, `${TARGETS[platform]} 固定欄位`), count, icon('next'))};
  });
  return {
    nodes: rows.map(({node}) => node),
    update({fixed, targets}, uploaded) {
      for (const {platform, count, node} of rows) {
        const {length} = fixedLines(fixed, platform);
        count.textContent = length ? `${length} 項` : '還沒指定';
        node.hidden = !targets.includes(platform) && !uploaded[platform];
      }
    },
  };
}

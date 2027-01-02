/**
 * 「會用掉」：任何會用到 YouTube 額度或 Odysee LBC 的動作，按下去先列出要用多少、還剩多少，確認了才做（擁有者 2026-12-25 指定）。
 * 按了確認以後，一律再跳一次 agreeToSpend()：上傳次數、點數、LBC 各會用掉多少、還剩多少，再按一次才真的做（擁有者 2026-12-26 指定）。
 * 新增會動到平台的按鈕時：只有說明的用 confirmCost()；視窗裡還要選東西的放 costBox()，送出前自己呼叫 agreeToSpend()。
 */
import {api} from './api.js';
import {busy, button, dialog, h} from './dom.js';

/** 每支（或每次）用多少。YouTube 是額度的點數：寫入一次 50 點，讀取 1 點；Odysee 是 LBC（2026-12-25 抽 20 支公開的交易算的，說明越長越多）。刪除 Odysee 的還沒有實際量過，先用更新的手續費當上限；押金會退回來。 */
export const EACH = {
  youtube: {upload: 101, move: 102, rename: 51, info: 51, cover: 50, list: 50, privacy: 51, erase: 50},
  odysee: {upload: 0.0018, update: 0.0007, erase: 0.0007},
};
/** 改一支影片的分類，YouTube 要幾點：換播放清單；播放清單也當標籤時，標籤要一起換。 */
export const moveCost = ({extras}) => EACH.youtube.move + (extras.shelf === 'none' ? 0 : EACH.youtube.info);
/** 改分類時，平台上跟著換的不只播放清單：按下去之前要說清楚。 */
export const retagNote = ({extras}, total) => total > 0 && extras.shelf !== 'none' && '已經上傳的，# 標籤會跟著換；標題、說明、日期也會換成現在的「欄位對應」，在平台上自己改過的會被蓋掉。';
const DAY = {uploads: 99, points: 10000}; // YouTube 一天大約能用多少
/** 大約要分幾天。slow 是慢慢更新：每天只用自動作業的那一份。完全不自動用時是 0。 */
function daysOf({youtube = 0, uploads = 0, slow}, tube) {
  const part = slow ? shareOf(tube, slow.channel) / 100 : 1, left = ({limit, used}) => Math.max(0, limit * part - used);
  return part && Math.max(1, Math.ceil(Math.max((youtube - left(tube.units)) / (DAY.points * part), (uploads - left(tube.uploads)) / (DAY.uploads * part))));
}
/** 這個頻道的自動作業每天最多用幾 % 的點數：全部頻道和單一頻道的規則取小的。 */
const shareOf = ({rules}, channel = '') => Math.min(rules.all.units, rules.channels[channel]?.units ?? 100);
const pace = (tube, {channel}, days) => days ? `每天最多用 ${shareOf(tube, channel)}%，其餘留給你自己用，大約 ${count(days)} 天更新完` : '你設定了不自動使用額度，要先到「設定 → YouTube 額度」調高';

let asked = null, until = 0;
/** 各平台今天還剩多少（/api/quota），一分鐘最多讀一次，fresh 是現在就重讀。讀不到是 null。 */
export function readQuota(fresh = false) {
  if (fresh || Date.now() >= until) {
    until = Date.now() + 60000;
    asked = api('/api/quota').catch(() => { until = 0; return null; });
  }
  return asked;
}

const count = number => number.toLocaleString();
export const lbc = amount => `${Number(amount.toPrecision(2))} LBC`;
/** counts 是每個平台要傳幾支，例如 {youtube: 5, odysee: 5}。 */
export const uploadCost = ({youtube = 0, odysee = 0}) => ({youtube: youtube * EACH.youtube.upload, uploads: youtube, odysee: odysee * EACH.odysee.upload});
export const sumCosts = (...costs) => costs.filter(Boolean).reduce((sum, {youtube = 0, uploads = 0, odysee = 0}) => ({youtube: sum.youtube + youtube, uploads: sum.uploads + uploads, odysee: sum.odysee + odysee}), {youtube: 0, uploads: 0, odysee: 0});

/** 改了條件或勾選以後，每個平台會多傳幾支；還沒打開上傳的是 0。source 是 /api/sync 的帳號。 */
export async function moreToSend(source, changes, settings = {}) {
  const {publish, targets} = source.settings, left = ({platforms}, name) => platforms[name].total - platforms[name].done;
  if (!publish) return {};
  const next = await api(`/api/sync/${source.id}/preview`, {settings: {...source.settings, ...settings}, changes});
  return Object.fromEntries(targets.map(name => [name, Math.max(0, left(next, name) - left(source, name))]));
}

/** 畫出要用多少、還剩多少。youtube 是點數，uploads 是其中要上傳幾支，odysee 是 LBC。都不會用到就是 null。 */
export function costBox(cost) {
  const {youtube = 0, uploads = 0, odysee = 0} = cost || {};
  if (!youtube && !odysee) return null;
  const row = (name, amount) => { const rest = h('span', {}); return [rest, h('li', {dataset: {platform: name}}, h('img', {src: `/platforms/${name}.svg`, alt: name === 'youtube' ? 'YouTube' : 'Odysee', width: 20, height: 20}), h('strong', {}, amount), rest)]; };
  const [mine, tube] = row('youtube', `約 ${count(youtube)} 點額度`), [theirs, coins] = row('odysee', `約 ${lbc(odysee)}`);
  readQuota().then(quota => {
    if (!quota) return;
    const points = quota.youtube.units.limit - quota.youtube.units.used, short = youtube > points || uploads > quota.youtube.left, days = daysOf(cost, quota.youtube);
    mine.textContent = cost.slow ? pace(quota.youtube, cost.slow, days) : short ? `今天只剩 ${count(points)} 點，不夠的會自動分到之後大約 ${count(days)} 天` : `今天還剩 ${count(points)} 點`;
    const {balance} = quota.odysee;
    if (balance === null) return;
    theirs.textContent = odysee > balance ? `只剩 ${balance.toFixed(2)} LBC，不夠` : `還剩 ${balance.toFixed(2)} LBC`;
    coins.toggleAttribute('data-short', odysee > balance);
  });
  return h('section', {className: 'costs'}, h('h3', {}, '會用掉'), h('ul', {}, youtube > 0 && tube, odysee > 0 && coins));
}

const HOW = {uploads: ['youtube', 'YouTube 上傳次數', number => `${count(number)} 次`], points: ['youtube', 'YouTube 點數', number => `${count(number)} 點`], coins: ['odysee', 'Odysee 的幣', number => lbc(number)]};
/** 三種額度各一列：會用掉、還剩、用完後剩。不會用到的也寫出來。 */
export async function spendTable(cost) {
  const {youtube = 0, uploads = 0, odysee = 0, slow} = cost;
  const quota = await readQuota(true), tube = quota?.youtube, rest = name => Math.max(0, tube[name].limit - tube[name].used);
  const left = {uploads: tube ? rest('uploads') : null, points: tube ? rest('units') : null, coins: quota?.odysee.balance ?? null}, use = {uploads, points: youtube, coins: odysee};
  const days = tube && daysOf(cost, tube);
  const figure = (label, text) => h('span', {}, label, h('b', {}, text));
  return h('ul', {className: 'spend'}, Object.entries(HOW).map(([name, [platform, label, write]]) => {
    const used = use[name], has = left[name], short = has !== null && used > has, remains = number => name === 'coins' ? `${number.toFixed(2)} LBC` : write(number);
    return h('li', {dataset: {...(!used && {idle: ''}), ...(short && {short: ''})}}, h('img', {src: `/platforms/${platform}.svg`, alt: '', width: 20, height: 20}), h('strong', {}, label),
      h('div', {}, figure(used && name !== 'uploads' ? '會用掉（約）' : '會用掉', used ? write(used) : '不會用到'), figure(name === 'coins' ? '還剩' : '今天還剩', has === null ? '查不到' : remains(has)), used > 0 && has !== null && figure('用完後剩', remains(Math.max(0, has - used)))),
      slow && name === 'points' && used > 0 && tube ? h('p', {}, `${pace(tube, slow, days)}。`) : short && h('p', {}, name === 'coins' ? '不夠，要先補 LBC，不然會傳到一半停下來。' : `今天不夠，剩下的會自動接著做，大約還要 ${count(days)} 天。`));
  }));
}

/** 最後一次確認：會用掉多少額度、還剩多少。回傳要不要做；不會用到額度的不問，直接回傳 true。 */
export async function agreeToSpend(cost) {
  if (!cost?.youtube && !cost?.uploads && !cost?.odysee) return true;
  const table = await spendTable(cost);
  return new Promise(resolve => {
    let agreed = false;
    const node = dialog('確定要用掉這些額度？', table, h('div', {className: 'row ends'}, button('取消', () => node.close()), button('確定使用', () => { agreed = true; node.close(); }, 'btn sun')));
    node.addEventListener('close', () => resolve(agreed));
  });
}

/** 同步開著時，之後找到的新影片會自動上傳：寫出每支會用多少。 */
export const eachUpload = ({publish, targets}) => publish && targets.some(name => EACH[name]) && `第 2 階段開著，新影片存好會自動上傳，每支約用掉 ${[targets.includes('youtube') && `YouTube 上傳 1 次、${EACH.youtube.upload} 點`, targets.includes('odysee') && lbc(EACH.odysee.upload)].filter(Boolean).join('，以及 ')}。`;

/** 只有說明、不必選東西的動作：說明、會用掉多少；按了再跳一次 agreeToSpend()，再按一次才做。 */
export function confirmCost({title, notes = [], cost, yes: label = '確認', run}) {
  const yes = button(label, () => busy(yes, async () => { if (await agreeToSpend(cost)) { await run(); node.close(); } }), 'btn sun');
  const node = dialog(title, notes.filter(Boolean).length > 0 && h('ul', {className: 'effects'}, notes.filter(Boolean).map(note => h('li', {}, note))), costBox(cost), h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
  return node;
}

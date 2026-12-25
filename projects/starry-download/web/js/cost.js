/**
 * 「會用掉」：任何會用到 YouTube 額度或 Odysee LBC 的動作，按下去先列出要用多少、還剩多少，確認了才做（擁有者 2026-12-25 指定）。
 * 新增會動到平台的按鈕時，確認視窗裡一律放 costBox()。
 */
import {api} from './api.js';
import {busy, button, dialog, h} from './dom.js';

/** 每支（或每次）用多少。YouTube 是額度的點數：寫入一次 50 點，讀取 1 點；Odysee 是 LBC（2026-12-25 抽 20 支公開的交易算的，說明越長越多）。 */
export const EACH = {
  youtube: {upload: 101, move: 102, rename: 51, info: 51, cover: 50, list: 50, privacy: 51},
  odysee: {upload: 0.0018, update: 0.0007},
};
const DAY = {uploads: 99, points: 10000}; // YouTube 一天大約能用多少

let asked = null, until = 0;
/** 各平台今天還剩多少（/api/quota），一分鐘最多讀一次。讀不到是 null。 */
export function readQuota() {
  if (Date.now() >= until) {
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
    const points = quota.youtube.units.limit - quota.youtube.units.used, short = youtube > points || uploads > quota.youtube.left;
    const days = Math.max(1, Math.ceil(Math.max((youtube - points) / DAY.points, (uploads - quota.youtube.left) / DAY.uploads)));
    mine.textContent = short ? `今天只剩 ${count(points)} 點，不夠的會自動分到之後大約 ${count(days)} 天` : `今天還剩 ${count(points)} 點`;
    const {balance} = quota.odysee;
    if (balance === null) return;
    theirs.textContent = odysee > balance ? `只剩 ${balance.toFixed(2)} LBC，不夠` : `還剩 ${balance.toFixed(2)} LBC`;
    coins.toggleAttribute('data-short', odysee > balance);
  });
  return h('section', {className: 'costs'}, h('h3', {}, '會用掉'), h('ul', {}, youtube > 0 && tube, odysee > 0 && coins));
}

/** 只要確認一次的動作：說明、會用掉多少，按了才做。 */
export function confirmCost({title, notes = [], cost, yes: label = '確認', run}) {
  const yes = button(label, () => busy(yes, async () => { await run(); node.close(); }), 'btn sun');
  const node = dialog(title, notes.filter(Boolean).length > 0 && h('ul', {className: 'effects'}, notes.filter(Boolean).map(note => h('li', {}, note))), costBox(cost), h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
  return node;
}

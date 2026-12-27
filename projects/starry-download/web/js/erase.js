/**
 * 永久刪除影片（擁有者 2026-12-27 指定）。按下去先列出會刪掉什麼，勾了「我知道」才能刪；會用到額度的再照規定多問一次。
 * YouTube 和 Odysee 自動刪；乾淨世界不能用程式刪的，留在「還沒刪完」，按圖示跳過去自己刪。
 */
import {api} from './api.js';
import {agreeToSpend, costBox, EACH} from './cost.js';
import {busy, button, dialog, h, keepFresh, term, tip, toast} from './dom.js';

const NAMES = {youtube: 'YouTube', odysee: 'Odysee', gjw: '乾淨世界', gdrive: 'Google 雲端硬碟'}, LOGOS = {youtube: 'youtube', odysee: 'odysee', gjw: 'ganjingworld', gdrive: 'googledrive'};
const MOST = 2000; // 一次最多幾支，和 worker/erase.js 相同
const count = number => number.toLocaleString();
const listed = groups => Object.entries(groups).filter(([, total]) => total);
let drawCard = () => {}, readCard = () => {};

/** videos 是 {source, id}，away 是其中有幾支勾了、但不在現在的畫面上。真的送出刪除以後回傳 true。 */
export async function eraseVideos(videos, away = 0) {
  if (videos.length > MOST) throw new Error(`一次最多刪 ${count(MOST)} 支，請分幾次`);
  const wanted = videos.map(({source, id}) => ({source, id})), {total, titles, saved, auto, hand} = await api('/api/sync/erase', {videos: wanted});
  if (!total) throw new Error('這些影片已經刪掉了，請重新整理');
  const cost = {youtube: auto.youtube * EACH.youtube.erase, odysee: auto.odysee * EACH.odysee.erase}, notes = [
    saved > 0 && `雲端硬碟：${count(saved)} 支的影片、封面和資料檔，不會留在垃圾桶。`,
    ...listed(auto).map(([name, number]) => `${NAMES[name]}：${count(number)} 支會自動刪掉，觀看次數和留言也會一起消失。`),
    ...listed(hand).map(([name, number]) => `${NAMES[name]}：${count(number)} 支要你自己刪，等一下會列出按鈕，按了就跳過去。`),
    '清單紀錄：標題、說明、標籤、分類、下載網址，全部刪掉。', '以後檢查新影片，也不會再抓回來。',
  ];
  return new Promise(resolve => {
    let done = false;
    const sure = h('input', {type: 'checkbox', onchange: () => { yes.disabled = !sure.checked; }});
    const yes = button(`永久刪除 ${count(total)} 支`, () => busy(yes, async () => {
      if (!await agreeToSpend(cost)) return;
      const {videos: left} = await api('/api/sync/erase', {videos: wanted, confirm: '永久刪除'});
      done = true;
      drawCard(left);
      setTimeout(() => readCard(), 5000); // 多半幾秒就刪完，不必等下一次更新
      node.close();
      toast(`${count(total)} 支開始刪除了`);
    }), 'btn coral');
    yes.disabled = true;
    const node = dialog(`永久刪除 ${count(total)} 支影片？`, h('ul', {className: 'erasing'}, titles.map(title => h('li', {}, title || '未命名影片')), total > titles.length && h('li', {}, `…還有 ${count(total - titles.length)} 支`)), away > 0 && h('p', {className: 'away'}, `其中 ${count(away)} 支不在現在的畫面上，是之前勾的。`),
      h('h3', {}, '會刪掉', tip('永久刪除', '刪掉以後，只留下影片的編號，用來認得它，才不會又下載一次、又花錢。', '如果有另一支和它重複、原本設定不傳的，刪掉這支以後，另一支會變成可以傳。', '以前在首頁貼連結下載的紀錄是分開的，不會動。')), h('ul', {className: 'effects'}, notes.filter(Boolean).map(note => h('li', {}, note))), costBox(cost),
      h('label', {className: 'check'}, sure, '我知道刪了就拿不回來'), h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
    node.addEventListener('close', () => resolve(done));
  });
}

/** 「還沒刪完」：正在刪的，以及要自己到平台刪的。都沒有時不顯示。 */
export function eraseCard() {
  const node = h('section', {className: 'box erase-card', hidden: true});
  let videos = [];
  const finish = some => api('/api/sync/erase', {finished: some.map(({source, id}) => ({source, id}))}).then(({videos: left}) => drawCard(left));
  drawCard = left => {
    videos = left;
    const working = videos.filter(video => video.working), hand = videos.filter(video => video.hand.length), ready = hand.filter(video => !video.working);
    node.hidden = !working.length && !hand.length;
    if (node.hidden) return node.replaceChildren();
    const all = button('全部刪好了', () => busy(all, () => finish(ready)), 'btn small');
    return node.replaceChildren(h('h2', {}, '還沒刪完', tip('還沒刪完', term('正在刪除', '伺服器會自動做完，可以離開這一頁。YouTube 今天的額度用完時，明天會接著刪。'), term('要你自己刪', '按平台的圖示，會打開那支影片的頁面。在那邊刪好以後，回來按「刪好了」，就會從這裡消失。'), '乾淨世界沒有開放程式刪除影片，所以只能自己刪。')),
      ...working.length ? [h('p', {role: 'status'}, `正在刪除 ${count(working.length)} 支…`)] : [], h('h3', {hidden: !hand.length}, `${count(hand.length)} 支要你自己刪`, ready.length > 1 && all),
      h('ul', {}, hand.map(video => { const ok = button('刪好了', () => busy(ok, () => finish([video])), 'btn small'); return h('li', {}, h('strong', {}, video.title || '未命名影片'),
        h('div', {className: 'go'}, video.hand.map(({platform, url}) => h('a', {className: 'btn small', href: url, target: '_blank', rel: 'noopener', 'aria-label': `到${NAMES[platform]}刪除「${video.title}」`}, h('img', {src: `/platforms/${LOGOS[platform]}.svg`, alt: '', width: 20, height: 20}), '去刪除')), !video.working && ok),
        h('p', {}, video.hand.map(({platform, why}) => `${NAMES[platform]}：${why}`).join('；'))); })));
  };
  const read = readCard = () => api('/api/sync/erase').then(({videos: left}) => drawCard(left)).catch(error => console.error('erased videos not read', error));
  void read();
  keepFresh(() => 20, () => { if (videos.some(({working}) => working)) void read(); }); // 沒有正在刪的就不用再讀
  return node;
}

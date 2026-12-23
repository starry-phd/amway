/** 會花錢的操作都要經過這裡：說清楚做什麼、多少錢，擁有者按下同意才會做。伺服器也會檢查（worker/sources.js 的 requireConsent）。 */
import {dialog, h} from './dom.js';

export const PRICE = 0.01; // TikHub 每查一次的美元價格
const TWD = 33; // 概略匯率
export const money = value => `US$${value.toFixed(2)}`;
export const twd = usd => (usd > 0 && usd * TWD < 1 ? '不到 NT$1' : `NT$${Math.round(usd * TWD).toLocaleString('zh-TW')}`);
/** 金額範圍，例如「US$0.30～0.60（約 NT$10～20）」。 */
export const range = (low, high = low) => [
  high > low ? `${money(low)}～${high.toFixed(2)}` : money(low),
  high > low && low * TWD >= 1 ? `約 ${twd(low)}～${Math.round(high * TWD).toLocaleString('zh-TW')}` : high * TWD < 1 ? twd(high) : `約 ${twd(high)}`,
];

/** 會付費的按鈕，文字後面都要直接寫「需付費」。 */
export const paid = label => [label, h('span', {className: 'fee'}, '需付費')];

/**
 * 確認視窗。low、high 是美元，every 是多久花一次；yes 是同意後要做的事，按鈕會寫成「同意付費，…」；free 是另一個不花錢的選擇。
 * 回傳 'pay' 同意付費、'free' 選了不花錢的，或空字串（取消、關掉視窗）。
 */
export const agree = ({title, low, high, every = '', notes = [], yes, free = '', no = '取消'}) => new Promise(resolve => {
  let answer = '';
  const pick = (value, label, className = 'btn') => h('button', {className, type: 'button', onclick: () => { answer = value; node.close(); }}, label);
  const back = pick('', no), [usd, local] = range(low, high);
  const node = dialog(title,
    h('p', {className: 'price'}, every && `${every} `, h('strong', {}, usd), h('span', {}, `（${local}）`)),
    notes.length > 0 && h('ul', {className: 'effects'}, notes.map(note => h('li', {}, note))),
    h('div', {className: free ? 'stack' : 'row ends'}, back, free && pick('free', free), pick('pay', `同意付費，${yes}`, 'btn sun')));
  node.addEventListener('close', () => resolve(answer));
  back.focus();
});

/** 檢查一次新影片：沒有新影片時查 1 次，有的話要多查幾次，最多就是這個數字（worker/sync.js 的 CHECK_LIMIT）。 */
export const CHECK_LIMIT = 5;
export const monthly = hours => [720 / hours * PRICE, 720 / hours * PRICE * CHECK_LIMIT];
/** 第一次讀清單：影片清單一頁約 15 支，播放清單一頁 20 支。 */
export const readingLists = videos => (Math.ceil(videos / 20) + 10) * PRICE;
export const firstRead = (videos, lists) => (Math.ceil(videos / 15) + 1) * PRICE + (lists ? readingLists(videos) : 0);

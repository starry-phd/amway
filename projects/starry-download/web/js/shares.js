/** 視頻號的公開連結。微信的影片清單沒有附，要付費請 TikHub 一支一支取得；取得過的不再收費。 */
import {api} from './api.js';
import {agree, PRICE} from './pay.js';

const SHARES = 5; // 一個請求最多幾支（worker/sources.js 的 SHARES）

/** 先問過擁有者，同意才取得。videos 是 {source, id}，每拿到一批就呼叫 found(source, {影片編號: 連結})。沒有同意時回傳 false。 */
export async function buyShares(videos, found) {
  if (await agree({title: '取得視頻號連結', low: videos.length * PRICE, yes: '取得連結', notes: [
    `微信的清單沒有附公開網址，要請 TikHub 向微信取得，每支 US$${PRICE}。`, `這次是 ${videos.length} 支，每支只收這一次，以後都能打開。`, '雲端硬碟和其他平台的連結不用錢。',
  ]}) !== 'pay') return false;
  for (const from of new Set(videos.map(({source}) => source))) {
    const ids = videos.filter(({source}) => source === from).map(({id}) => id);
    for (let start = 0; start < ids.length; start += SHARES) found(from, (await api(`/api/sync/${from}/shares`, {ids: ids.slice(start, start + SHARES), pay: true})).links);
  }
  return true;
}

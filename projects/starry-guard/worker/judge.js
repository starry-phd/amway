/** 看用量決定要不要通知、要不要暫停。只做判斷，不碰網路與資料庫。 */
const HOUR = 3600000;
const TWD = 33;

/** 照最近一小時的速度，一天會用掉多少美元的量（不管還有沒有額度）。平常整個帳號不到 0.01。 */
export const WARN_DAILY = 1, STOP_DAILY = 5;
const QUOTA = [0.8, 1];
const FULL = [0.9, 1];
const EXTRA = [1, 3, 5, 10, 20, 50, 100, 200, 500];
/** 這期多花到這個金額，繁星捕手又還在用，就暫停。每一級只停一次，擁有者按恢復就表示同意。 */
const CAP = 3;
/** 暫停之後，繁星捕手的資料表照理沒人讀；還讀了這麼多列就是沒停成。 */
const LEAK = 2e7;
export const TRIES = 3;

export const usd = value => `US$${value.toFixed(2)}`;
export const money = value => `${usd(value)}（約 NT$${Math.round(value * TWD).toLocaleString('en-US')}）`;
const many = value => value >= 1e8 ? `${(value / 1e8).toFixed(1)} 億` : `${Math.round(value / 1e4).toLocaleString('en-US')} 萬`;

/** 用得特別多時，先講清楚現在有沒有真的要付錢：金額只是照速度換算的，還在免費額度裡就不會收。 */
function rush({id, share, daily, days}) {
  if (share >= 1) return `免費額度已經用完，照這個速度，一天會多收 ${money(daily)}。`;
  const when = days === null || days === undefined ? '' : `，照這個速度大約 ${days >= 1 ? `${Math.floor(days)} 天` : `${Math.max(1, Math.round(days * 24))} 小時`}後會用完`;
  return `目前還不用多付錢：${id === 'ai' ? '今天' : '這期'}的免費額度用了 ${Math.floor(share * 100)}%${when}。用完以後，一天大約要多付 ${money(daily)}。`;
}

/**
 * sent 記著每件事通知過沒有：{[key]: {at, tries, ok}}。沒送成功的最多試 3 次。
 * 回傳要送的事 due（key、text、again）與 stop（要暫停的原因，沒有就是空字串）。
 */
export function judge({items, extra, apps: {download}}, {sent = {}, cycle, now, paused = false, quiet: calm = false}) {
  const due = [], first = !sent.welcome;
  calm ||= first; // 剛啟用或剛改帳單日：已經超過的只記下來，不一口氣全部通知
  const add = (key, text, {again = Infinity, quiet = false} = {}) => {
    const last = sent[key];
    if (last && (last.ok ? now - last.at < again : last.tries >= TRIES && now - last.at < Math.min(again, 24 * HOUR))) return false;
    due.push({key, text, quiet});
    return true;
  };

  let stop = '';
  if (paused && download.reads >= LEAK) add('leak', `已經暫停繁星捕手，但它的資料庫還是讀了 ${many(download.reads)}列，沒有真的停下來。可能是網站被換回舊版，請馬上找 Claude 處理。`, {again: 6 * HOUR});
  const reads = items.find(({id}) => id === 'd1Read');
  if (!paused) {
    const busy = download.reads > 1e6 || download.box > 0.002;
    const level = busy && EXTRA.filter(step => step >= CAP && extra >= step).at(-1);
    const full = download.reads > 1e6 && FULL.filter(step => reads.share >= step).at(-1);
    if (download.dailyReads >= STOP_DAILY) stop = `繁星捕手最近一小時讀了資料庫 ${many(download.reads)}列，照這個速度一天會用掉 ${money(download.dailyReads)}的量`;
    else if (full && !sent[`${cycle}:stop-full:${full}`]) { stop = `這期的資料庫額度已經用了 ${Math.floor(reads.share * 100)}%，再用下去會開始收費`; add(`${cycle}:stop-full:${full}`, '', {quiet: true}); }
    else if (level && !sent[`${cycle}:stop-extra:${level}`]) { stop = `這期的額外費用已經到 ${money(extra)}`; add(`${cycle}:stop-extra:${level}`, '', {quiet: true}); }
  }

  for (const item of items) {
    const {id, name, share, daily} = item;
    const own = id === 'd1Read' && download.dailyReads > daily / 2;
    if (daily >= WARN_DAILY && !(id === 'd1Read' && (stop || paused))) {
      add(`rate:${id}`, `「${name}」最近一小時用得特別多${own ? '，主要是繁星捕手' : ''}。${rush(item)}`, {again: 6 * HOUR});
    }
    for (const step of QUOTA) {
      if (share < step) continue;
      const next = QUOTA.find(value => value > step);
      const text = step < 1 ? `「${name}」這期的額度已經用了 ${Math.floor(share * 100)}%。` : `「${name}」這期的額度用完了，之後會另外收費。`;
      add(`${cycle}:quota:${id}:${step}`, text, {quiet: calm || (next && share >= next)});
    }
  }
  const reached = EXTRA.filter(step => extra >= step);
  for (const step of reached) add(`${cycle}:extra:${step}`, `這期的額外費用已經到 ${money(extra)}。`, {quiet: calm || step !== reached.at(-1)});
  if (first) add('welcome', `用量保全開始運作，每 5 分鐘檢查一次。這期到目前為止，月費以外大約多 ${money(extra)}。`);
  return {due, stop};
}

/** 送完之後更新紀錄，順便清掉 70 天前的。quiet 的只記錄、不通知。 */
export function remember(sent, due, ok, now) {
  const next = Object.fromEntries(Object.entries(sent).filter(([key, {at}]) => key === 'welcome' || now - at < 70 * 24 * HOUR));
  for (const {key, quiet} of due) {
    const last = sent[key], fresh = !last || last.ok || last.tries >= TRIES;
    next[key] = {at: now, ok: quiet || ok, tries: fresh ? 1 : last.tries + 1};
  }
  return next;
}

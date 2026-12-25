/** TikHub 花費：每次付費查詢記下用途，再和 TikHub 官方的每日次數核對。 */
import {withDb} from './db.js';
import {json} from './http.js';
import {todayUsage} from './tikhub.js';

/** 視頻號每次查詢的美元價格；官方標示 allow_discount: false，不適用階梯折扣。 */
export const PRICE = 0.01;
/** TikHub 用美國西岸的日期計算每一天。 */
const today = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Los_Angeles'}).format(Date.now());
/** 沒有記到用途的查詢（記帳功能上線以前、逾時但已扣款），依介面判斷。 */
const GUESS = {fetch_user_collections: 'lists', fetch_collection_videos: 'lists', fetch_user_videos: 'videos', fetch_video_detail: 'single', fetch_channel_id_to_username: 'single', fetch_video_share_url: 'share'};

/** 付費查詢的身分。kind：add 加入帳號、lists 讀合集、videos 讀影片清單、check 檢查新影片、paste 貼連結、share 取得視頻號連結、refetch 重新取得存不了的影片。 */
export const payer = (env, key, kind, sourceId = '') => ({
  key,
  // 記帳失敗不能影響同步，之後會由官方次數補上。
  paid: endpoint => withDb(env, db => db.prepare(`
    INSERT INTO downloadstarry_tikhub_usage (day, endpoint, kind, sourceId, count) VALUES (?, ?, ?, ?, 1)
    ON CONFLICT(day, endpoint, kind, sourceId) DO UPDATE SET count = count + 1
  `).bind(today(), endpoint, kind, sourceId).run()).catch(error => console.error('usage not recorded', error)),
});

/** 官方次數比我們記的多，差額存成 kind = ''；每次重算，所以不會重複累加。 */
export async function reconcile(env, key) {
  const official = await todayUsage(key);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(official.day) ? official.day : today(), counts = Object.entries(official.counts);
  if (counts.length) {
    await withDb(env, db => db.batch(counts.map(([endpoint, count]) => db.prepare(`
      INSERT INTO downloadstarry_tikhub_usage (day, endpoint, kind, sourceId, count)
      SELECT ?1, ?2, '', '', MAX(0, ?3 - COALESCE(SUM(count), 0)) FROM downloadstarry_tikhub_usage WHERE day = ?1 AND endpoint = ?2 AND kind != ''
      ON CONFLICT(day, endpoint, kind, sourceId) DO UPDATE SET count = excluded.count
    `).bind(day, endpoint, count))));
  }
  return {day, usd: official.usd};
}

export async function readUsage(env) {
  const key = await env.PLATFORMS.tikhubKey();
  // 官方查詢不收費；暫時查不到時仍顯示自己記的。
  const official = key ? await reconcile(env, key).catch(error => { console.error('usage not reconciled', error); return null; }) : null;
  const {results} = await withDb(env, db => db.prepare(`
    SELECT u.day, u.endpoint, u.kind, u.count, u.sourceId, s.name FROM downloadstarry_tikhub_usage u
    LEFT JOIN downloadstarry_sync_sources s ON s.id = u.sourceId WHERE u.count > 0 ORDER BY u.day DESC, u.count DESC LIMIT 5000
  `).all());
  // 同一天、同一個用途、同一個帳號合併成一列。
  const rows = new Map();
  for (const row of results) {
    const known = row.kind || GUESS[row.endpoint], kind = known || 'other', account = row.name || (row.sourceId ? '已移除的帳號' : '');
    const id = [row.day, kind, account].join('|'), merged = rows.get(id) || {day: row.day, kind, account, count: 0, usd: null};
    merged.count += row.count;
    // 不是視頻號的查詢來自同一把金鑰的其他用途，價格各不相同，不猜。
    if (known || !row.endpoint.startsWith('/')) merged.usd = Math.round(((merged.usd || 0) + row.count * PRICE) * 100) / 100;
    rows.set(id, merged);
  }
  return json({price: PRICE, today: official || {day: today(), usd: null}, rows: [...rows.values()]});
}

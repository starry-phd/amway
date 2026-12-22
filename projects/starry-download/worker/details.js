/** 視頻號的完整欄位：擁有者每次解析都存一份，同一支影片保留最新的數字。 */
import {withDb} from './db.js';
import {json, text, webUrl} from './http.js';

const LIMIT = 2000;

export async function saveDetails(env, owner, url, info) {
  if (info?.platform !== 'WeChat' || !info.fields?.length) return;
  const link = webUrl(url).split(/[?#]/)[0];
  // 電腦擷取的影片沒有固定網址，存了也認不出是哪一支。
  if (!link.startsWith('https://weixin.qq.com/sph/')) return;
  const now = Date.now();
  await withDb(env, db => db.prepare(`
    INSERT INTO downloadstarry_video_details (userId, url, title, publishedAt, data, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(userId, url) DO UPDATE SET title = excluded.title, publishedAt = excluded.publishedAt, data = excluded.data, updatedAt = excluded.updatedAt
  `).bind(owner.id, link, text(info.title, 500), text(info.published_at, 40), JSON.stringify(info.fields), now, now).run());
}

export async function listDetails(env, owner) {
  const {results} = await withDb(env, db => db.prepare(`
    SELECT url, title, publishedAt, data, createdAt, updatedAt FROM downloadstarry_video_details
    WHERE userId = ? ORDER BY updatedAt DESC LIMIT ${LIMIT}
  `).bind(owner.id).all());
  return json({videos: results.map(({data, ...row}) => ({...row, fields: JSON.parse(data)}))});
}

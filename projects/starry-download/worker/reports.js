/** 「這個連結抓不到」回報，以及擁有者的處理清單。 */
import {withDb} from './db.js';
import {HttpError, json, readJson, sha256, text, webUrl} from './http.js';
import {notify} from './push.js';
import {OWNER_EMAIL} from './session.js';

const WINDOW = 10 * 60 * 1000;
const WINDOW_LIMIT = 6;
const STATUSES = ['new', 'in_progress', 'resolved'];

async function limitRate(request, env, member) {
  const now = Date.now();
  const windowStart = now - (now % WINDOW);
  const reporter = await sha256(member ? `member:${member.id}` : `guest:${request.headers.get('CF-Connecting-IP') || 'unknown'}`);
  const [row] = await withDb(env, db => db.batch([
    db.prepare(`
      INSERT INTO downloadstarry_report_rate (reporterKey, windowStart, count) VALUES (?, ?, 1)
      ON CONFLICT(reporterKey, windowStart) DO UPDATE SET count = count + 1 RETURNING count
    `).bind(reporter, windowStart),
    db.prepare('DELETE FROM downloadstarry_report_rate WHERE windowStart < ?').bind(windowStart - WINDOW * 6),
  ]));
  if (row.results[0].count > WINDOW_LIMIT) throw new HttpError(429, '回報次數太頻繁，請稍後再試');
}

export async function createReport(request, env, ctx, member) {
  const body = await readJson(request);
  const url = webUrl(body.url);
  const note = text(body.note, 2000);
  if (!url) throw new HttpError(400, '請填寫抓不到的網址');
  await limitRate(request, env, member);
  const id = crypto.randomUUID();
  const now = Date.now();
  await withDb(env, db => db.prepare(`
    INSERT INTO downloadstarry_reports (id, userId, source, url, reportedAt, note, status, createdAt, updatedAt)
    VALUES (?, ?, 'manual', ?, ?, ?, 'new', ?, ?)
  `).bind(id, member?.id || '', url, new Date(now).toISOString(), note, now, now).run());

  const summary = [`網址：${url}`, note && `說明：${note}`, `回報者：${member ? member.name : '訪客'}`].filter(Boolean).join('\n');
  ctx.waitUntil(Promise.allSettled([
    notify(env, 'LOWER(u.primaryEmail) = ?', OWNER_EMAIL, {title: '繁星捕手｜新的回報', body: summary.slice(0, 700), url: '/?reports=1'}),
    env.REPORT_EMAIL?.send({
      to: OWNER_EMAIL, from: 'notifications@starry.phd', subject: `[繁星捕手] 無法下載回報 ${id.slice(0, 8)}`,
      text: `${summary}\n\n處理：https://download.starry.phd/?reports=1`,
    }).catch(error => console.error('report email failed', error?.code || error?.message)),
  ]));
  return json({ok: true, id});
}

export async function listReports(env) {
  const {results} = await withDb(env, db => db.prepare(`
    SELECT r.id, r.url, r.note, r.status, r.createdAt, COALESCE(p.name, u.primaryEmail, '訪客') AS reporter
    FROM downloadstarry_reports r LEFT JOIN users u ON u.id = r.userId LEFT JOIN profiles p ON p.userId = r.userId
    ORDER BY CASE r.status WHEN 'new' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, r.createdAt DESC LIMIT 200
  `).all());
  return json({reports: results});
}

export async function updateReport(request, env, ctx, owner, id) {
  const {status} = await readJson(request);
  if (!STATUSES.includes(status)) throw new HttpError(400, '無效的處理狀態');
  const now = Date.now();
  const resolved = status === 'resolved';
  const [before] = await withDb(env, db => db.batch([
    db.prepare('SELECT userId, url, status FROM downloadstarry_reports WHERE id = ?').bind(id),
    db.prepare('UPDATE downloadstarry_reports SET status = ?, updatedAt = ?, resolvedBy = ?, resolvedAt = ? WHERE id = ?')
      .bind(status, now, resolved ? owner.id : null, resolved ? now : null, id),
  ]));
  const report = before.results[0];
  if (!report) throw new HttpError(404, '找不到這筆回報');
  if (resolved && report.status !== 'resolved' && report.userId) {
    ctx.waitUntil(notify(env, 's.userId = ?', report.userId, {
      title: '繁星捕手｜修好了！', body: `你回報的連結可以再試一次：\n${report.url}`, url: `/?url=${encodeURIComponent(report.url)}`,
    }));
  }
  return json({ok: true, status});
}

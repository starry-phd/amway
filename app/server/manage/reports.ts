import type { Backup, Overview, Report, ReportName } from '../../shared/manage';
import { DAY, normalizeDate, taiwanDay } from '../../shared/time';
import { APP_ID, type Env } from '../core/env';
import { people } from '../core/members';
import { parseJson } from '../core/tracks';
import type { Viewer } from '../core/viewer';
import { memberRows } from './members';

const hours = (seconds: unknown) => Math.round((Number(seconds) || 0) / 360) / 10;

/** 備份程式（server/backup.ts）每 15 分鐘寫一次狀態；還沒跑過就是 null。 */
async function backupStatus(env: Env): Promise<Backup | null> {
  const { left = 0, full = false, at = 0 } = parseJson<Partial<Backup>>(await env.DB.prepare("SELECT value FROM app_config WHERE key='backup'").first('value'), {});
  return at ? { left, full, at } : null;
}

export async function overview(env: Env, viewer: Viewer): Promise<Overview> {
  const week = Date.now() - 7 * DAY;
  const [[members, listened, tracks, comments, transcripts], pending, backup] = await Promise.all([
    env.DB.batch([
      env.DB.prepare("SELECT COUNT(*) AS n,SUM(COALESCE(registerDate,'')>=?) AS fresh FROM users WHERE COALESCE(isBlocked,0)=0").bind(taiwanDay(Date.now() - 30 * DAY)),
      // 從會員去找他的收聽紀錄：只讀到這一週的幾列，不必讀完整張收聽表
      env.DB.prepare(`SELECT SUM(EXISTS(SELECT 1 FROM listens WHERE listener=u.id AND lastAt>=?1)) AS active,SUM((SELECT SUM(seconds) FROM listen_days WHERE listener=u.id AND day>?2)) AS seconds
        FROM users u WHERE COALESCE(u.isBlocked,0)=0`).bind(week, taiwanDay(week)),
      env.DB.prepare('SELECT COUNT(*) AS n,SUM(durationSeconds) AS seconds FROM tracks'),
      env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE createdAt>=?').bind(week),
      env.DB.prepare("SELECT /* 整表：一場錄音一列，只有後台總覽會看 */ SUM(status='ready') AS ready,SUM(status IN ('pending','queued','processing')) AS working,SUM(status='failed') AS failed,SUM(status='waiting') AS waiting FROM transcript_index")
    ]).then((results: any[]) => results.map(result => result.results[0])),
    env.STARRY_ID_DB.prepare(`SELECT l.sourceUserId AS id FROM legacy_links l JOIN profiles p ON p.userId=l.userId JOIN users u ON u.id=l.userId WHERE l.sourceApp='${APP_ID}' AND u.status='active' AND COALESCE(p.rankApproved,0)=0`).all(),
    viewer.role === 'owner' ? backupStatus(env) : undefined
  ]);
  const waiting = await env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE COALESCE(isBlocked,0)=0 AND id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(pending.results.map((row: any) => row.id))).first('n');
  return {
    members: members.n, active: listened.active || 0, newcomers: members.fresh || 0, pendingRanks: Number(waiting), tracks: tracks.n, hours: Math.round((tracks.seconds || 0) / 3600),
    weekHours: hours(listened.seconds), weekComments: comments.n, transcripts: { ready: transcripts.ready || 0, working: transcripts.working || 0, failed: transcripts.failed || 0, waiting: transcripts.waiting || 0 }, backup
  };
}

/**
 * 一場錄音的會員收聽成效：[聽過, 聽完, 秒數]。只算會員；訪客沒有名字，也分不出是不是同一個人。
 * 寫成依錄音查的子查詢，每場只讀自己的收聽紀錄，整份報表加起來剛好讀一遍。
 */
const LISTENING = `(SELECT json_array(COUNT(*),COALESCE(SUM(completedAt IS NOT NULL),0),COALESCE(SUM(heard),0)) FROM listens l WHERE l.trackId=t.id AND EXISTS(SELECT 1 FROM users WHERE id=l.listener))`;

/** 會一直變多的紀錄一次給 100 筆；next 帶回來就是接著往前的下一頁。 */
const PAGE = 100;
async function page(env: Env, sql: (after: string) => string, before?: string) {
  const [at, row] = (before || `${Number.MAX_SAFE_INTEGER}.0`).split('.').map(Number);
  const { results } = await env.DB.prepare(sql('(x.createdAt,x.rowid)<(?1,?2)')).bind(at || 0, row || 0).all();
  const rows = results.slice(0, PAGE);
  return { rows, next: results.length > PAGE ? `${rows.at(-1).createdAt}.${rows.at(-1).position}` : '' };
}

const reports: Record<ReportName, (env: Env, before?: string) => Promise<Report>> = {
  async tracks(env) {
    const { results } = await env.DB.prepare(`SELECT t.*,${LISTENING} AS listening,
        (SELECT COUNT(*) FROM track_likes WHERE trackId=t.id) AS likeCount,(SELECT COUNT(*) FROM track_favorites WHERE trackId=t.id) AS favoriteTotal,(SELECT COUNT(*) FROM comments WHERE trackId=t.id) AS commentTotal,
        (SELECT COUNT(*) FROM share_events WHERE trackId=t.id) AS shares,(SELECT COUNT(*) FROM sticker_unlocks WHERE trackId=t.id) AS unlocks,
        (SELECT json_array(ROUND(AVG(score),1),COUNT(*)) FROM track_ratings WHERE trackId=t.id) AS ratings
      FROM tracks t ORDER BY t.playCount DESC`).all();
    return {
      columns: ['標題', '講師', '分類', '上架日期', '長度（分）', '瀏覽權限', '解鎖電池', '播放次數', '聽過的會員', '聽完的會員', '聽完比例（%）', '收聽時數', '評分', '評分人數', '讚', '收藏', '心得', '分享', '解鎖人數'],
      rows: results.map((row: any) => {
        const [listeners, finished, heard] = JSON.parse(row.listening);
        const [average, raters] = JSON.parse(row.ratings);
        return [
          row.title, row.speaker, parseJson<string[]>(row.categories, []).join('、'), normalizeDate(row.createdAt), Math.round((row.durationSeconds || 0) / 60), row.requiredRank || '無', row.stickerUnlockCost || 0, row.playCount || 0,
          listeners, finished, listeners ? Math.round(finished / listeners * 100) : 0, hours(heard), average || '', raters, row.likeCount, row.favoriteTotal, row.commentTotal, row.shares, row.unlocks
        ];
      })
    };
  },

  async members(env) {
    const [members, { results }] = await Promise.all([
      memberRows(env, true),
      env.DB.prepare(`SELECT u.id,COUNT(l.trackId) AS listened,COALESCE(SUM(l.heard),0) AS heard,(SELECT COUNT(*) FROM listen_days WHERE listener=u.id) AS days,(SELECT COUNT(*) FROM comments WHERE authorId=u.id) AS comments,
        (SELECT COUNT(*) FROM track_ratings WHERE actor=u.id) AS ratings,(SELECT COUNT(*) FROM share_events WHERE userId=u.id) AS shares FROM users u LEFT JOIN listens l ON l.listener=u.id GROUP BY u.id`).all()
    ]);
    const learning = new Map<string, any>(results.map((row: any) => [row.id, row]));
    return {
      columns: ['姓名', '獎銜', '直銷商中心', '加入日期', '最近收聽', '聽過', '聽完', '收聽時數', '有聽的天數', '心得', '評分', '分享', '電池'],
      rows: members.map(member => {
        const row = learning.get(member.person.id) || {};
        return [member.person.name, member.person.rank, member.center, member.joined, member.lastActive, row.listened || 0, member.finished, hours(row.heard), row.days || 0, row.comments || 0, row.ratings || 0, row.shares || 0, member.batteries];
      }).sort((a, b) => Number(b[7]) - Number(a[7]))
    };
  },

  async comments(env, before) {
    const { rows, next } = await page(env, after => `SELECT x.id,x.authorId,x.authorName,x.content,x.createdAt,x.rowid AS position,t.title,t.speaker,(SELECT COUNT(*) FROM comment_likes WHERE commentId=x.id) AS likeCount
      FROM comments x LEFT JOIN tracks t ON t.id=x.trackId WHERE ${after} ORDER BY x.createdAt DESC,x.rowid DESC LIMIT ${PAGE + 1}`, before);
    const names = await people(env, rows.map((row: any) => row.authorId));
    return {
      columns: ['日期', '姓名', '身分', '錄音', '講師', '內容', '讚'], next,
      rows: rows.map((row: any) => [normalizeDate(row.createdAt), names.get(row.authorId)?.name || row.authorName, row.id.startsWith('qa-') ? 'AI 回答' : row.authorId ? '會員' : '訪客', row.title || '', row.speaker || '', row.content, row.likeCount])
    };
  },

  async keywords(env) {
    const { results } = await env.DB.prepare(`SELECT t.keywords,t.speaker,t.playCount,${LISTENING} AS listening FROM tracks t`).all();
    const totals = new Map<string, { tracks: number; plays: number; finished: number; speakers: Set<string> }>();
    for (const row of results as any[]) for (const name of new Set(parseJson<string[]>(row.keywords, []))) {
      const total = totals.get(name) || { tracks: 0, plays: 0, finished: 0, speakers: new Set<string>() };
      totals.set(name, { tracks: total.tracks + 1, plays: total.plays + (row.playCount || 0), finished: total.finished + JSON.parse(row.listening)[1], speakers: total.speakers.add(row.speaker) });
    }
    return {
      columns: ['關鍵字', '錄音', '播放次數', '聽完人次', '講師'],
      rows: [...totals].sort(([, a], [, b]) => b.tracks - a.tracks || b.plays - a.plays).map(([name, total]) => [name, total.tracks, total.plays, total.finished, [...total.speakers].filter(Boolean).join('、')])
    };
  },

  async shares(env, before) {
    const { rows, next } = await page(env, after => `SELECT x.userId,x.createdAt,x.rowid AS position,t.title,t.speaker FROM share_events x LEFT JOIN tracks t ON t.id=x.trackId WHERE ${after} ORDER BY x.createdAt DESC,x.rowid DESC LIMIT ${PAGE + 1}`, before);
    const names = await people(env, rows.map((row: any) => row.userId));
    return { columns: ['日期', '會員', '錄音', '講師'], next, rows: rows.map((row: any) => [normalizeDate(row.createdAt), names.get(row.userId)?.name || '已離開的會員', row.title || '', row.speaker || '']) };
  }
};
export const report = (env: Env, name: ReportName, before?: string) => reports[name](env, before);

/** 會員名冊：匯出目前篩選出來的人。 */
export async function memberExport(env: Env, ids: string[]): Promise<Report> {
  const wanted = new Set(ids);
  return {
    columns: ['姓名', 'Email', '直銷商編號', '手機', '居住地', '直銷商中心', '獎銜', '審核狀態', '推薦人', '上手白金', '上手鑽石', '命數', '加入日期', '最近收聽', '聽完場數', '電池', '身分', '狀態'],
    rows: (await memberRows(env, true)).filter(({ person }) => wanted.has(person.id)).map(row => [
      row.person.name, row.email, row.amwayId, row.phone, row.residence, row.center, row.rankApproved ? row.person.rank : row.claimedRank, row.rankApproved ? '已核定' : '待審核', row.sponsor, row.platinumUpline, row.diamondUpline,
      row.lifeNumber || '', row.joined, row.lastActive, row.finished, row.batteries, { owner: '超級管理員', auditor: '獎銜審核員', member: row.canUpload ? '上傳者' : '會員' }[row.role], row.blocked ? '已停用' : ''
    ])
  };
}

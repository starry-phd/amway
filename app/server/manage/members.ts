import { toBatteries } from '../../shared/battery';
import { EDITABLE_FIELDS, type EditableField, type MemberChange, type MemberDetail, type MemberRow, type Removal } from '../../shared/manage';
import { numerology, parseBirthday } from '../../shared/numerology';
import { normalizeDate } from '../../shared/time';
import { APP_ID, type Env } from '../core/env';
import { HttpError, notFound } from '../core/http';
import { avatarColumn, avatarUrl, centralIdOf } from '../core/members';
import { notify } from '../core/notify';
import { missingFields, RELATIONS } from '../core/profile';
import { roleOf, type Viewer } from '../core/viewer';
import { audit } from '../members/audit';
import { logAdmin } from './log';
import { setRank } from './ranks';
import { realEmail } from '../../shared/logins';
import { tablesWith } from './tables';

// ── 名單 ────────────────────────────────────────────────────────────────────

const USERS = `SELECT u.id,u.name,u.email,u.role,u.isAdminUser,u.canUpload,u.isContributor,u.canEditTranscripts,u.isBlocked,u.registerDate,u.lastActive,
  (SELECT MAX(lastAt) FROM listens WHERE listener=u.id) AS lastSeen,(SELECT COUNT(*) FROM listens WHERE listener=u.id AND completedAt IS NOT NULL) AS finished FROM users u`;
// 舊頭像是整張圖存在欄位裡，只取標記，名單才不會有好幾 MB
const PROFILES = `SELECT l.sourceUserId AS id,p.name,p.rank,p.approvedRank,p.rankApproved,p.amwayId,p.phone,p.residence,p.center,p.joinReason,p.stayReason,p.birthday,p.motto,p.updatedAt,
    ${avatarColumn('p')} AS avatar,COALESCE(b.balanceUnits,0) AS units,
    (SELECT json_group_object(r.relationType,COALESCE(NULLIF(rp.name,''),r.legacyLabel,'')) FROM member_relationships r LEFT JOIN profiles rp ON rp.userId=r.relatedUserId WHERE r.userId=p.userId) AS relations
  FROM legacy_links l JOIN profiles p ON p.userId=l.userId LEFT JOIN battery_accounts b ON b.userId=p.userId WHERE l.sourceApp='${APP_ID}'`;

/** full 是 false 時（審核員）只給審核需要的欄位，不含 Email、電話、編號與生日。 */
function toRow(user: any, profile: any, full: boolean): MemberRow {
  const relations = JSON.parse(profile.relations || '{}');
  const mine = (value: unknown) => full ? String(value || '') : '';
  return {
    person: {
      id: user.id, name: profile.name || user.name || '會員', avatar: avatarUrl(user.id, profile.avatar, profile.updatedAt),
      rank: profile.rankApproved ? profile.approvedRank || profile.rank || '無' : '無'
    },
    claimedRank: profile.rank || '無', rankApproved: Boolean(profile.rankApproved), role: roleOf(user), canUpload: Boolean(user.canUpload || user.isContributor), canEditTranscripts: Boolean(user.canEditTranscripts), blocked: Boolean(user.isBlocked),
    center: profile.center || '', joined: normalizeDate(user.registerDate), lastActive: normalizeDate(user.lastSeen || user.lastActive), finished: user.finished,
    email: mine(realEmail(user.email)), phone: mine(profile.phone), amwayId: mine(profile.amwayId), residence: mine(profile.residence),
    sponsor: mine(relations[RELATIONS.sponsor]), platinumUpline: mine(relations[RELATIONS.platinumUpline]), diamondUpline: mine(relations[RELATIONS.diamondUpline]),
    lifeNumber: full ? numerology(profile.birthday)?.lifeNumber || 0 : 0, batteries: full ? toBatteries(profile.units || 0) : 0
  };
}

export async function memberRows(env: Env, full: boolean): Promise<MemberRow[]> {
  const [{ results: users }, { results: profiles }] = await Promise.all([env.DB.prepare(USERS).all(), env.STARRY_ID_DB.prepare(PROFILES).all()]);
  const byId = new Map(profiles.map((profile: any) => [profile.id, profile]));
  return users.map((user: any) => toRow(user, byId.get(user.id) || {}, full)).sort((a: MemberRow, b: MemberRow) => a.person.name.localeCompare(b.person.name, 'zh-Hant'));
}

export async function memberDetail(env: Env, id: string): Promise<MemberDetail> {
  const centralId = await centralIdOf(env, id);
  const central = env.STARRY_ID_DB;
  const [user, [profiles, totals, lines, history]] = await Promise.all([
    env.DB.prepare(`${USERS} WHERE u.id=?`).bind(id).first(),
    central.batch([
      central.prepare(`${PROFILES} AND l.sourceUserId=?`).bind(id),
      central.prepare('SELECT COALESCE(SUM(MAX(deltaUnits,0)),0) AS earned,-COALESCE(SUM(MIN(deltaUnits,0)),0) AS spent FROM battery_transactions WHERE userId=?').bind(centralId),
      central.prepare('SELECT id,createdAt,description,deltaUnits FROM battery_transactions WHERE userId=? ORDER BY createdAt DESC LIMIT 10').bind(centralId),
      central.prepare("SELECT fieldName,oldValue,newValue,createdAt FROM profile_audit_logs WHERE userId=? AND fieldName<>'avatar' ORDER BY createdAt DESC LIMIT 20").bind(centralId)
    ])
  ]);
  const profile = profiles.results[0] || {};
  const row = toRow(user, profile, true);
  return {
    ...row, birthday: parseBirthday(profile.birthday) || '', joinReason: profile.joinReason || '', stayReason: profile.stayReason || '', motto: profile.motto || '',
    missing: missingFields({ ...profile, sponsor: row.sponsor, platinumUpline: row.platinumUpline, diamondUpline: row.diamondUpline }),
    earned: toBatteries(totals.results[0].earned), spent: toBatteries(totals.results[0].spent),
    battery: lines.results.map((line: any) => ({ id: line.id, at: line.createdAt, title: line.description, amount: toBatteries(line.deltaUnits) })),
    history: history.results.map((item: any) => ({ at: item.createdAt, field: item.fieldName, before: item.oldValue || '', after: item.newValue || '' }))
  };
}

// ── 修改 ────────────────────────────────────────────────────────────────────

/** 寫在同一句 UPDATE 裡檢查，兩個人同時操作也不會把最後一位超級管理員弄丟。 */
const NOT_LAST_OWNER = "(role<>'超級管理員' OR (SELECT COUNT(*) FROM users WHERE role='超級管理員' AND COALESCE(isBlocked,0)=0)>1)";

export async function changeMember(env: Env, viewer: Viewer, id: string, change: MemberChange) {
  const user = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(id).first();
  if (!user) throw notFound('這位會員');
  const centralId = await centralIdOf(env, id);
  if (change.role || change.blocked !== undefined || change.canUpload !== undefined) await changeAccount(env, viewer, user, centralId, change);
  if (change.canEditTranscripts !== undefined && change.canEditTranscripts !== Boolean(user.canEditTranscripts)) await changeTranscriber(env, viewer, user, centralId, change.canEditTranscripts);
  if (change.profile) await changeProfile(env, viewer, centralId, change.profile);
  if (change.rank) await setRank(env, viewer, id, change.rank);
}

async function changeAccount(env: Env, viewer: Viewer, user: any, centralId: string, { role, canUpload, blocked }: MemberChange) {
  if (user.id === viewer.id && (role || blocked)) throw new HttpError(409, '不能停用自己或改自己的角色');
  // 站內和中央的欄位名稱相同，只有停用的寫法不一樣
  const shared = {
    ...(role && { role: role === 'auditor' ? '獎銜審核員' : '繁星家人', isAdminUser: role === 'auditor' }),
    ...(canUpload !== undefined && { canUpload, isContributor: canUpload })
  };
  const set = (columns: object) => Object.keys(columns).map(key => `${key}=?`).join(',');
  const local = { ...shared, ...(blocked !== undefined && { isBlocked: blocked }) };
  const saved = await env.DB.prepare(`UPDATE users SET ${set(local)} WHERE id=? ${role || blocked ? `AND ${NOT_LAST_OWNER}` : ''}`).bind(...Object.values(local), user.id).run();
  if (!saved.meta.changes) throw new HttpError(409, '這是最後一位超級管理員，不能降級或停用', 'LAST_OWNER');
  if (blocked) await env.DB.prepare('DELETE FROM auth_sessions WHERE userId=?').bind(user.id).run();
  const central = { ...shared, ...(blocked !== undefined && { status: blocked ? 'blocked' : 'active' }), updatedAt: Date.now() };
  await env.STARRY_ID_DB.prepare(`UPDATE app_memberships SET ${set(central)} WHERE userId=? AND appId='${APP_ID}'`).bind(...Object.values(central), centralId).run();
  const name = await nameOf(env, user, centralId);
  await logAdmin(env, viewer, [
    role && (role === 'auditor' ? '設為獎銜審核員' : '改為一般會員'), canUpload !== undefined && (canUpload ? '開放上傳錄音' : '關閉上傳錄音'), blocked !== undefined && (blocked ? '停用會員' : '恢復會員')
  ].filter(Boolean).join('、'), name);
}

const nameOf = async (env: Env, user: any, centralId: string) => await env.STARRY_ID_DB.prepare('SELECT name FROM profiles WHERE userId=?').bind(centralId).first('name') || user.name;

/** 指定誰可以一起看和修改逐字稿。開放時通知本人，不然他不會知道錄音頁多了一塊。 */
async function changeTranscriber(env: Env, viewer: Viewer, user: any, centralId: string, on: boolean) {
  await env.DB.prepare('UPDATE users SET canEditTranscripts=? WHERE id=?').bind(on ? 1 : 0, user.id).run();
  await logAdmin(env, viewer, on ? '開放一起修改逐字稿' : '關閉一起修改逐字稿', await nameOf(env, user, centralId));
  if (on) await notify(env, { userId: user.id, type: 'transcriber', title: '邀請你一起修改逐字稿', message: '打開任何一場你聽得到的錄音，下面會多一塊「逐字稿」。點「修正錯字」，再點寫錯的那一句就能改。', link: '/' });
}

async function changeProfile(env: Env, viewer: Viewer, centralId: string, input: Partial<Record<EditableField, string>>) {
  const db = env.STARRY_ID_DB;
  const before = await db.prepare('SELECT * FROM profiles WHERE userId=?').bind(centralId).first();
  const changes = (Object.entries(input) as [EditableField, string][]).filter(([key, value]) => String(before[key] || '') !== value);
  if (!changes.length) return;
  const dealerId = changes.find(([key]) => key === 'amwayId')?.[1];
  if (dealerId !== undefined) {
    // 夫妻共同經營的兩個人用同一個編號，只改一邊會對不起來
    if (await db.prepare('SELECT 1 AS ok FROM spouse_slots WHERE userId=?').bind(centralId).first()) throw new HttpError(409, '這位會員和另一半共同經營，請先由本人解除，再改編號');
    const other = dealerId && await db.prepare("SELECT p.name FROM profiles p JOIN users u ON u.id=p.userId WHERE p.amwayId=? AND p.userId<>? AND u.status='active'").bind(dealerId, centralId).first('name');
    if (other) throw new HttpError(409, `「${other}」已經在用這個直銷商編號`);
  }
  const columns: Record<string, unknown> = Object.fromEntries(changes);
  if ('birthday' in columns) {
    const result = numerology(input.birthday);
    Object.assign(columns, { zodiac: result?.zodiac ?? '', talentNumber: result?.talentNumber ?? null, lifeNumber: result?.lifeNumber ?? null });
  }
  await db.batch([
    db.prepare(`UPDATE profiles SET ${Object.keys(columns).map(key => `${key}=?`).join(',')},updatedAt=? WHERE userId=?`).bind(...Object.values(columns), Date.now(), centralId),
    ...changes.map(([key, value]) => audit(env, centralId, viewer.centralId, key, before[key], value))
  ]);
  await logAdmin(env, viewer, '修改會員資料', before.name, changes.map(([key]) => EDITABLE_FIELDS[key]).join('、'));
}

/** 一次設定多位會員的中心或上傳權限。 */
export async function changeMembers(env: Env, viewer: Viewer, ids: string[], { center, canUpload }: { center?: string; canUpload?: boolean }): Promise<number> {
  const list = JSON.stringify(ids);
  const db = env.STARRY_ID_DB;
  const { results } = await db.prepare(`SELECT l.userId,p.name,p.center FROM legacy_links l JOIN profiles p ON p.userId=l.userId WHERE l.sourceApp='${APP_ID}' AND l.sourceUserId IN (SELECT value FROM json_each(?))`).bind(list).all();
  const central = JSON.stringify(results.map((row: any) => row.userId));
  const now = Date.now();
  if (center !== undefined) await db.batch([
    ...results.filter((row: any) => (row.center || '') !== center).map((row: any) => audit(env, row.userId, viewer.centralId, 'center', row.center, center)),
    db.prepare('UPDATE profiles SET center=?,updatedAt=? WHERE userId IN (SELECT value FROM json_each(?))').bind(center, now, central)
  ]);
  if (canUpload !== undefined) {
    await env.DB.prepare('UPDATE users SET canUpload=?1,isContributor=?1 WHERE id IN (SELECT value FROM json_each(?2))').bind(canUpload, list).run();
    await db.prepare(`UPDATE app_memberships SET canUpload=?1,isContributor=?1,updatedAt=?2 WHERE appId='${APP_ID}' AND userId IN (SELECT value FROM json_each(?3))`).bind(canUpload, now, central).run();
  }
  const done = [center !== undefined && `中心改成「${center || '未填'}」`, canUpload !== undefined && (canUpload ? '開放上傳錄音' : '關閉上傳錄音')].filter(Boolean).join('、');
  await logAdmin(env, viewer, '批次修改會員', `${results.length} 位：${results.map((row: any) => row.name).join('、')}`, done);
  return results.length;
}

// ── 刪除 ────────────────────────────────────────────────────────────────────

/** 記著會員代碼的欄位名稱；有這些欄位的資料表都要清。 */
export const MEMBER_COLUMNS = ['userId', 'memberId', 'listener', 'actor', 'ownerId'];
/** 這幾張表的內容是大家共用的，只改成匿名或換人管理。 */
const SHARED_TABLES = ['transcript_corrections', 'transcript_correction_events', 'audio_uploads'];
const GONE = '已離開的會員';
/** 有幾張表沒有依會員查的索引。刪除會員很少用，為它多建索引，平常每次寫入反而都要多付費。 */
const ONCE = '/* 整表：刪除會員時才跑一次 */';

export async function removalPreview(env: Env, id: string): Promise<Removal> {
  if (!await env.DB.prepare('SELECT 1 AS ok FROM users WHERE id=?').bind(id).first()) throw notFound('這位會員');
  const results = await env.DB.batch(['listens WHERE listener=?', 'track_likes WHERE actor=?', 'track_favorites WHERE userId=?', 'track_ratings WHERE actor=?', 'member_notifications WHERE userId=?',
    'sticker_unlocks WHERE userId=?', 'comments WHERE authorId=?', 'tracks WHERE uploaderId=?'].map(source => env.DB.prepare(`SELECT COUNT(*) AS n FROM ${source}`).bind(id)));
  const [listens, likes, favorites, ratings, notices, unlocks, comments, tracks] = results.map((result: any) => Number(result.results[0].n));
  return {
    deletes: [{ label: '收聽紀錄', count: listens }, { label: '按讚、收藏、評分', count: likes + favorites + ratings }, { label: '通知', count: notices }, { label: '用電池解鎖的錄音', count: unlocks }],
    keeps: [{ label: '寫過的心得（改成匿名）', count: comments }, { label: '上傳的錄音（改由你管理）', count: tracks }]
  };
}

export async function removeMember(env: Env, viewer: Viewer, id: string) {
  const user = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(id).first();
  if (!user) throw notFound('這位會員');
  if (roleOf(user) === 'owner') throw new HttpError(409, '超級管理員不能刪除，請先把他改成一般會員', 'LAST_OWNER');
  const centralId = await centralIdOf(env, id);
  const name = await env.STARRY_ID_DB.prepare('SELECT name FROM profiles WHERE userId=?').bind(centralId).first('name') || user.name;
  const email = String(user.email || '').trim().toLowerCase();
  const identities = JSON.stringify([id, email].filter(Boolean));
  const db = env.DB;
  const personal = (await Promise.all(MEMBER_COLUMNS.map(async column => (await tablesWith(env, column)).map(table => ({ table, column }))))).flat().filter(({ table }) => !SHARED_TABLES.includes(table));

  // 會員資料與電池帳本是所有繁星 App 共用的，所以留著；只拿掉在回聲的權限並解除對應，之後重新加入會是全新的開始；刪除前就被停用的，會籍維持停用。
  // 先處理中央再刪站內：中途斷線時會員還在名單上，再按一次就能做完。
  await env.STARRY_ID_DB.batch([
    env.STARRY_ID_DB.prepare(`UPDATE app_memberships SET role='',isAdminUser=0,isContributor=0,canUpload=0,updatedAt=? WHERE userId=? AND appId='${APP_ID}'`).bind(Date.now(), centralId),
    env.STARRY_ID_DB.prepare(`DELETE FROM legacy_links WHERE sourceApp='${APP_ID}' AND sourceUserId=?`).bind(id)
  ]);
  await db.batch([
    ...personal.map(({ table, column }) => db.prepare(`DELETE FROM "${table}" WHERE ${column}=? ${ONCE}`).bind(id)),
    db.prepare(`DELETE FROM playback_memories WHERE LOWER(userIdentifier) IN (SELECT value FROM json_each(?)) ${ONCE}`).bind(identities),
    db.prepare('DELETE FROM organization_groups WHERE id NOT IN (SELECT groupId FROM organization_members) AND id NOT IN (SELECT groupId FROM upline_bindings)'),
    db.prepare('UPDATE comments SET replyToAuthor=? WHERE replyToId IN (SELECT id FROM comments WHERE authorId=?)').bind(GONE, id),
    db.prepare("UPDATE comments SET authorName=?,authorAvatar='',authorEmail=NULL,authorBadge=CASE WHEN authorBadge='AI_QUESTION' THEN authorBadge ELSE '' END,deviceId=NULL,authorId=NULL WHERE authorId=?").bind(GONE, id),
    db.prepare("UPDATE transcript_corrections SET userId='' WHERE userId=?").bind(id),
    db.prepare("UPDATE transcript_correction_events SET userId='',userName=? WHERE userId=?").bind(GONE, id),
    db.prepare('UPDATE audio_uploads SET userId=? WHERE userId=?').bind(viewer.id, id),
    db.prepare('UPDATE tracks SET uploaderId=?,uploaderEmail=? WHERE uploaderId=?').bind(viewer.id, viewer.email, id),
    // 舊版把按讚、收藏的人存在這幾欄（新版已經不用），裡面有 Email
    ...[['tracks', 'likedBy'], ['tracks', 'favoritedBy'], ['comments', 'likedBy']].map(([table, column]) =>
      db.prepare(`UPDATE ${table} SET ${column}=(SELECT json_group_array(value) FROM json_each(${column}) WHERE LOWER(value) NOT IN (SELECT value FROM json_each(?1)))
        WHERE json_valid(${column}) AND EXISTS(SELECT 1 FROM json_each(${column}) WHERE LOWER(value) IN (SELECT value FROM json_each(?1))) ${ONCE}`).bind(identities)),
    db.prepare('DELETE FROM users WHERE id=?').bind(id)
  ]);
  await logAdmin(env, viewer, '刪除會員', `${name}${realEmail(email) && `（${email}）`}`);
}

import { toBatteries } from '../../shared/battery';
import { NAMELESS, WAYS, WAY_NAMES, realEmail, type MergeOffer, type MergeSide } from '../../shared/logins';
import { APP_ID, type Env } from '../core/env';
import { HttpError } from '../core/http';
import { balanceOf, mergeable, moveBatteries } from '../core/ledger';
import type { Viewer } from '../core/viewer';
import { MEMBER_COLUMNS } from '../manage/members';
import { tablesWith } from '../manage/tables';
import { audit } from './audit';
import { moveListens } from './listens';

/**
 * 同一個人的兩個帳號合併成一個。呼叫之前，一定要確認兩個帳號他都登入過，而且他自己按了同意。
 *
 * 留下哪一個：只有「還很單純」的帳號可以併掉（沒有 Email、不是管理員、獎銜還沒審核、沒用過別的繁星 App、沒有共同經營者），
 * 所以正式的帳號一定會留著。兩個都單純就留先建立的；兩個都不單純，牽涉太廣，請管理員處理。
 */
type Account = { viewer: Viewer; simple: boolean; createdAt: number; side: MergeSide };
export type MergePlan = { keep: Viewer; gone: Viewer; units: number; offer: Omit<MergeOffer, 'way'> };

async function look(env: Env, viewer: Viewer): Promise<Account> {
  const db = env.STARRY_ID_DB, id = viewer.centralId, units = await balanceOf(env, id);
  const [[about, identities], listens] = await Promise.all([
    db.batch([
      db.prepare(`SELECT u.createdAt,p.rankApproved,EXISTS(SELECT 1 FROM app_memberships WHERE userId=u.id AND appId<>'${APP_ID}') AS apps,
        EXISTS(SELECT 1 FROM spouse_slots WHERE userId=u.id) AS spouse,EXISTS(SELECT 1 FROM public_cards WHERE userId=u.id) AS card
        FROM users u JOIN profiles p ON p.userId=u.id WHERE u.id=?`).bind(id),
      db.prepare('SELECT provider FROM identities WHERE userId=?').bind(id)
    ]),
    env.DB.prepare('SELECT COUNT(*) AS n FROM listens WHERE listener=?').bind(viewer.id).first('n')
  ]);
  const row = about.results[0], ways = identities.results.map((item: any) => item.provider);
  return {
    viewer, createdAt: row.createdAt,
    simple: !realEmail(viewer.email) && viewer.role === 'member' && !row.rankApproved && !row.apps && !row.spouse && !row.card,
    side: { name: viewer.name, avatar: viewer.avatar, batteries: toBatteries(units), listens: Number(listens || 0), logins: WAYS.filter(way => ways.includes(way)) }
  };
}

const refuse = (message: string) => new HttpError(409, message, 'IDENTITY_CONFLICT');

export async function planMerge(env: Env, one: Viewer, two: Viewer): Promise<MergePlan> {
  if (one.centralId === two.centralId) throw refuse('這兩個本來就是同一個帳號，請重新整理');
  const accounts = await Promise.all([look(env, one), look(env, two)]);
  const both = WAYS.find(way => accounts.every(account => account.side.logins.includes(way)));
  if (both) throw refuse(`你的兩個帳號各自連結了不同的 ${WAY_NAMES[both].replace('帳號', '')} 帳號，沒辦法自動合併，請聯絡管理員`);
  const simple = accounts.filter(account => account.simple).sort((a, b) => b.createdAt - a.createdAt);
  if (!simple.length) throw refuse('你的兩個帳號都有正式資料，沒辦法自動合併，請聯絡管理員');
  const [gone] = simple, keep = accounts.find(account => account !== gone)!;
  const units = await mergeable(env, gone.viewer, keep.viewer);
  return { keep: keep.viewer, gone: gone.viewer, units, offer: { keep: keep.side, gone: gone.side, moving: Math.max(0, toBatteries(units)) } };
}

/** 有幾張表沒有依會員查的索引，合併很少發生，不值得為它多建。 */
const RARE = '/* 整表：合併帳號時才跑一次 */';
/** 留下的帳號沒填、另一個有填的，補過去。 */
const FILL = ['avatar', 'phone', 'residence', 'center', 'joinReason', 'stayReason', 'birthday', 'motto', 'zodiac', 'talentNumber', 'lifeNumber', 'amwayId'];

/**
 * 三步：搬站內紀錄 → 搬電池與登入方式 → 收掉空的帳號。每一步重做都沒關係，
 * 所以中途斷線時，兩個帳號都還能登入，再按一次就會接著做完。
 */
export async function mergeMembers(env: Env, { keep, gone, units }: MergePlan) {
  const db = env.DB, central = env.STARRY_ID_DB, now = Date.now(), from = gone.id, into = keep.id;
  const tables = (await Promise.all(MEMBER_COLUMNS.map(async column => (await tablesWith(env, column)).map(table => ({ table, column }))))).flat()
    .filter(({ table }) => !['listens', 'listen_days'].includes(table));
  await db.batch([
    ...moveListens(env, from, into, true),
    // 兩邊都有的（例如同一場都按過讚）留原本的那一份
    ...tables.flatMap(({ table, column }) => [
      db.prepare(`UPDATE OR IGNORE "${table}" SET ${column}=? WHERE ${column}=? ${RARE}`).bind(into, from),
      db.prepare(`DELETE FROM "${table}" WHERE ${column}=? ${RARE}`).bind(from)
    ]),
    db.prepare('UPDATE comments SET authorId=? WHERE authorId=?').bind(into, from),
    db.prepare('UPDATE tracks SET uploaderId=?,uploaderEmail=? WHERE uploaderId=?').bind(into, keep.email, from),
    db.prepare(`UPDATE qa_claims SET identity=? WHERE identity=? ${RARE}`).bind(`member:${into}`, `member:${from}`),
    // 今天問過 AI 的次數加在一起，不會因為合併多出來
    db.prepare(`INSERT INTO qa_daily(identity,day,used) SELECT ?,day,used FROM qa_daily WHERE identity=? ON CONFLICT(identity,day) DO UPDATE SET used=used+excluded.used`).bind(`member:${into}`, `member:${from}`),
    db.prepare('DELETE FROM qa_daily WHERE identity=?').bind(`member:${from}`),
    db.prepare(`UPDATE users SET canUpload=MAX(COALESCE(canUpload,0),?),canEditTranscripts=MAX(COALESCE(canEditTranscripts,0),?) WHERE id=?`).bind(Number(gone.canUpload), Number(gone.canEditTranscripts), into)
  ]);

  const other = `(SELECT * FROM profiles WHERE userId=?2)`, names = Object.values(NAMELESS).map(name => `'${name}'`).join();
  await central.batch([
    ...moveBatteries(env, gone, keep, units),
    central.prepare(`UPDATE profiles SET name=CASE WHEN COALESCE(profiles.name,'') IN ('','會員',${names}) AND o.name<>'' THEN o.name ELSE profiles.name END,
      ${FILL.map(column => `${column}=CASE WHEN COALESCE(profiles.${column},'') IN ('','👤') THEN o.${column} ELSE profiles.${column} END`).join()},updatedAt=?3
      FROM ${other} o WHERE profiles.userId=?1`).bind(keep.centralId, gone.centralId, now),
    central.prepare("UPDATE profiles SET amwayId='',updatedAt=? WHERE userId=?").bind(now, gone.centralId),
    // 自己不能是自己的推薦人或上手
    central.prepare('DELETE FROM member_relationships WHERE userId IN (?1,?2) AND relatedUserId IN (?1,?2)').bind(keep.centralId, gone.centralId),
    ...['non_distributor_ids', 'member_relationships'].flatMap(table => [
      central.prepare(`UPDATE OR IGNORE ${table} SET userId=? WHERE userId=?`).bind(keep.centralId, gone.centralId),
      central.prepare(`DELETE FROM ${table} WHERE userId=?`).bind(gone.centralId)
    ]),
    // 別人的推薦人、上手如果是他，也要跟著換
    central.prepare('UPDATE member_relationships SET relatedUserId=? WHERE relatedUserId=?').bind(keep.centralId, gone.centralId),
    central.prepare('UPDATE identities SET userId=? WHERE userId=?').bind(keep.centralId, gone.centralId),
    central.prepare(`DELETE FROM legacy_links WHERE sourceApp='${APP_ID}' AND sourceUserId=?`).bind(from),
    central.prepare("UPDATE users SET status='merged',updatedAt=? WHERE id=?").bind(now, gone.centralId),
    audit(env, keep.centralId, keep.centralId, 'merge', gone.centralId, keep.centralId)
  ]);
  await db.prepare('DELETE FROM users WHERE id=?').bind(from).run();
}

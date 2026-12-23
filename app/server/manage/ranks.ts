import { rankLevel } from '../../shared/ranks';
import type { RankRequest } from '../../shared/manage';
import { normalizeDate } from '../../shared/time';
import { APP_ID, type Env } from '../core/env';
import { forbidden, HttpError, notFound } from '../core/http';
import { people, unknownPerson } from '../core/members';
import { notify } from '../core/notify';
import type { Viewer } from '../core/viewer';
import { audit } from '../members/audit';
import { awardRank } from '../members/rank-reward';
import { logAdmin } from './log';

export async function rankRequests(env: Env, viewer: Viewer): Promise<RankRequest[]> {
  const [{ results }, { results: blocked }] = await Promise.all([
    env.STARRY_ID_DB.prepare(`SELECT l.sourceUserId AS id,p.rank,p.approvedRank,p.center,COALESCE(NULLIF(p.rankUpdatedAt,''),p.registerDate) AS requestedAt,
        (SELECT group_concat(name,'、') FROM (SELECT DISTINCT COALESCE(NULLIF(u.name,''),r.legacyLabel) AS name FROM member_relationships r LEFT JOIN profiles u ON u.userId=r.relatedUserId
          WHERE r.userId=p.userId AND r.relationType<>'sponsor') WHERE name<>'') AS uplines
      FROM legacy_links l JOIN profiles p ON p.userId=l.userId JOIN users u ON u.id=l.userId
      WHERE l.sourceApp='${APP_ID}' AND u.status='active' AND COALESCE(p.rankApproved,0)=0 ORDER BY requestedAt DESC`).all(),
    env.DB.prepare('SELECT id FROM users WHERE isBlocked=1').all()
  ]);
  const hidden = new Set(blocked.map((row: any) => row.id));
  const rows = results.filter((row: any) => !hidden.has(row.id));
  const faces = await people(env, rows.map((row: any) => row.id));
  return rows.map((row: any) => ({
    person: faces.get(row.id) || unknownPerson(row.id, '會員'), claimed: row.rank || '無', current: row.approvedRank || '', requestedAt: normalizeDate(row.requestedAt),
    center: row.center || '', uplines: row.uplines || '', mine: row.id === viewer.id
  }));
}

const centralOf = async (env: Env, id: string): Promise<string> => {
  const centralId = await env.STARRY_ID_DB.prepare('SELECT userId FROM legacy_links WHERE sourceApp=? AND sourceUserId=?').bind(APP_ID, id).first('userId');
  if (!centralId) throw notFound('這位會員');
  return centralId;
};

/**
 * 核定獎銜。寫進去的一律是審核員選的獎銜，不是會員自己填的。
 * claimed 是審核員畫面上看到的申請；會員剛好又改了申請，或別人已經處理過，就請他重新整理。
 */
export async function decideRank(env: Env, viewer: Viewer, id: string, decision: { claimed: string } & ({ rank: string } | { reason: string })) {
  if (id === viewer.id && viewer.role !== 'owner') throw forbidden('不能審核自己的獎銜，請其他審核員處理');
  const centralId = await centralOf(env, id);
  const before = await env.STARRY_ID_DB.prepare('SELECT name,rank,approvedRank,rankApproved FROM profiles WHERE userId=?').bind(centralId).first();
  const approved = 'rank' in decision;
  // 退回時恢復成上次核定的獎銜；沒有的話就是「無」，會員可以重新填寫
  const rank = approved ? decision.rank : before?.approvedRank || '無';
  const saved = await env.STARRY_ID_DB.prepare(`UPDATE profiles SET rank=?1,approvedRank=?1,rankApproved=1,rankAuditStatus=?2,auditedBy=?3,auditedAt=?4,updatedAt=?5
    WHERE userId=?6 AND COALESCE(rankApproved,0)=0 AND COALESCE(NULLIF(rank,''),'無')=?7`)
    .bind(rank, approved ? 'approved' : 'rejected', viewer.email, new Date().toISOString(), Date.now(), centralId, decision.claimed).run();
  if (!saved.meta.changes) throw new HttpError(409, '這筆申請已經處理過，或會員剛剛改了內容，請重新整理', 'STALE');
  await finish(env, viewer, { id, centralId, name: before.name, old: before.approvedRank || '', rank },
    approved ? '通過獎銜審核' : '退回獎銜申請', approved ? `${decision.claimed} → ${rank}` : `申請 ${decision.claimed}：${decision.reason}`);
  if (!approved) await notify(env, { userId: id, type: 'rank_rejected', title: '獎銜申請需要修改', message: `${decision.reason}（目前的獎銜是「${rank}」）`, link: '/me/edit' });
  return { rank, reward: approved ? await approvedNotice(env, viewer, id, rank) : 0 };
}

/** 超級管理員直接改會員的獎銜。 */
export async function setRank(env: Env, viewer: Viewer, id: string, rank: string) {
  const centralId = await centralOf(env, id);
  const before = await env.STARRY_ID_DB.prepare('SELECT name,rank,approvedRank,rankApproved FROM profiles WHERE userId=?').bind(centralId).first();
  // 獎銜沒變也再確認一次獎勵：上次如果剛好在發獎勵時斷線，重存一次就會補上，不會重複發
  if (before.rankApproved && before.approvedRank === rank) return void await awardRank(env, id, viewer.centralId);
  await env.STARRY_ID_DB.prepare(`UPDATE profiles SET rank=?1,approvedRank=?1,rankApproved=1,rankAuditStatus='approved',auditedBy=?2,auditedAt=?3,updatedAt=?4 WHERE userId=?5`)
    .bind(rank, viewer.email, new Date().toISOString(), Date.now(), centralId).run();
  await finish(env, viewer, { id, centralId, name: before.name, old: before.approvedRank || '', rank }, '修改獎銜', `${before.approvedRank || '無'} → ${rank}`);
  if (rankLevel(rank) > rankLevel(before.approvedRank)) await approvedNotice(env, viewer, id, rank);
}

async function finish(env: Env, viewer: Viewer, member: { id: string; centralId: string; name: string; old: string; rank: string }, action: string, detail: string) {
  await audit(env, member.centralId, viewer.centralId, 'approvedRank', member.old, member.rank).run();
  await logAdmin(env, viewer, action, member.name, detail);
}

async function approvedNotice(env: Env, viewer: Viewer, id: string, rank: string): Promise<number> {
  const reward = await awardRank(env, id, viewer.centralId);
  await notify(env, { userId: id, type: 'rank_approved', title: '獎銜審核通過', message: `你的獎銜是「${rank}」${reward ? `，送你 ${reward} 顆電池` : ''}。`, link: '/me' });
  return reward;
}

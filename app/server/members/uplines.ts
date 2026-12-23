import { APP_ID, SITE, type Env } from '../core/env';
import { sign, verify } from '../core/config';
import { HttpError, notFound } from '../core/http';
import { rateLimit } from '../core/guest';
import { avatarColumn, avatarUrl, people } from '../core/members';
import { notify } from '../core/notify';
import { loadProfile } from '../core/profile';
import type { Viewer } from '../core/viewer';
import { UPLINE_LABELS, type Downline, type Invite, type Team, type UplineKind, type UplineRow } from '../../shared/members';
import { isPlatinumOrAbove, RANKS, rewardTier, SPEAKER_RANKS } from '../../shared/ranks';
import { audit } from './audit';
import { mySpouse, spouseLink } from './spouse';

const RELATION: Record<UplineKind, string> = { platinum: 'platinum_upline', diamond: 'diamond_upline' };
const KINDS = Object.keys(RELATION) as UplineKind[];
/** 白金以上的所有寫法（JSON），查詢時用得到 profiles 的獎銜索引，不必讀完所有會員。 */
export const LEADER_RANKS = JSON.stringify([...new Set<string>([...RANKS, ...SPEAKER_RANKS])].filter(isPlatinumOrAbove));
const normal = (name: string) => name.replace(/\s+/g, '').toLowerCase();
/** 「王大明&李小華」「王大明、李小華」都算兩個人。 */
const namesIn = (label: string) => label.split(/[&＆、/／]/).map(normal).filter(Boolean);

// ── 誰可以帶組織 ────────────────────────────────────────────────────────────

type Leader = { members: { centralId: string; id: string; name: string; avatar: string; rank: string }[]; kind: UplineKind };

/** 一位會員和他的共同經營者；其中一位審核通過白金以上，兩個人就都能邀請下線。 */
async function leaderOf(env: Env, centralId: string): Promise<Leader | null> {
  const link = await spouseLink(env, centralId);
  const { results } = await env.STARRY_ID_DB.prepare(`SELECT p.userId AS centralId,l.sourceUserId AS id,p.name,p.updatedAt,${avatarColumn('p')} AS avatar,
      CASE WHEN p.rankApproved=1 THEN p.approvedRank ELSE '無' END AS rank
    FROM profiles p JOIN users u ON u.id=p.userId AND u.status='active' JOIN legacy_links l ON l.sourceApp='${APP_ID}' AND l.userId=p.userId
    WHERE p.userId IN (?1,?2) GROUP BY p.userId ORDER BY p.userId<>?1`).bind(centralId, link?.active ? link.partner : '').all();
  const members = results.map((row: any) => ({ ...row, avatar: avatarUrl(row.id, row.avatar, row.updatedAt) }));
  if (!members.some(({ rank }: any) => isPlatinumOrAbove(rank))) return null;
  return { members, kind: members.some(({ rank }: any) => rewardTier(rank) === 'diamond') ? 'diamond' : 'platinum' };
}

const displayName = (leader: Leader) => leader.members.map(({ name }) => name).filter(Boolean).join('&');

// ── 下線名單 ────────────────────────────────────────────────────────────────

/**
 * 三種來源：點邀請連結加入的（直接記著上手是誰）、自己填上手姓名的（用姓名比對）、舊版邀請留下的綁定。
 * 後台指定過某個姓名屬於哪位會員時，以指定為準，同名的其他人不會拿到他的名單。
 * 只想確認某一位是不是下線時傳 only（中央會員代碼），就不用讀所有人的上手。
 */
async function downlinesOf(env: Env, leader: Leader, only = ''): Promise<Downline[]> {
  const ids = JSON.stringify(leader.members.map(({ id }) => id));
  const [relations, [owners, bindings]] = await Promise.all([
    env.STARRY_ID_DB.prepare(`SELECT l.sourceUserId AS id,r.userId,r.relationType,r.relatedUserId,r.legacyLabel FROM member_relationships r
      JOIN legacy_links l ON l.sourceApp='${APP_ID}' AND l.userId=r.userId WHERE ${only ? 'r.userId=? AND ' : ''}r.relationType IN ('platinum_upline','diamond_upline')`).bind(...only ? [only] : []).all(),
    env.DB.batch([
      env.DB.prepare('SELECT kind,name,userId FROM upline_owners'),
      env.DB.prepare('SELECT b.memberId AS id,b.kind FROM upline_bindings b JOIN organization_members m ON m.groupId=b.groupId WHERE m.userId IN (SELECT value FROM json_each(?))').bind(ids)
    ])
  ]);
  const mine = new Set(leader.members.map(({ centralId }) => centralId));
  const myIds = new Set(leader.members.map(({ id }) => id));
  const myNames = new Set(leader.members.map(({ name }) => normal(name)));
  const ownerOf = new Map(owners.results.map((row: any) => [`${row.kind}:${normal(row.name)}`, row.userId]));
  const isMine = (kind: UplineKind, name: string) => { const owner = ownerOf.get(`${kind}:${name}`); return owner ? myIds.has(owner as string) : myNames.has(name); };
  const found = new Map<string, Set<UplineKind>>();
  const add = (id: string, kind: UplineKind) => { if (!myIds.has(id)) found.set(id, (found.get(id) || new Set()).add(kind)); };
  for (const row of relations.results) {
    const kind: UplineKind = row.relationType === RELATION.diamond ? 'diamond' : 'platinum';
    const label = String(row.legacyLabel || '');
    if (row.relatedUserId ? mine.has(row.relatedUserId) : isMine(kind, normal(label)) || namesIn(label).some(name => isMine(kind, name))) add(row.id, kind);
  }
  for (const { id, kind } of bindings.results) if (KINDS.includes(kind)) add(id, kind);
  const { results: blocked } = await env.DB.prepare('SELECT id FROM users WHERE id IN (SELECT value FROM json_each(?)) AND isBlocked=1').bind(JSON.stringify([...found.keys()])).all();
  blocked.forEach(({ id }: any) => found.delete(id));
  const members = await people(env, found.keys());
  return [...found].flatMap(([id, kinds]) => members.has(id) ? [{ person: members.get(id)!, kinds: [...kinds] }] : [])
    .sort((a, b) => a.person.name.localeCompare(b.person.name, 'zh-Hant'));
}

export const downlines = async (env: Env, centralId: string, only = '') => {
  const leader = await leaderOf(env, centralId);
  return leader ? downlinesOf(env, leader, only) : [];
};

export async function myTeam(env: Env, viewer: Viewer): Promise<Team> {
  const [profile, spouse, leader] = await Promise.all([loadProfile(env, viewer.centralId), mySpouse(env, viewer), leaderOf(env, viewer.centralId)]);
  return {
    dealerId: profile?.amwayId || '', spouse,
    uplines: { sponsor: profile?.sponsor || '', platinum: profile?.platinumUpline || '', diamond: profile?.diamondUpline || '' },
    leader: leader && { kind: leader.kind, inviteUrl: `${SITE}/upline/${await inviteCode(env, viewer.id)}`, downlines: await downlinesOf(env, leader) }
  };
}

/** 填上手姓名時的建議名單：後台整理過的名字，加上審核通過的白金／鑽石會員。 */
export async function uplineNames(env: Env): Promise<Record<UplineKind, string[]>> {
  const [names, members] = await Promise.all([
    env.DB.prepare('SELECT kind,name FROM upline_names').all(),
    env.STARRY_ID_DB.prepare("SELECT p.name,p.approvedRank FROM profiles p JOIN users u ON u.id=p.userId AND u.status='active' WHERE p.rank IN (SELECT value FROM json_each(?)) AND p.rankApproved=1 AND p.name<>''").bind(LEADER_RANKS).all()
  ]);
  const list = (kind: UplineKind) => [...new Set([
    ...names.results.filter((row: any) => row.kind === kind).map((row: any) => String(row.name).trim()),
    ...members.results.filter((row: any) => kind === 'diamond' ? rewardTier(row.approvedRank) === 'diamond' : isPlatinumOrAbove(row.approvedRank)).map((row: any) => String(row.name).trim())
  ])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  return { platinum: list('platinum'), diamond: list('diamond') };
}

// ── 邀請連結 ────────────────────────────────────────────────────────────────

/** 連結帶的是簽過名的會員代碼，不是直銷商編號，轉傳出去也不會洩漏編號。 */
const inviteCode = async (env: Env, id: string) => `${id}.${await sign(env, `invite:${id}`)}`;

async function inviterFor(env: Env, viewer: Viewer | null, code: string): Promise<Leader> {
  let leader: Leader | null = null;
  if (/^\d{1,20}$/.test(code)) {
    // 以前發出去的連結是 /upline/<直銷商編號>：要登入，也限制次數，避免有人拿編號來查姓名
    if (!viewer) throw new HttpError(401, '請先登入，再接受邀請', 'LOGIN_REQUIRED');
    await rateLimit(env, `invite:${viewer.id}`, 20, 3600);
    const { results } = await env.STARRY_ID_DB.prepare('SELECT userId FROM profiles WHERE amwayId=? LIMIT 2').bind(code).all();
    for (const { userId } of results) leader ??= await leaderOf(env, userId);
  } else {
    const at = code.lastIndexOf('.');
    const id = code.slice(0, at);
    const centralId = at > 0 && await verify(env, `invite:${id}`, code.slice(at + 1))
      && await env.STARRY_ID_DB.prepare('SELECT userId FROM legacy_links WHERE sourceApp=? AND sourceUserId=?').bind(APP_ID, id).first('userId');
    if (centralId) leader = await leaderOf(env, centralId);
  }
  if (!leader) throw notFound('這個邀請，可能連結不完整，或邀請人目前不能邀請');
  return leader;
}

export async function readInvite(env: Env, viewer: Viewer | null, code: string): Promise<Invite> {
  const leader = await inviterFor(env, viewer, code);
  const profile = viewer && await loadProfile(env, viewer.centralId);
  return {
    inviter: displayName(leader), avatar: leader.members[0].avatar, rank: leader.members.find(({ rank }) => isPlatinumOrAbove(rank))!.rank, kind: leader.kind,
    current: profile?.[leader.kind === 'diamond' ? 'diamondUpline' : 'platinumUpline'] || ''
  };
}

export async function acceptInvite(env: Env, viewer: Viewer, code: string): Promise<{ kind: UplineKind; inviter: string }> {
  const leader = await inviterFor(env, viewer, code);
  const [inviter] = leader.members;
  const name = displayName(leader);
  if (leader.members.some(({ centralId }) => centralId === viewer.centralId)) throw new HttpError(409, '這是你自己的邀請連結，傳給你的夥伴吧');
  if (isPlatinumOrAbove(viewer.claimedRank) || isPlatinumOrAbove(viewer.rank)) throw new HttpError(409, '白金以上的會員不能加入別人的組織名單');
  const db = env.STARRY_ID_DB;
  const before = (await loadProfile(env, viewer.centralId))?.[leader.kind === 'diamond' ? 'diamondUpline' : 'platinumUpline'] || '';
  await db.batch([
    db.prepare(`INSERT INTO member_relationships(userId,relationType,relatedUserId,legacyLabel,resolutionStatus,updatedAt) VALUES(?,?,?,?,'resolved',?)
      ON CONFLICT(userId,relationType) DO UPDATE SET relatedUserId=excluded.relatedUserId,legacyLabel=excluded.legacyLabel,resolutionStatus='resolved',updatedAt=excluded.updatedAt`)
      .bind(viewer.centralId, RELATION[leader.kind], inviter.centralId, name, Date.now()),
    audit(env, viewer.centralId, viewer.centralId, leader.kind === 'diamond' ? 'diamondUpline' : 'platinumUpline', before, name)
  ]);
  await env.DB.prepare('DELETE FROM upline_bindings WHERE memberId=? AND kind=?').bind(viewer.id, leader.kind).run();
  await notify(env, ...leader.members.map(({ id }) => ({
    userId: id, type: 'downline', title: '有新夥伴加入你的組織', message: `${viewer.name}把${UPLINE_LABELS[leader.kind]}設成${name}了。`, link: '/me/team', sourceId: `downline:${leader.kind}:${id}:${viewer.id}`
  })));
  return { kind: leader.kind, inviter: name };
}

// ── 後台：整理上手姓名 ──────────────────────────────────────────────────────

export async function listUplines(env: Env): Promise<UplineRow[]> {
  const [used, names] = await Promise.all([
    env.STARRY_ID_DB.prepare(`SELECT r.relationType,TRIM(COALESCE(NULLIF(p.name,''),r.legacyLabel,'')) AS name,COUNT(*) AS members FROM member_relationships r
      LEFT JOIN profiles p ON p.userId=r.relatedUserId WHERE r.relationType IN ('platinum_upline','diamond_upline') GROUP BY 1,2`).all(),
    env.DB.prepare('SELECT kind,name FROM upline_names').all()
  ]);
  const rows = new Map<string, UplineRow>();
  const add = (kind: UplineKind, name: string, members: number) => {
    if (!name) return;
    const row = rows.get(`${kind}:${name}`) || { kind, name, members: 0 };
    rows.set(`${kind}:${name}`, { ...row, members: row.members + members });
  };
  used.results.forEach((row: any) => add(row.relationType === RELATION.diamond ? 'diamond' : 'platinum', row.name, row.members));
  names.results.forEach((row: any) => KINDS.includes(row.kind) && add(row.kind, String(row.name).trim(), 0));
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
}

/** 把幾個寫法不同的名字合併成一個（target），或從名單刪除（沒有 target）；會員填的上手也一起改。 */
export async function mergeUplines(env: Env, actor: Viewer, kind: UplineKind, names: string[], target: string) {
  const central = env.STARRY_ID_DB;
  const type = RELATION[kind];
  const statements = [];
  if (target) {
    const wanted = JSON.stringify([...new Set([target, ...names])]);
    const [owners, members] = await Promise.all([
      env.DB.prepare('SELECT name,userId FROM upline_owners WHERE kind=? AND name IN (SELECT value FROM json_each(?))').bind(kind, wanted).all(),
      central.prepare(`SELECT TRIM(p.name) AS name,l.sourceUserId AS userId FROM profiles p JOIN legacy_links l ON l.sourceApp='${APP_ID}' AND l.userId=p.userId
        WHERE TRIM(p.name) IN (SELECT value FROM json_each(?))`).bind(wanted).all()
    ]);
    const all = [...new Set([...owners.results, ...members.results].map((row: any) => String(row.userId)))];
    const namesakes = members.results.filter((row: any) => row.name === target);
    const assigned = owners.results.find((row: any) => row.name === target)?.userId;
    if (!assigned && !namesakes.length && all.length > 1) throw new HttpError(409, '這些名字屬於不同的會員，請用正確的會員姓名當作合併後的名字');
    // 有兩位同名會員時不替他們決定，兩個人都看得到這份名單
    const owner = assigned || (namesakes.length ? namesakes.length === 1 && namesakes[0].userId : all[0]);
    statements.push(env.DB.prepare('INSERT OR IGNORE INTO upline_names(kind,name) VALUES(?,?)').bind(kind, target));
    if (owner) statements.push(env.DB.prepare('INSERT OR REPLACE INTO upline_owners(kind,name,userId) VALUES(?,?,?)').bind(kind, target, owner));
  }
  const old = JSON.stringify(names.filter(name => name !== target));
  statements.push(...['upline_names', 'upline_owners'].map(table => env.DB.prepare(`DELETE FROM ${table} WHERE kind=? AND name IN (SELECT value FROM json_each(?))`).bind(kind, old)));
  const label = "TRIM(COALESCE(NULLIF((SELECT name FROM profiles WHERE userId=member_relationships.relatedUserId),''),legacyLabel,''))";
  const { results: affected } = await central.prepare(`SELECT userId,${label} AS name FROM member_relationships WHERE relationType=? AND ${label} IN (SELECT value FROM json_each(?))`).bind(type, old).all();
  if (affected.length) await central.batch([
    central.prepare(`UPDATE member_relationships SET relatedUserId=NULL,legacyLabel=?,resolutionStatus='unresolved',updatedAt=? WHERE relationType=? AND userId IN (SELECT value FROM json_each(?))`)
      .bind(target, Date.now(), type, JSON.stringify(affected.map((row: any) => row.userId))),
    ...affected.map((row: any) => audit(env, row.userId, actor.centralId, kind === 'diamond' ? 'diamondUpline' : 'platinumUpline', row.name, target))
  ]);
  await env.DB.batch(statements);
}

import type { Env } from '../core/env';
import { HttpError } from '../core/http';
import { rateLimit } from '../core/guest';
import { reward } from '../core/ledger';
import { loadProfile, missingFields, RELATIONS } from '../core/profile';
import { getSettings } from '../core/settings';
import type { Viewer } from '../core/viewer';
import { toBatteries } from '../../shared/battery';
import { MONTHLY_EDITS, SPOUSE_CONFIRM, type MyProfile, type ProfileSaved } from '../../shared/members';
import { numerology, parseBirthday } from '../../shared/numerology';
import { DAY, taiwanMonth } from '../../shared/time';
import { audit } from './audit';
import { checkField, profileFields } from './fields';
import { spouseLink } from './spouse';

const text = (value: unknown) => String(value ?? '').trim();
type RelationField = keyof typeof RELATIONS;
const isRelation = (key: string): key is RelationField => key in RELATIONS;

// ── 每月次數：基本資料與頭像各 5 次，超級管理員不限 ────────────────────────

const QUOTA = { profile: ['profileEditCount', 'profileEditMonth'], avatar: ['avatarUploadCount', 'avatarUploadMonth'] } as const;
type Quota = keyof typeof QUOTA;

async function quotaLeft(env: Env, viewer: Viewer): Promise<Record<Quota, number | null>> {
  if (viewer.role === 'owner') return { profile: null, avatar: null };
  const user = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(viewer.id).first();
  const left = (kind: Quota) => Math.max(0, MONTHLY_EDITS - (user?.[QUOTA[kind][1]] === taiwanMonth() ? Number(user[QUOTA[kind][0]]) || 0 : 0));
  return { profile: left('profile'), avatar: left('avatar') };
}

/** 先扣次數再存檔，同時送出兩次也不會多用；存檔失敗就還回去。 */
export async function withQuota<T>(env: Env, viewer: Viewer, kind: Quota, save: () => Promise<T>): Promise<T> {
  if (viewer.role === 'owner') return save();
  const [count, month] = QUOTA[kind];
  const used = await env.DB.prepare(`UPDATE users SET ${count}=CASE WHEN ${month}=?2 THEN COALESCE(${count},0)+1 ELSE 1 END,${month}=?2
    WHERE id=?1 AND (COALESCE(${month},'')<>?2 OR COALESCE(${count},0)<?3) RETURNING ${count}`).bind(viewer.id, taiwanMonth(), MONTHLY_EDITS).first();
  if (!used) throw new HttpError(429, `這個月已經修改 ${MONTHLY_EDITS} 次，下個月 1 日可以再改`, 'MONTHLY_LIMIT');
  try { return await save(); } catch (error) {
    await env.DB.prepare(`UPDATE users SET ${count}=MAX(0,${count}-1) WHERE id=?`).bind(viewer.id).run();
    throw error;
  }
}

// ── 讀取 ────────────────────────────────────────────────────────────────────

async function current(env: Env, viewer: Viewer) {
  const [fields, profile, extras] = await Promise.all([
    profileFields(env), loadProfile(env, viewer.centralId),
    env.STARRY_ID_DB.prepare('SELECT fieldKey,value FROM profile_extension_values WHERE userId=?').bind(viewer.centralId).all()
  ]);
  if (!profile) throw new HttpError(404, '找不到會員資料', 'NOT_FOUND');
  const extra = Object.fromEntries(extras.results.map((row: any) => [row.fieldKey, row.value]));
  const values = Object.fromEntries(fields.map(({ key, extra: extended }) =>
    [key, extended ? text(extra[key]) : key === 'birthday' ? parseBirthday(profile.birthday) || '' : text(profile[key])]));
  return { fields, profile, values };
}

export async function myProfile(env: Env, viewer: Viewer): Promise<MyProfile> {
  const [{ fields, profile, values }, left, link] = await Promise.all([current(env, viewer), quotaLeft(env, viewer), spouseLink(env, viewer.centralId)]);
  return {
    fields: fields.map(({ extra: _extra, minDate: _minDate, pattern: _pattern, ...field }) => field), values,
    editsLeft: left.profile, avatarsLeft: left.avatar, canResetAvatar: Boolean(profile.googleAvatar) && profile.avatar !== profile.googleAvatar, dealerLocked: Boolean(link)
  };
}

// ── 儲存 ────────────────────────────────────────────────────────────────────

/** 資料填完整就發獎勵；同一把鑰匙，一輩子只發一次。 */
export async function claimProfileReward(env: Env, viewer: Viewer): Promise<ProfileSaved> {
  const profile = await loadProfile(env, viewer.centralId);
  const missing = missingFields(profile);
  const rankApproved = Boolean(profile?.rankApproved);
  const saved = { reward: 0, missing, rankPending: !rankApproved && text(profile?.rank) !== '' && profile?.rank !== '無' };
  if (missing.length) return saved;
  const { profile_reward_units: units } = await getSettings(env);
  // 剛改過獎銜的人，加倍資格要用存檔後的狀態判斷
  const result = await reward(env, { ...viewer, rankApproved, rank: rankApproved ? profile?.approvedRank || '無' : '無' },
    { units, type: 'profile_reward', key: `profile-complete:${viewer.id}`, sourceId: viewer.id, description: '完成基本資料' });
  return { ...saved, reward: result?.status === 'applied' ? toBatteries(result.units) : 0 };
}

async function checkDealerId(env: Env, viewer: Viewer, value: string) {
  if (await spouseLink(env, viewer.centralId)) throw new HttpError(409, '共同經營中，編號不能單獨修改；請先到「我的組織」處理', 'SPOUSE_LINKED');
  // 一直換編號試，等於在查哪些編號有人用
  await rateLimit(env, `dealer:${viewer.id}`, 10, DAY / 1000, '今天修改編號的次數太多，請明天再試');
  if (!value) return;
  const db = env.STARRY_ID_DB;
  if (/^n\d{7}$/.test(value)) {
    if (await db.prepare('SELECT 1 AS ok FROM non_distributor_ids WHERE number=? AND userId=?').bind(value, viewer.centralId).first()) return;
  }
  if (!/^\d+$/.test(value)) throw new HttpError(400, '直銷商編號只能輸入數字', 'INVALID_INPUT');
  const others = await db.prepare("SELECT COUNT(*) AS total FROM profiles p JOIN users u ON u.id=p.userId WHERE p.amwayId=? AND p.userId<>? AND u.status='active'")
    .bind(value, viewer.centralId).first('total');
  if (others === 1) throw new HttpError(409, '這個直銷商編號已經有人使用。如果你們是夫妻共同經營，可以送出邀請，由對方確認', SPOUSE_CONFIRM);
  if (others) throw new HttpError(409, '這個直銷商編號已經有兩位會員使用，請聯絡管理員');
}

export async function saveProfile(env: Env, viewer: Viewer, input: Record<string, string>): Promise<ProfileSaved> {
  const { fields, profile, values } = await current(env, viewer);
  const changes = fields.flatMap(field => {
    if (!(field.key in input)) return [];
    const value = field.type === 'textarea' ? input[field.key].trim() : text(input[field.key]).replace(/\s+/g, ' ');
    return value === values[field.key] ? [] : [{ ...field, value }];
  });
  if (!changes.length) return claimProfileReward(env, viewer);
  for (const change of changes) checkField(change, change.value);
  const dealer = changes.find(({ key }) => key === 'amwayId');
  if (dealer) await checkDealerId(env, viewer, dealer.value);

  await withQuota(env, viewer, 'profile', async () => {
    const db = env.STARRY_ID_DB;
    const now = Date.now();
    const columns: Record<string, unknown> = {};
    for (const { key, value, extra } of changes) {
      if (extra || isRelation(key)) continue;
      columns[key] = value;
      if (key === 'birthday') {
        const result = numerology(value);
        Object.assign(columns, { zodiac: result?.zodiac ?? '', talentNumber: result?.talentNumber ?? null, lifeNumber: result?.lifeNumber ?? null });
      }
      if (key === 'rank') Object.assign(columns, viewer.role === 'owner'
        ? { approvedRank: value || '無', rankApproved: 1, rankAuditStatus: 'approved', auditedBy: viewer.email, auditedAt: new Date(now).toISOString() }
        : { rankApproved: 0, rankAuditStatus: 'pending', rankAuditType: profile.approvedRank ? 'rank_change' : 'new_register', rankUpdatedAt: new Date(now).toISOString().slice(0, 16).replace('T', ' ') });
    }
    const names = Object.keys(columns);
    const saved = await db.prepare(`UPDATE profiles SET ${names.map(name => `${name}=?,`).join('')}updatedAt=? WHERE userId=?
      AND (?='' OR NOT EXISTS(SELECT 1 FROM profiles o JOIN users u ON u.id=o.userId AND u.status='active' WHERE o.amwayId=? AND o.userId<>?))`)
      .bind(...Object.values(columns), now, viewer.centralId, dealer?.value ?? '', dealer?.value ?? '', viewer.centralId).run();
    if (!saved.meta.changes) throw new HttpError(409, '這個直銷商編號剛剛被別人使用，請確認後再試');

    const relations = changes.filter(({ key }) => isRelation(key));
    await db.batch([
      ...changes.filter(({ extra }) => extra).map(({ key, value }) => db.prepare(`INSERT INTO profile_extension_values(userId,fieldKey,value,updatedAt) VALUES(?,?,?,?)
        ON CONFLICT(userId,fieldKey) DO UPDATE SET value=excluded.value,updatedAt=excluded.updatedAt`).bind(viewer.centralId, key, value, now)),
      ...relations.map(({ key, value }) => db.prepare(`INSERT INTO member_relationships(userId,relationType,relatedUserId,legacyLabel,resolutionStatus,updatedAt) VALUES(?,?,NULL,?,'unresolved',?)
        ON CONFLICT(userId,relationType) DO UPDATE SET relatedUserId=NULL,legacyLabel=excluded.legacyLabel,resolutionStatus='unresolved',updatedAt=excluded.updatedAt`)
        .bind(viewer.centralId, RELATIONS[key as RelationField], value, now)),
      ...(dealer ? [db.prepare('DELETE FROM non_distributor_ids WHERE userId=? AND number<>?').bind(viewer.centralId, dealer.value)] : []),
      ...changes.map(({ key, value }) => audit(env, viewer.centralId, viewer.centralId, key, values[key], value))
    ]);
    // 舊的邀請綁定比姓名優先，自己改了上手就不能再算在原本的人底下
    const kinds = relations.flatMap(({ key }) => key === 'platinumUpline' ? ['platinum'] : key === 'diamondUpline' ? ['diamond'] : []);
    if (kinds.length) await env.DB.batch(kinds.map(kind => env.DB.prepare('DELETE FROM upline_bindings WHERE memberId=? AND kind=?').bind(viewer.id, kind)));
  });
  return claimProfileReward(env, viewer);
}

import type { Env } from './env';

/** 完整填寫可以拿獎勵的欄位。 */
const REQUIRED: [column: string, label: string][] = [
  ['name', '姓名或暱稱'], ['avatar', '頭像'], ['amwayId', '直銷商編號'], ['residence', '居住地'], ['center', '直銷商中心'], ['rank', '最高獎銜'],
  ['joinReason', '初次如何認識安麗？'], ['stayReason', '什麼原因留在安麗？'], ['birthday', '西元生日'],
  ['sponsor', '推薦人'], ['platinumUpline', '上手白金'], ['diamondUpline', '上手鑽石']
];
export const RELATIONS = { sponsor: 'sponsor', platinumUpline: 'platinum_upline', diamondUpline: 'diamond_upline' } as const;

/** 中央會員資料一筆，含推薦人與上手的名字。 */
export async function loadProfile(env: Env, centralId: string): Promise<Record<string, any> | null> {
  const row = await env.STARRY_ID_DB.prepare(`SELECT p.*,(SELECT json_group_object(r.relationType,COALESCE(NULLIF(rp.name,''),r.legacyLabel,''))
      FROM member_relationships r LEFT JOIN profiles rp ON rp.userId=r.relatedUserId WHERE r.userId=p.userId) AS relations
    FROM profiles p WHERE p.userId=?`).bind(centralId).first();
  if (!row) return null;
  const relations = JSON.parse(row.relations || '{}');
  const { relations: _relations, ...profile } = row;
  for (const [field, type] of Object.entries(RELATIONS)) profile[field] = relations[type] || '';
  return profile;
}

export const missingFields = (profile: Record<string, any> | null) =>
  REQUIRED.filter(([column]) => !String(profile?.[column] ?? '').trim() || column === 'avatar' && profile?.avatar === '👤').map(([, label]) => label);

export const missingProfile = async (env: Env, centralId: string) => missingFields(await loadProfile(env, centralId));

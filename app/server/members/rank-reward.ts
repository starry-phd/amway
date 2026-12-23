import type { Env } from '../core/env';
import { record } from '../core/ledger';
import { centralIdOf } from '../core/members';
import { getSettings } from '../core/settings';
import { toBatteries } from '../../shared/battery';
import { rewardTier, type RewardTier } from '../../shared/ranks';

export const RANK_REWARDS = {
  platinum: { label: '白金以上', setting: 'platinum_rank_reward_units' },
  emerald: { label: '翡翠以上', setting: 'emerald_rank_reward_units' },
  diamond: { label: '鑽石以上', setting: 'diamond_rank_reward_units' }
} as const;
const ORDER = Object.keys(RANK_REWARDS) as RewardTier[];

/**
 * 獎銜審核通過後呼叫，回傳發了幾顆（沒有就是 0）。
 * 每個級距一輩子一次；已經領過更高級距的人，之後改回較低獎銜不會再領。
 */
export async function awardRank(env: Env, userId: string, actorCentralId: string): Promise<number> {
  const account = await centralIdOf(env, userId);
  const profile = await env.STARRY_ID_DB.prepare('SELECT approvedRank FROM profiles WHERE userId=? AND rankApproved=1').bind(account).first();
  const tier = rewardTier(profile?.approvedRank);
  if (!tier) return 0;
  const { results } = await env.STARRY_ID_DB.prepare("SELECT sourceId FROM battery_transactions WHERE userId=? AND type='rank_approval_reward' AND deltaUnits>0").bind(account).all();
  if (results.some((row: any) => ORDER.indexOf(row.sourceId) >= ORDER.indexOf(tier))) return 0;
  const units = (await getSettings(env))[RANK_REWARDS[tier].setting];
  if (units <= 0) return 0;
  const result = await record(env, {
    account, units, type: 'rank_approval_reward', key: `global:rank-approval:${account}:${tier}`, sourceId: tier, actor: actorCentralId,
    description: `${RANK_REWARDS[tier].label}獎銜審核通過電池獎勵`
  });
  return result.status === 'applied' ? toBatteries(result.units) : 0;
}

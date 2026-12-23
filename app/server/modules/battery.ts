import { z } from 'zod';
import { BATTERY_SETTINGS, type BatteryOverview, type BatteryRules, type BatterySettings, type LockedMember } from '../../shared/batteryApi';
import { formatBatteries, INITIAL_UNITS, toBatteries, toUnits } from '../../shared/battery';
import { rewardTier } from '../../shared/ranks';
import { route, type Module } from '../core/api';
import { APP_ID } from '../core/env';
import { HttpError } from '../core/http';
import { balanceOf, record } from '../core/ledger';
import { people } from '../core/members';
import { getSettings, saveSettings, type Settings } from '../core/settings';
import { accessOf, openTrack, trackLabel } from '../core/tracks';
import type { Viewer } from '../core/viewer';
import { logAdmin } from '../manage/log';
import { canGift, giftTargets, sendGift } from '../members/gifts';
import { adjustments, batteryHistory } from '../members/history';
import { RANK_REWARDS } from '../members/rank-reward';
import { LEADER_RANKS } from '../members/uplines';

const oneDecimal = (value: number) => Math.abs(value * 10 - Math.round(value * 10)) < 1e-6;
const page = z.object({ before: z.string().max(200).default('') });

const rulesFrom = (settings: Settings): BatteryRules => ({
  initial: toBatteries(INITIAL_UNITS), profile: toBatteries(settings.profile_reward_units), rating: toBatteries(settings.rating_reward_units), like: toBatteries(settings.like_reward_units),
  keyword: toBatteries(settings.keyword_reward_units), keywordCap: toBatteries(settings.keyword_reward_cap_units), reply: toBatteries(settings.reply_reward_units), commentCap: toBatteries(settings.comment_thread_cap_units),
  luckyCost: toBatteries(settings.lucky_cost_units), luckyReward: toBatteries(settings.lucky_complete_units), luckyDaily: toBatteries(settings.lucky_daily_limit_units), vipCost: toBatteries(settings.vip_upload_cost_units)
});

/** 審核員看得到、改得動的設定；獎銜獎勵只有超級管理員能碰。 */
const settingKeys = (viewer: Viewer) => BATTERY_SETTINGS.flatMap(group => 'owner' in group && viewer.role !== 'owner' ? [] : group.items.map(({ key }) => key));

export const battery: Module = {
  name: 'battery',
  routes: [
    route('GET', '/api/batteries/rules', 'public', {}, async ({ env }) => rulesFrom(await getSettings(env))),

    route('GET', '/api/batteries', 'member', {}, async ({ env, viewer }): Promise<BatteryOverview> => {
      const [balance, settings] = await Promise.all([balanceOf(env, viewer.centralId), getSettings(env)]);
      const tier = viewer.rankApproved ? rewardTier(viewer.rank) : null;
      return {
        balance: toBatteries(balance), multiplier: tier ? settings.platinum_rank_multiplier_tenths / 10 : 1,
        rankReward: tier && { label: RANK_REWARDS[tier].label, amount: toBatteries(settings[RANK_REWARDS[tier].setting]) },
        canGift: canGift(viewer), freeGift: viewer.role === 'owner'
      };
    }),

    route('GET', '/api/batteries/history', 'member', { query: page.extend({ type: z.enum(['all', 'in', 'out', 'gift']).default('all') }) },
      ({ env, viewer, query }) => batteryHistory(env, viewer, query.type, query.before)),

    route('GET', '/api/batteries/targets', 'member', {}, async ({ env, viewer }) => ({ people: await giftTargets(env, viewer) })),

    route('POST', '/api/batteries/gifts', 'member', { body: z.object({
      to: z.string().min(1).max(200),
      amount: z.number('請填寫要送幾顆').min(0.1, '最少送 0.1 顆').max(1000, '一次最多送 1000 顆').refine(oneDecimal, '最多到小數點後一位'),
      reason: z.string().trim().min(1, '請寫下原因，對方會看到').max(500, '原因最多 500 個字'),
      operationId: z.string().min(8).max(100)
    }) }, ({ env, viewer, body }) => sendGift(env, viewer, body)),

    /** cost 是畫面上顯示、會員同意的價格；價格剛好被改過就不扣，請他重新確認。 */
    route('POST', '/api/tracks/:id/unlock', 'member', { body: z.object({ cost: z.number().min(0) }) }, async context => {
      const { env, viewer, params: { id }, body } = context;
      const { row, access } = await openTrack(context, id);
      if (access === 'play') return { charged: 0, balance: toBatteries(await balanceOf(env, viewer.centralId)) };
      if (access !== 'battery') throw new HttpError(403, access === 'vip' ? '這是私密錄音，請使用分享連結開啟' : '目前的獎銜還不能聽這場錄音');
      const cost = accessOf(row).unlockCost;
      if (body.cost !== cost) throw new HttpError(409, `解鎖需要的電池已經改成 ${formatBatteries(cost)} 顆，請再確認一次`, 'PRICE_CHANGED');
      const result = await record(env, {
        account: viewer.centralId, units: -toUnits(cost), type: 'track_unlock_cost', key: `track-unlock:${viewer.id}:${id}`, trackId: id, actor: viewer.centralId, label: trackLabel(row), description: '解鎖錄音'
      });
      const balance = toBatteries(result.balance);
      if (result.status === 'insufficient') throw new HttpError(402, `電池不夠，解鎖要 ${formatBatteries(cost)} 顆，你目前有 ${formatBatteries(balance)} 顆`, 'NOT_ENOUGH_BATTERIES');
      // 扣款成功、這裡卻中斷時，再按一次會走到 duplicate，只補上解鎖紀錄
      await env.DB.prepare('INSERT OR IGNORE INTO sticker_unlocks(userId,trackId,costUnits,transactionId,createdAt) VALUES(?,?,?,?,?)').bind(viewer.id, id, Math.abs(result.units), result.id, Date.now()).run();
      return { charged: result.status === 'applied' ? cost : 0, balance };
    }),

    route('GET', '/api/batteries/settings', 'staff', {}, async ({ env, viewer }) => {
      const settings = await getSettings(env);
      return { settings: Object.fromEntries(settingKeys(viewer).map(key => [key, settings[key] / 10])) as Partial<BatterySettings> };
    }),
    route('PUT', '/api/batteries/settings', 'staff', { body: z.record(z.string(), z.number('請填寫數字').min(0, '不能小於 0').max(10_000, '數字太大').refine(oneDecimal, '最多到小數點後一位')) }, async ({ env, viewer, body }) => {
      const allowed = new Set<string>(settingKeys(viewer));
      const denied = Object.keys(body).find(key => !allowed.has(key));
      if (denied) throw new HttpError(403, '獎銜獎勵只有超級管理員可以修改', 'FORBIDDEN');
      if (body.lucky_daily_limit_units !== undefined && !Number.isInteger(body.lucky_daily_limit_units)) throw new HttpError(400, '一天最多幾次要填整數');
      if (body.platinum_rank_multiplier_tenths !== undefined && body.platinum_rank_multiplier_tenths < 1) throw new HttpError(400, '加成至少是 1 倍');
      await saveSettings(env, Object.fromEntries(Object.entries(body).map(([key, value]) => [key, toUnits(value)])), viewer.id);
      const labels = new Map<string, string>(BATTERY_SETTINGS.flatMap(group => group.items.map((item): [string, string] => [item.key, item.label])));
      await logAdmin(env, viewer, '修改電池規則', Object.entries(body).map(([key, value]) => `${labels.get(key) || key}：${value}`).join('、'));
    }),

    route('GET', '/api/batteries/adjustments', 'owner', { query: page }, ({ env, query }) => adjustments(env, query.before)),
    route('GET', '/api/batteries/locked', 'owner', {}, async ({ env }) => {
      const { results } = await env.STARRY_ID_DB.prepare(`SELECT l.sourceUserId AS id,p.rank,p.rankAuditStatus FROM profiles p JOIN users u ON u.id=p.userId AND u.status='active'
        JOIN legacy_links l ON l.sourceApp='${APP_ID}' AND l.userId=p.userId WHERE p.rank IN (SELECT value FROM json_each(?)) AND p.rankApproved=0`).bind(LEADER_RANKS).all();
      const members = await people(env, results.map((row: any) => row.id));
      return { members: results.flatMap((row: any): LockedMember[] => members.has(row.id) ? [{ person: members.get(row.id)!, claimedRank: row.rank, pending: row.rankAuditStatus === 'pending' }] : []) };
    })
  ]
};

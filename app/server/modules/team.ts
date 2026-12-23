import { z } from 'zod';
import { route, type Module } from '../core/api';
import { logAdmin } from '../manage/log';
import { claimProfileReward } from '../members/profile';
import { answerSpouse, cancelSpouse, requestSpouse, unlinkSpouse } from '../members/spouse';
import { acceptInvite, listUplines, mergeUplines, myTeam, readInvite, uplineNames } from '../members/uplines';

const dealerId = z.string().trim().regex(/^\d{1,20}$/, '直銷商編號只能輸入數字');
const name = z.string().trim().min(1).max(100, '名字最多 100 個字');

export const team: Module = {
  name: 'team',
  routes: [
    route('GET', '/api/team', 'member', {}, ({ env, viewer }) => myTeam(env, viewer)),
    route('GET', '/api/team/upline-names', 'member', {}, ({ env }) => uplineNames(env)),

    route('POST', '/api/team/spouse', 'member', { body: z.object({ dealerId }) }, ({ env, viewer, body }) => requestSpouse(env, viewer, body.dealerId)),
    route('PUT', '/api/team/spouse', 'member', { body: z.object({ accept: z.boolean() }) }, ({ env, viewer, body }) => answerSpouse(env, viewer, body.accept)),
    route('DELETE', '/api/team/spouse', 'member', {}, ({ env, viewer }) => cancelSpouse(env, viewer)),
    route('POST', '/api/team/spouse/unlink', 'member', { body: z.object({ keep: z.enum(['me', 'partner']), newDealerId: dealerId.or(z.literal('')).default('') }) },
      ({ env, viewer, body }) => unlinkSpouse(env, viewer, body.keep, body.newDealerId)),

    route('GET', '/api/invites/:code', 'public', {}, ({ env, viewer, params }) => readInvite(env, viewer, params.code)),
    route('POST', '/api/invites/:code', 'member', {}, async ({ env, viewer, params }) => {
      const joined = await acceptInvite(env, viewer, params.code);
      await claimProfileReward(env, viewer);
      return joined;
    }),

    route('GET', '/api/uplines', 'staff', {}, async ({ env }) => ({ uplines: await listUplines(env) })),
    /** 沒有 target 是刪除；只有 target 是新增；兩個都有是改名或合併。 */
    route('PUT', '/api/uplines', 'staff', { body: z.object({
      kind: z.enum(['platinum', 'diamond']), names: z.array(name).max(200, '一次最多 200 個名字').default([]), target: name.or(z.literal('')).default('')
    }).refine(body => body.target || body.names.length, '請選擇名字') }, async ({ env, viewer, body: { kind, names, target } }) => {
      const result = await mergeUplines(env, viewer, kind, names, target);
      await logAdmin(env, viewer, `${!target ? '刪除' : names.length ? '合併或修改' : '新增'}上手${kind === 'platinum' ? '白金' : '鑽石'}名單`, [names.join('、'), target].filter(Boolean).join(' → '));
      return result;
    })
  ]
};

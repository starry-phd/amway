import { z } from 'zod';
import { HOME_APPS } from '../../shared/types';
import { route, type Module } from '../core/api';
import { uploadAvatar, useGoogleAvatar } from '../members/avatar';
import { randomMotto } from '../members/motto';
import { claimProfileReward, myProfile, saveProfile } from '../members/profile';

export const members: Module = {
  name: 'members',
  routes: [
    route('GET', '/api/me/profile', 'member', {}, ({ env, viewer }) => myProfile(env, viewer)),
    route('PUT', '/api/me/profile', 'member', { body: z.object({ values: z.record(z.string().max(60), z.string().max(2000, '內容太長')) }) }, ({ env, viewer, body }) => saveProfile(env, viewer, body.values)),
    route('POST', '/api/me/avatar', 'member', {}, async ({ env, viewer, request }) => {
      await uploadAvatar(env, viewer, request);
      return claimProfileReward(env, viewer);
    }),
    route('DELETE', '/api/me/avatar', 'member', {}, ({ env, viewer }) => useGoogleAvatar(env, viewer)),
    // 用桌面的 App 打開時記一次；已經記過就不寫入
    route('POST', '/api/me/home-app', 'member', { body: z.object({ device: z.enum(HOME_APPS) }) }, async ({ env, viewer, body }) => {
      await env.DB.prepare("UPDATE users SET homeApps=TRIM(homeApps||','||?1,',') WHERE id=?2 AND INSTR(homeApps,?1)=0").bind(body.device, viewer.id).run();
    }),
    route('GET', '/api/me/motto', 'member', {}, async () => ({ motto: await randomMotto() }))
  ]
};

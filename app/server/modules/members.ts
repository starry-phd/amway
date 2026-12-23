import { z } from 'zod';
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
    route('GET', '/api/me/motto', 'member', {}, async () => ({ motto: await randomMotto() }))
  ]
};

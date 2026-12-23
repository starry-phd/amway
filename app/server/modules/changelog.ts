import { z } from 'zod';
import type { Release } from '../../shared/changelog';
import { route, type Module } from '../core/api';
import type { Env } from '../core/env';
import { parseJson } from '../core/tracks';

const KEY = 'changelog';
const saved = async (env: Env) => parseJson<Release[]>(await env.DB.prepare('SELECT value FROM app_config WHERE key=?').bind(KEY).first('value'), []);
const save = (env: Env, releases: Release[]) =>
  env.DB.prepare('INSERT INTO app_config(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(KEY, JSON.stringify(releases)).run();

const releaseSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '請選擇日期'),
  title: z.string().trim().min(1, '請填寫標題').max(60, '標題最多 60 個字'),
  notes: z.array(z.string().trim().min(1).max(300, '每一項最多 300 個字')).min(1, '至少寫一項更新').max(40, '最多 40 項')
});

/** 超級管理員新增或改寫的更新紀錄；相同代碼會蓋過隨程式發布的內容，刪掉就恢復原本的。 */
export const changelog: Module = {
  name: 'changelog',
  routes: [
    route('GET', '/api/changelog', 'public', {}, async ({ env }) => ({ releases: await saved(env) })),
    route('PUT', '/api/changelog/:id', 'owner', { body: releaseSchema }, async ({ env, params, body }) => {
      const id = params.id.slice(0, 40);
      await save(env, [{ id, ...body }, ...(await saved(env)).filter(release => release.id !== id)]);
    }),
    route('DELETE', '/api/changelog/:id', 'owner', {}, async ({ env, params }) => {
      await save(env, (await saved(env)).filter(release => release.id !== params.id));
    })
  ]
};

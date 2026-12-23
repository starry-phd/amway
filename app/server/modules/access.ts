import { z } from 'zod';
import { route, type Module } from '../core/api';
import { HttpError, notFound } from '../core/http';
import { APPS } from '../ecosystem';
import { accessList, setAccess } from '../ecosystem/session';
import { logAdmin } from '../manage/log';

/** 後台：每位會員可以用哪些其他的繁星 App。回聲本身的停用在會員管理裡處理。 */
const apps = Object.entries(APPS).filter(([id]) => id !== 'echostars').map(([id, { label }]) => ({ id, label }));

export const access: Module = {
  name: 'access',
  routes: [
    route('GET', '/api/app-access', 'owner', {}, async ({ env }) => ({ apps, members: await accessList(env, apps.map(app => app.id)) })),
    route('PUT', '/api/app-access', 'owner', { body: z.object({ member: z.string().max(100), app: z.string().max(40), allowed: z.boolean() }) }, async ({ env, viewer, body }) => {
      if (!apps.some(app => app.id === body.app)) throw notFound('這個 App');
      if (body.member === viewer.centralId && !body.allowed) throw new HttpError(400, '不能關閉自己的使用權');
      await setAccess(env, body.member, body.app, body.allowed, viewer.centralId);
      const name = await env.STARRY_ID_DB.prepare('SELECT name FROM profiles WHERE userId=?').bind(body.member).first('name');
      await logAdmin(env, viewer, body.allowed ? '開放其他 App' : '關閉其他 App', name || '會員', apps.find(app => app.id === body.app)!.label);
    })
  ]
};

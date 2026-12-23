import type { Env } from './env';

export type Notice = { userId: string; type: string; title: string; message: string; link?: string; /** 相同來源只通知一次。 */ sourceId?: string };

export const noticeStatement = (env: Env, notice: Notice) =>
  env.DB.prepare(`INSERT INTO member_notifications(id,userId,type,title,message,createdAt,sourceId,link) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(sourceId) DO NOTHING`)
    .bind(`n-${crypto.randomUUID()}`, notice.userId, notice.type, notice.title, notice.message, Date.now(), notice.sourceId ?? null, notice.link ?? null);

export async function notify(env: Env, ...notices: Notice[]) {
  if (notices.length) await env.DB.batch(notices.map(notice => noticeStatement(env, notice)));
}

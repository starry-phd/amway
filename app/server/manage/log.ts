import type { Env } from '../core/env';
import type { Viewer } from '../core/viewer';

/** 後台動作一律留下紀錄：誰、什麼時候、對誰做了什麼。寫成一般人看得懂的文字，查的時候不必再對照代碼。 */
export async function logAdmin(env: Env, viewer: Pick<Viewer, 'id' | 'name'>, action: string, target: string, detail = '') {
  await env.DB.prepare('INSERT INTO admin_logs(id,actorId,actorName,action,target,detail,createdAt) VALUES(?,?,?,?,?,?,?)')
    .bind(crypto.randomUUID(), viewer.id, viewer.name, action, target.slice(0, 300), detail.slice(0, 1000), Date.now()).run();
}

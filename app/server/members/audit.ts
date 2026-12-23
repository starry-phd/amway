import { APP_ID, type Env } from '../core/env';

const short = (value: unknown) => String(value ?? '').trim().slice(0, 500);

/** 中央會員資料的修改紀錄：誰、什麼時候、把哪個欄位從什麼改成什麼。 */
export const audit = (env: Env, userId: string, by: string, field: string, before: unknown, after: unknown) =>
  env.STARRY_ID_DB.prepare('INSERT INTO profile_audit_logs(id,userId,appId,actorUserId,fieldName,oldValue,newValue,createdAt) VALUES(?,?,?,?,?,?,?,?)')
    .bind(crypto.randomUUID(), userId, APP_ID, by, field, short(before), short(after), Date.now());

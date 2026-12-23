/** 用正式資料庫的結構跑整個新伺服器。先塞舊資料再送第一個請求，就等於真的升級一次。 */
import { readFileSync } from 'node:fs';
import worker from '../../app/server/index';
import { FakeD1, FakeKV, FakeR2 } from './cloudflare';

const sql = (name: string) => readFileSync(new URL(`./${name}-schema.sql`, import.meta.url), 'utf8');
const hash = async (value: string) => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))).toString('hex');

export type TestMember = { id: string; name?: string; email?: string; rank?: string; approved?: boolean; role?: string; canUpload?: boolean; batteries?: number };

export async function testApp() {
  const db = new FakeD1(sql('echo'));
  const central = new FakeD1(sql('central'));
  const files = new FakeR2();
  const backups = new FakeR2();
  const env: any = {
    DB: db, STARRY_ID_DB: central, R2_BUCKET: files, BACKUP_BUCKET: backups, KV: new FakeKV(),
    ASSETS: { fetch: async (request: Request) => {
      const path = new URL(request.url).pathname;
      return path.startsWith('/assets/known') ? new Response('ok', { headers: { 'Content-Type': 'text/javascript' } })
        : new Response('<!doctype html><html><head><title>繁星回聲</title></head><body></body></html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    } }
  };
  const pending: Promise<unknown>[] = [];
  const background = { waitUntil: (promise: Promise<unknown>) => { pending.push(promise); }, passThroughOnException() {} };
  const jars = new Map<string, Map<string, string>>();

  const app = {
    db, central, files, backups, env,
    settled: async () => { while (pending.length) await pending.shift(); },
    async member({ id, name = id, email = `${id}@example.com`, rank = '無', approved = true, role = '繁星家人', canUpload = false, batteries }: TestMember) {
      const staff = role === '獎銜審核員' || role === '超級管理員';
      db.insert('users', { id, name, email, role, rank, approvedRank: rank, rankApproved: approved, isAdminUser: staff, canUpload, isContributor: canUpload });
      central.insert('users', { id, primaryEmail: email, status: 'active', createdAt: 1, updatedAt: 1 });
      central.insert('profiles', { userId: id, name, rank, approvedRank: rank, rankApproved: approved, rankAuditStatus: approved ? 'approved' : 'pending', createdAt: 1, updatedAt: 1 });
      central.insert('legacy_links', { sourceApp: 'echostars', sourceUserId: id, userId: id, importedAt: 1 });
      db.insert('auth_sessions', { tokenHash: await hash(token(id)), userId: id, expiresAt: Date.now() + 80 * 86400_000, createdAt: 1 });
      if (batteries !== undefined) {
        central.insert('battery_transactions', { id: `init-${id}`, userId: id, deltaUnits: batteries * 10, balanceAfterUnits: batteries * 10, type: 'initial', sourceApp: 'starry-id', description: '會員初始電池', uniqueKey: `global:initial:${id}`, createdAt: 1 });
        central.insert('battery_accounts', { userId: id, balanceUnits: batteries * 10, updatedAt: 1 });
      }
    },
    track(row: Record<string, any>) {
      db.insert('tracks', { title: row.id, speaker: '講師', audioUrl: `/api/r2/file/uploads%2F${row.id}.mp3`, uploaderId: 'owner', uploadDate: '2026-10-02', durationSeconds: 100, categories: '["事業"]', keywords: '[]', likedBy: '[]', ratings: '{}', ...row });
    },
    /** as：會員代碼，或任意名稱代表一位訪客（會保留 Cookie）。 */
    async call(method: string, path: string, { as = 'guest', body, headers = {}, host = 'https://echo.starry.phd' }: { as?: string; body?: unknown; headers?: Record<string, string>; host?: string } = {}) {
      const isMember = Boolean(db.rows('SELECT 1 FROM users WHERE id=?', as).length);
      const jar = jars.get(as) ?? new Map(isMember ? [['echostars_session', token(as)]] : []);
      jars.set(as, jar);
      const response = await worker.fetch(new Request(host + path, {
        method, body: body === undefined ? undefined : typeof body === 'string' || body instanceof FormData || body instanceof Uint8Array ? body as BodyInit : JSON.stringify(body),
        headers: { ...(method === 'GET' ? {} : { Origin: host }), Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...headers }
      }), env, background);
      for (const line of response.headers.getSetCookie()) { const [pair] = line.split(';'); const at = pair.indexOf('='); jar.set(pair.slice(0, at), pair.slice(at + 1)); }
      const text = await response.clone().text();
      let data: any; try { data = JSON.parse(text); } catch { data = text; }
      return { status: response.status, data, headers: response.headers, response };
    }
  };
  return app;
}
export type TestApp = Awaited<ReturnType<typeof testApp>>;
export const token = (id: string) => `session-token-for-${id}-0123456789abcdef`;

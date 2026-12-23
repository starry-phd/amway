/**
 * 備份：錄音、封面、逐字稿複製到另一個儲存桶，資料庫每天匯出一份。
 * - 原檔被誤刪時，備份那份不會跟著刪。
 * - 費用：R2 每月 10 GB 免費，超過才收錢。原檔加備份到 9 GB 就停止備份新檔，不會自動產生費用；
 *   狀態寫在 app_config 的 backup，後台總覽會提醒。
 */
type Bucket = any;
export type BackupEnv = { DB?: any; STARRY_ID_DB?: any; R2_BUCKET?: Bucket; BACKUP_BUCKET?: Bucket };

const FILE_PREFIX = 'echo-files/';
const DATABASE_PREFIX = 'echo-d1/';
const KEEP_DAYS = 30;
/** 其他專案的儲存桶還有約 0.5 GB，留一點餘裕。 */
const FREE_BYTES = 9_000_000_000;
/**
 * 登入憑證與推播私鑰不進備份：還原時大家重新登入就好，外流的風險比較小。
 * downloadstarry_* 是繁星捕手的工作資料，由它自己負責。
 */
const SKIPPED_TABLES = /^(auth_sessions|external_app_auth_codes|starry_app_auth_codes|app_access_tokens|starry_push_vapid|downloadstarry_.*)$/;

async function listAll(bucket: Bucket, prefix: string) {
  const objects: any[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    objects.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return objects;
}

/** 每次只搬一小批，沒搬完的下一輪接著搬；回傳還剩幾個。 */
export async function backupFiles(env: BackupEnv, maxBytes = 400_000_000, freeBytes = FREE_BYTES): Promise<{ copied: number; left: number; full: boolean }> {
  if (!env.R2_BUCKET || !env.BACKUP_BUCKET) return { copied: 0, left: 0, full: false };
  const [source, saved] = await Promise.all([listAll(env.R2_BUCKET, ''), listAll(env.BACKUP_BUCKET, FILE_PREFIX)]);
  const sizes = new Map(saved.map(object => [object.key.slice(FILE_PREFIX.length), `${object.size}:${object.uploaded?.getTime?.() ?? 0}`]));
  const stale = source.filter(object => {
    const [size, at] = (sizes.get(object.key) || '').split(':').map(Number);
    return size !== object.size || at < (object.uploaded?.getTime?.() ?? 0);
  });
  let copied = 0;
  let bytes = 0;
  let full = false;
  let room = freeBytes - [...source, ...saved].reduce((total, object) => total + object.size, 0);
  for (const object of stale) {
    if (copied && bytes + object.size > maxBytes) break;
    if (object.size > room) { full = true; break; }
    const file = await env.R2_BUCKET.get(object.key);
    if (!file) continue;
    await env.BACKUP_BUCKET.put(FILE_PREFIX + object.key, file.body, { httpMetadata: file.httpMetadata });
    copied += 1;
    bytes += object.size;
    room -= object.size;
  }
  return { copied, left: stale.length - copied, full };
}

const taiwanDay = (at: number) => new Date(at + 8 * 3600_000).toISOString().slice(0, 10);
const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** 一天一份，內容是建表語法與逐列 JSON（gzip）。當天已有就略過。 */
export async function backupDatabase(db: any, bucket: Bucket, name: string, now = Date.now()): Promise<string | null> {
  if (!db || !bucket) return null;
  const day = taiwanDay(now);
  const prefix = `${DATABASE_PREFIX}${name}/`;
  const key = `${prefix}${day}.ndjson.gz`;
  if (await bucket.head(key)) return null;

  const schema = (await db.prepare("SELECT type,name,tbl_name AS tableName,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all()).results as any[];
  const lines = [JSON.stringify({ format: 1, day, schema })];
  for (const { type, name: table } of schema) {
    if (type !== 'table' || SKIPPED_TABLES.test(table)) continue;
    let last = -1;
    while (true) {
      const rows = (await db.prepare(`SELECT rowid AS _rowid, * FROM ${quote(table)} WHERE rowid > ? ORDER BY rowid LIMIT 500`).bind(last).all()).results as any[];
      for (const { _rowid, ...row } of rows) lines.push(JSON.stringify({ table, row }));
      if (rows.length < 500) break;
      last = Number(rows.at(-1)!._rowid);
    }
  }
  const zipped = await new Response(new Blob([lines.join('\n')]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  await bucket.put(key, zipped, { httpMetadata: { contentType: 'application/gzip' } });

  const oldest = `${prefix}${taiwanDay(now - KEEP_DAYS * 86400_000)}`;
  const expired = (await listAll(bucket, prefix)).map(object => object.key).filter(name => name < oldest);
  if (expired.length) await bucket.delete(expired);
  return key;
}

export async function runBackup(env: BackupEnv) {
  const report: Record<string, unknown> = {};
  for (const [name, db] of [['echoes_db', env.DB], ['starry_id_db', env.STARRY_ID_DB]] as const) {
    try { report[name] = await backupDatabase(db, env.BACKUP_BUCKET, name); } catch (error) { console.error('backup database failed', name, error); }
  }
  try {
    report.files = await backupFiles(env);
    await env.DB.prepare("INSERT INTO app_config(key,value) VALUES('backup',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify({ ...report.files as object, at: Date.now() })).run();
  } catch (error) { console.error('backup files failed', error); }
  console.log('backup', JSON.stringify(report));
}

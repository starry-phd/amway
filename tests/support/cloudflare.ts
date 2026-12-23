/** 測試用的 Cloudflare 環境：D1 用 node:sqlite，R2 與 KV 用記憶體。行為照正式環境，包含參數上限 100 個。 */
import { DatabaseSync } from 'node:sqlite';
import { watch } from './plans';

class Statement {
  private values: any[] = [];
  constructor(private readonly sqlite: DatabaseSync, readonly sql: string) {}
  bind(...values: any[]) {
    if (values.length > 100) throw new Error('D1_ERROR: too many SQL variables');
    if (values.some(value => value === undefined)) throw new Error("D1_TYPE_ERROR: Type 'undefined' not supported");
    const next = new Statement(this.sqlite, this.sql);
    next.values = values.map(value => typeof value === 'boolean' ? Number(value) : value);
    return next;
  }
  /** quiet：資料庫升級只跑一次，不檢查查詢計畫。 */
  execute(quiet = false) {
    if (!quiet) watch(this.sqlite, this.sql);
    const statement = this.sqlite.prepare(this.sql);
    if (statement.columns().length) {
      const results = statement.all(...this.values).map(row => ({ ...row }));
      const changes = /^\s*(insert|update|delete|replace)/i.test(this.sql) ? results.length : 0;
      return { success: true, results, meta: { changes } };
    }
    const { changes } = statement.run(...this.values);
    return { success: true, results: [] as any[], meta: { changes: Number(changes) } };
  }
  async all() { return this.execute(); }
  async run() { return this.execute(); }
  async raw() { return this.execute().results.map(row => Object.values(row)); }
  async first(column?: string) {
    const row = this.execute().results[0] ?? null;
    return column && row ? row[column] : row;
  }
}

export class FakeD1 {
  readonly sqlite = new DatabaseSync(':memory:');
  queries = 0;
  constructor(schema = '') { if (schema) this.sqlite.exec(schema); }
  prepare(sql: string) { this.queries += 1; return new Statement(this.sqlite, sql); }
  async batch(statements: Statement[]) {
    const upgrading = statements.some(({ sql }) => sql.includes('app_migrations'));
    this.sqlite.exec('BEGIN');
    try {
      const results = statements.map(statement => statement.execute(upgrading));
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }
  async exec(sql: string) { this.sqlite.exec(sql); }
  /** 測試裡直接塞資料用。 */
  insert(table: string, row: Record<string, any>) {
    const keys = Object.keys(row);
    this.sqlite.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
      .run(...keys.map(key => typeof row[key] === 'boolean' ? Number(row[key]) : row[key]));
  }
  rows(sql: string, ...values: any[]) { return this.sqlite.prepare(sql).all(...values).map(row => ({ ...row })) as any[]; }
}

export class FakeR2 {
  readonly files = new Map<string, { bytes: Uint8Array; httpMetadata: any; customMetadata: any; uploaded: Date }>();
  private describe(key: string) {
    const file = this.files.get(key)!;
    return {
      key, size: file.bytes.length, uploaded: file.uploaded, etag: `e${file.bytes.length}`, httpEtag: `"e${file.bytes.length}"`,
      httpMetadata: file.httpMetadata, customMetadata: file.customMetadata,
      writeHttpMetadata(headers: Headers) { if (file.httpMetadata?.contentType) headers.set('Content-Type', file.httpMetadata.contentType); }
    };
  }
  async head(key: string) { return this.files.has(key) ? this.describe(key) : null; }
  async get(key: string, options: any = {}) {
    const file = this.files.get(key);
    if (!file) return null;
    let bytes = file.bytes;
    let range: any;
    const header = options.range instanceof Headers ? options.range.get('Range') : null;
    const match = header?.match(/^bytes=(\d*)-(\d*)$/);
    if (match || options.range?.offset !== undefined) {
      const offset = match ? (match[1] ? Number(match[1]) : Math.max(0, bytes.length - Number(match[2]))) : options.range.offset;
      const end = match ? (match[1] && match[2] ? Number(match[2]) + 1 : bytes.length) : offset + (options.range.length ?? bytes.length - offset);
      range = { offset, length: Math.min(end, bytes.length) - offset };
      bytes = bytes.slice(offset, offset + range.length);
    }
    return {
      ...this.describe(key), range, body: new Blob([bytes as any]).stream(),
      arrayBuffer: async () => bytes.slice().buffer, text: async () => new TextDecoder().decode(bytes),
      json: async () => JSON.parse(new TextDecoder().decode(bytes))
    };
  }
  async put(key: string, value: any, options: any = {}) {
    const bytes = new Uint8Array(await new Response(value).arrayBuffer());
    this.files.set(key, { bytes, httpMetadata: options.httpMetadata, customMetadata: options.customMetadata, uploaded: new Date() });
    return this.describe(key);
  }
  async delete(keys: string | string[]) { for (const key of [keys].flat()) this.files.delete(key); }
  /** 分段上傳：完成前看不到檔案，段落的 etag 不對或少一段都會失敗。 */
  readonly multiparts = new Map<string, { key: string; options: any; parts: Map<number, Uint8Array> }>();
  async createMultipartUpload(key: string, options: any = {}) {
    const uploadId = `multipart-${this.multiparts.size + 1}`;
    this.multiparts.set(uploadId, { key, options, parts: new Map() });
    return this.resumeMultipartUpload(key, uploadId);
  }
  resumeMultipartUpload(key: string, uploadId: string) {
    const find = () => {
      const upload = this.multiparts.get(uploadId);
      if (upload?.key !== key) throw new Error('The specified multipart upload does not exist.');
      return upload;
    };
    return {
      key, uploadId,
      uploadPart: async (partNumber: number, value: any) => {
        const bytes = new Uint8Array(await new Response(value).arrayBuffer());
        find().parts.set(partNumber, bytes);
        return { partNumber, etag: `p${partNumber}-${bytes.length}` };
      },
      complete: async (parts: { partNumber: number; etag: string }[]) => {
        const upload = find();
        const pieces = parts.map(({ partNumber, etag }) => {
          const bytes = upload.parts.get(partNumber);
          if (!bytes || etag !== `p${partNumber}-${bytes.length}`) throw new Error('One or more of the specified parts could not be found.');
          return bytes;
        });
        this.multiparts.delete(uploadId);
        return this.put(key, new Blob(pieces as any), upload.options);
      },
      abort: async () => { this.multiparts.delete(uploadId); }
    };
  }
  async list({ prefix = '', limit = 1000, cursor = '' }: any = {}) {
    const keys = [...this.files.keys()].filter(key => key.startsWith(prefix) && key > cursor).sort();
    const page = keys.slice(0, limit);
    return { objects: page.map(key => this.describe(key)), truncated: keys.length > limit, cursor: keys.length > limit ? page.at(-1) : undefined };
  }
}

export class FakeKV {
  readonly data = new Map<string, string>();
  async get(key: string, type?: any) { const value = this.data.get(key) ?? null; return value && (type === 'json' || type?.type === 'json') ? JSON.parse(value) : value; }
  async put(key: string, value: string) { this.data.set(key, String(value)); }
  async delete(key: string) { this.data.delete(key); }
}

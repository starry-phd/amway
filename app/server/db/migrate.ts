import type { Env } from '../core/env';
import { core } from './core';
import { catalog } from './catalog';
import { central } from './central';
import { discussion } from './discussion';
import { listening } from './listening';
import { members } from './members';
import { studio } from './studio';
import { transcripts } from './transcripts';

/**
 * 資料庫升級：依序執行、每一步只做一次、整步成功才算數。
 * 只新增，不刪除也不改名，所以萬一要退回舊版，舊程式仍然讀得到自己的資料。
 */
export type Migration = { id: string; sql: string[]; on?: 'central' };

const ALL: Migration[] = [...core, ...catalog, ...discussion, ...listening, ...members, ...studio, ...transcripts, ...central];

const ready = new WeakMap<object, Promise<void>>();

export function migrate(env: Env): Promise<void> {
  let task = ready.get(env.DB);
  if (!task) {
    task = apply(env.DB, ALL, env.STARRY_ID_DB);
    ready.set(env.DB, task);
    task.catch(() => ready.delete(env.DB));
  }
  return task;
}

async function applied(db: any): Promise<Set<string>> {
  const { results } = await db.prepare("SELECT name FROM app_migrations WHERE name LIKE 'v4:%'").all();
  return new Set(results.map((row: any) => row.name));
}

export async function apply(db: any, migrations: Migration[], centralDb?: any) {
  const done = await applied(db);
  for (const { id, sql, on } of migrations) {
    const name = `v4:${id}`;
    if (done.has(name)) continue;
    try {
      if (on === 'central') await centralDb.batch(sql.map(statement => centralDb.prepare(statement)));
      await db.batch([...(on === 'central' ? [] : sql).map(statement => db.prepare(statement)), db.prepare('INSERT INTO app_migrations(name) VALUES(?)').bind(name)]);
    } catch (error) {
      // 另一個節點可能同時在做同一步；它做完了就沒事。
      if (!(await applied(db)).has(name)) throw error;
    }
  }
}

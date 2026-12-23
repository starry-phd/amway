import type { Env } from '../core/env';

/** 哪些資料表有這個欄位。直接看資料庫結構，之後新增的功能不必回來改刪除的程式。 */
export async function tablesWith(env: Env, column: string): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' AND INSTR(sql,?)>0").bind(column).all();
  return results.filter((row: any) => new RegExp(`\\b${column}\\b`).test(row.sql)).map((row: any) => row.name);
}

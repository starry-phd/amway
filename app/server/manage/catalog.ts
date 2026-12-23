import type { KeywordRow } from '../../shared/manage';
import type { Env } from '../core/env';
import { HttpError, notFound } from '../core/http';
import type { Viewer } from '../core/viewer';
import { logAdmin } from './log';

/**
 * 把錄音裡的分類或關鍵字換成新名字；target 是空字串就是移除。
 * 一句 SQL 改完所有錄音：順序不變，改名後和原有的重複時只留一個。
 */
const replaceNames = (env: Env, column: 'categories' | 'keywords', names: string, target: string) => env.DB.prepare(`UPDATE tracks SET ${column}=(
    SELECT json_group_array(name) FROM (SELECT name FROM (SELECT CASE WHEN value IN (SELECT value FROM json_each(?1)) THEN ?2 ELSE value END AS name,CAST(key AS INTEGER) AS position FROM json_each(tracks.${column}))
      WHERE name<>'' GROUP BY name ORDER BY MIN(position)))
  WHERE json_valid(${column}) AND EXISTS(SELECT 1 FROM json_each(tracks.${column}) WHERE value IN (SELECT value FROM json_each(?1)))`).bind(names, target);

const categoryExists = async (env: Env, name: string) => Boolean(await env.DB.prepare('SELECT 1 AS ok FROM categories WHERE name=?').bind(name).first());

export async function addCategory(env: Env, viewer: Viewer, name: string) {
  if (await categoryExists(env, name)) throw new HttpError(409, '已經有這個分類了');
  // createdAt 同時是排列順序，新的排在最後
  await env.DB.prepare('INSERT OR IGNORE INTO categories(name,createdAt) VALUES(?1,(SELECT MAX(?2,COALESCE(MAX(createdAt),0)+1) FROM categories))').bind(name, Date.now()).run();
  await logAdmin(env, viewer, '新增分類', name);
}

export async function renameCategory(env: Env, viewer: Viewer, name: string, next: string) {
  if (!await categoryExists(env, name)) throw notFound('這個分類');
  if (name === next) return;
  if (await categoryExists(env, next)) throw new HttpError(409, '已經有這個分類了');
  const [, changed] = await env.DB.batch([env.DB.prepare('UPDATE categories SET name=? WHERE name=?').bind(next, name), replaceNames(env, 'categories', JSON.stringify([name]), next)]);
  await logAdmin(env, viewer, '修改分類名稱', `${name} → ${next}`, `${changed.meta.changes} 場錄音`);
}

export async function removeCategory(env: Env, viewer: Viewer, name: string) {
  if (!await categoryExists(env, name)) throw notFound('這個分類');
  const [, changed] = await env.DB.batch([env.DB.prepare('DELETE FROM categories WHERE name=?').bind(name), replaceNames(env, 'categories', JSON.stringify([name]), '')]);
  await logAdmin(env, viewer, '刪除分類', name, `${changed.meta.changes} 場錄音`);
}

export async function orderCategories(env: Env, viewer: Viewer, names: string[]) {
  const base = Date.now() - names.length;
  await env.DB.prepare('UPDATE categories SET createdAt=?1+j.key FROM json_each(?2) j WHERE categories.name=j.value').bind(base, JSON.stringify(names)).run();
  await logAdmin(env, viewer, '調整分類順序', names.join('、'));
}

export async function keywordRows(env: Env): Promise<KeywordRow[]> {
  const { results } = await env.DB.prepare(`SELECT name,SUM(used) AS count FROM (
      SELECT j.value AS name,1 AS used FROM tracks t,json_each(CASE WHEN json_valid(t.keywords) THEN t.keywords ELSE '[]' END) j UNION ALL SELECT name,0 FROM keyword_catalog)
    WHERE TRIM(name)<>'' GROUP BY name ORDER BY count DESC,name`).all();
  return results;
}

/** 合併、改名（target 有值）或刪除（target 空字串）關鍵字，所有錄音一起改；是誰加的也跟著搬。 */
export async function mergeKeywords(env: Env, viewer: Viewer, names: string[], target: string) {
  const old = JSON.stringify(names.filter(name => name !== target));
  const now = Date.now();
  const [, changed] = await env.DB.batch([
    env.DB.prepare(`UPDATE tracks SET keywordMeta=(SELECT json_group_object(name,json(value)) FROM (SELECT CASE WHEN key IN (SELECT value FROM json_each(?1)) THEN ?2 ELSE key END AS name,value FROM json_each(tracks.keywordMeta)
        WHERE type='object' ORDER BY key=?2) WHERE name<>'')
      WHERE json_valid(keywordMeta) AND EXISTS(SELECT 1 FROM json_each(tracks.keywordMeta) WHERE key IN (SELECT value FROM json_each(?1)))`).bind(old, target),
    replaceNames(env, 'keywords', old, target),
    env.DB.prepare('DELETE FROM keyword_catalog WHERE name IN (SELECT value FROM json_each(?))').bind(old),
    ...(target ? [env.DB.prepare('INSERT OR IGNORE INTO keyword_catalog(name,createdAt) VALUES(?,?)').bind(target, now)] : [])
  ]);
  await logAdmin(env, viewer, !target ? '刪除關鍵字' : names.length > 1 ? '合併關鍵字' : '修改關鍵字', names.join('、'), `${target ? `改成「${target}」，` : ''}${changed.meta.changes} 場錄音`);
  return { changed: changed.meta.changes as number };
}

import { z } from 'zod';
import { ownsTrack } from '../../shared/access';
import { toBatteries } from '../../shared/battery';
import { cleanKeyword, MAX_KEYWORD_LENGTH, MAX_KEYWORDS, type Category, type TrackKeyword } from '../../shared/catalog';
import { route, type Module } from '../core/api';
import type { Env } from '../core/env';
import { forbidden, HttpError, notFound } from '../core/http';
import { reward, type LedgerEntry } from '../core/ledger';
import { getSettings } from '../core/settings';
import { accessOf, openPlayable, openTrack, parseJson } from '../core/tracks';
import type { Viewer } from '../core/viewer';
import { drawLucky, hiddenSpeakers } from '../rewards/lucky';

const on = z.object({ on: z.boolean() });
const keyword = z.object({ keyword: z.string('請輸入關鍵字').transform(cleanKeyword).pipe(z.string().min(1, '請輸入關鍵字').max(MAX_KEYWORD_LENGTH, `關鍵字最多 ${MAX_KEYWORD_LENGTH} 個字`)) });

/** 給互動獎勵，回傳這次拿到幾顆；領過、到上限或訪客都沒有。 */
async function earn(env: Env, viewer: Viewer | null, entry: Omit<LedgerEntry, 'account'>): Promise<{ reward?: number }> {
  const result = viewer && await reward(env, viewer, { sourceId: entry.trackId, actor: viewer.id, ...entry });
  return result?.status === 'applied' ? { reward: toBatteries(result.units) } : {};
}

// 內容壞掉的舊欄位當作空的，不讓一筆壞資料擋住整個功能
const LIST = "CASE WHEN json_valid(keywords) THEN keywords ELSE '[]' END";
const META = "CASE WHEN json_valid(keywordMeta) THEN keywordMeta ELSE '{}' END";

function keywordsOf(row: any, viewer: Viewer): TrackKeyword[] {
  const meta = parseJson<Record<string, { creatorId?: string }>>(row.keywordMeta, {});
  const all = viewer.role === 'owner' || ownsTrack(viewer, accessOf(row));
  return parseJson<string[]>(row.keywords, []).map(name => ({ name, removable: all || meta[name]?.creatorId === viewer.id }));
}

export const catalog: Module = {
  name: 'catalog',
  routes: [
    route('GET', '/api/categories', 'public', {}, async ({ env, viewer }): Promise<{ categories: Category[] }> => {
      const staff = Boolean(viewer && viewer.role !== 'member');
      // 兩張表各讀一遍再合起來算；寫成「每個分類各數一次」會把錄音重讀十幾遍
      const [categories, tracks] = await env.DB.batch([
        env.DB.prepare('SELECT name FROM categories ORDER BY COALESCE(createdAt,0),name'),
        env.DB.prepare('SELECT categories FROM tracks WHERE ?1 OR COALESCE(authorizedOnlyVisible,0)=0').bind(staff)
      ]);
      const count = new Map<string, number>();
      for (const track of tracks.results) for (const name of new Set([parseJson<any>(track.categories, [])].flat())) count.set(name, (count.get(name) || 0) + 1);
      return { categories: categories.results.map(({ name }: any) => ({ name, count: count.get(name) || 0 })) };
    }),

    // 先發獎勵再記錄：中途失敗時使用者會再按一次，帳本的鑰匙保證不會重複發。
    route('PUT', '/api/tracks/:id/like', 'public', { body: on }, async context => {
      const { env, viewer, params: { id }, body } = context;
      const { row, access } = await openTrack(context, id);
      if (!body.on) {
        await env.DB.prepare('DELETE FROM track_likes WHERE trackId=? AND actor=?').bind(id, await context.reader()).run();
        return {};
      }
      const earned = access === 'play' && !row.likedByMe && viewer ? await earn(env, viewer, {
        units: (await getSettings(env)).like_reward_units, type: 'like_reward', key: `like:${viewer.id}:${id}`, description: `首次按讚錄音：${row.title}`, trackId: id
      }) : {};
      await env.DB.prepare('INSERT OR IGNORE INTO track_likes(trackId,actor,createdAt) VALUES(?,?,?)').bind(id, await context.actor(), Date.now()).run();
      return earned;
    }),

    route('PUT', '/api/tracks/:id/favorite', 'member', { body: on }, async context => {
      const { env, viewer, params: { id }, body } = context;
      await openTrack(context, id);
      await (body.on
        ? env.DB.prepare('INSERT OR IGNORE INTO track_favorites(trackId,userId,createdAt) VALUES(?,?,?)').bind(id, viewer.id, Date.now())
        : env.DB.prepare('DELETE FROM track_favorites WHERE trackId=? AND userId=?').bind(id, viewer.id)).run();
      return {};
    }),

    route('PUT', '/api/tracks/:id/rating', 'public', { body: z.object({ score: z.number('請選 1 到 5 顆星').int('請選 1 到 5 顆星').min(1, '請選 1 到 5 顆星').max(5, '請選 1 到 5 顆星') }) }, async context => {
      const { env, viewer, params: { id }, body } = context;
      const { row } = await openPlayable(context, id);
      const earned = viewer && !row.myScore ? await earn(env, viewer, {
        units: (await getSettings(env)).rating_reward_units, type: 'rating_reward', key: `rating:${viewer.id}:${id}`, description: `首次評價錄音：${row.title}`, trackId: id
      }) : {};
      await env.DB.prepare('INSERT INTO track_ratings(trackId,actor,score,createdAt) VALUES(?,?,?,?) ON CONFLICT(trackId,actor) DO UPDATE SET score=excluded.score')
        .bind(id, await context.actor(), body.score, Date.now()).run();
      return earned;
    }),

    route('GET', '/api/tracks/:id/keywords', 'member', {}, async context => {
      const { row } = await openTrack(context, context.params.id);
      return { keywords: keywordsOf(row, context.viewer) };
    }),
    // 新增與刪除都在一句 SQL 裡完成，兩個人同時加也不會蓋掉對方的。
    route('POST', '/api/tracks/:id/keywords', 'member', { body: keyword }, async context => {
      const { env, viewer, params: { id }, body } = context;
      await openPlayable(context, id);
      const saved = await env.DB.prepare(`UPDATE tracks SET keywords=json_insert(${LIST},'$[#]',?2),keywordMeta=json_patch(${META},json_object(?2,json_object('creatorId',?3,'createdAt',?4)))
        WHERE id=?1 AND json_array_length(${LIST})<${MAX_KEYWORDS} AND NOT EXISTS(SELECT 1 FROM json_each(${LIST}) WHERE LOWER(TRIM(value))=LOWER(?2)) RETURNING id`)
        .bind(id, body.keyword, viewer.id, Date.now()).first();
      const { row } = await openTrack(context, id);
      const keywords = keywordsOf(row, viewer);
      if (!saved) {
        if (keywords.some(({ name }) => name.trim().toLowerCase() === body.keyword.toLowerCase())) throw new HttpError(409, '已經有這個關鍵字了');
        throw new HttpError(400, `每場錄音最多 ${MAX_KEYWORDS} 個關鍵字`);
      }
      const settings = await getSettings(env);
      return {
        keywords,
        ...await earn(env, viewer, {
          units: settings.keyword_reward_units, cap: { units: settings.keyword_reward_cap_units, types: ['keyword_reward'] }, type: 'keyword_reward',
          key: `keyword:${viewer.id}:${id}:${body.keyword.toLocaleLowerCase('zh-Hant')}`, description: `新增關鍵字「${body.keyword}」`, trackId: id
        })
      };
    }),
    route('DELETE', '/api/tracks/:id/keywords', 'member', { body: z.object({ keyword: z.string() }) }, async context => {
      const { env, viewer, params: { id }, body } = context;
      const target = keywordsOf((await openTrack(context, id)).row, viewer).find(({ name }) => name === body.keyword);
      if (!target) throw notFound('這個關鍵字');
      if (!target.removable) throw forbidden('只能刪除自己加的關鍵字');
      await env.DB.prepare(`UPDATE tracks SET keywords=(SELECT json_group_array(value) FROM (SELECT value FROM json_each(${LIST}) WHERE value<>?2 ORDER BY key)),
        keywordMeta=json_patch(${META},json_object(?2,NULL)) WHERE id=?1`).bind(id, body.keyword).run();
      return { keywords: keywordsOf((await openTrack(context, id)).row, viewer) };
    }),

    // 訪客也能呼叫（回空清單），首頁才能和錄音清單同時讀取，不必先等登入狀態。
    route('GET', '/api/hidden-speakers', 'public', {}, async ({ env, viewer }) => ({ speakers: await hiddenSpeakers(env, viewer) })),
    route('PUT', '/api/hidden-speakers', 'member', { body: z.object({ name: z.string().trim().min(1).max(100), hidden: z.boolean() }) }, async ({ env, viewer, body: { name, hidden } }) => {
      if (hidden) {
        if (!await env.DB.prepare('SELECT 1 AS ok FROM track_speakers WHERE speakerName=? LIMIT 1').bind(name).first()) throw notFound('這位講師');
        await env.DB.prepare('INSERT OR IGNORE INTO user_hidden_speakers(userId,speakerName,createdAt) VALUES(?,?,?)').bind(viewer.id, name, Date.now()).run();
      } else await env.DB.prepare('DELETE FROM user_hidden_speakers WHERE userId=? AND speakerName=?').bind(viewer.id, name).run();
      return { speakers: await hiddenSpeakers(env, viewer) };
    }),

    route('POST', '/api/lucky', 'public', { body: z.object({ operationId: z.string().regex(/^[\w-]{8,64}$/) }) }, async context =>
      drawLucky(context.env, context.viewer, await context.reader(), context.body.operationId))
  ]
};

import { z } from 'zod';
import { cleanKeyword, MAX_KEYWORD_LENGTH } from '../../shared/catalog';
import { REPORTS, toCsv, type AdminLogPage, type ReportName } from '../../shared/manage';
import { parseBirthday } from '../../shared/numerology';
import { CENTERS, RESIDENCES } from '../../shared/options';
import { RANKS } from '../../shared/ranks';
import { DELETE_WORD } from '../../shared/studio';
import { DAY } from '../../shared/time';
import { route, type Module } from '../core/api';
import { notFound } from '../core/http';
import { addCategory, keywordRows, mergeKeywords, orderCategories, removeCategory, renameCategory } from '../manage/catalog';
import { logAdmin } from '../manage/log';
import { changeMember, changeMembers, memberDetail, memberRows, removalPreview, removeMember } from '../manage/members';
import { decideRank, rankRequests } from '../manage/ranks';
import { memberExport, overview, report } from '../manage/reports';

export { logAdmin };

const rank = z.enum(RANKS, '請選擇獎銜');
const center = z.union([z.enum(CENTERS), z.literal('')], '請從選單選擇中心');
const text = (max: number) => z.string().transform(value => value.replace(/\s+/g, ' ').trim()).pipe(z.string().max(max, `最多 ${max} 個字`));
const categoryName = text(20).pipe(z.string().min(1, '請輸入分類名稱'));
const ids = z.array(z.string().max(100)).min(1, '請先選擇會員').max(1000);
const change = z.object({
  role: z.enum(['member', 'auditor']), canUpload: z.boolean(), canEditTranscripts: z.boolean(), blocked: z.boolean(), rank,
  profile: z.object({
    name: text(50).pipe(z.string().min(1, '請填寫姓名')), amwayId: z.string().trim().regex(/^\d{0,20}$/, '直銷商編號只能是數字'), phone: text(30),
    residence: z.union([z.enum(RESIDENCES), z.literal('')], '請從選單選擇居住地'), center,
    birthday: z.string().refine(value => !value || parseBirthday(value) === value, '生日的日期不正確')
  }).partial()
}).partial();

export const manage: Module = {
  name: 'manage',
  routes: [
    route('GET', '/api/manage/overview', 'staff', {}, ({ env, viewer }) => overview(env, viewer)),

    route('GET', '/api/manage/ranks', 'staff', {}, async ({ env, viewer }) => ({ requests: await rankRequests(env, viewer) })),
    route('POST', '/api/manage/ranks/:id/approve', 'staff', { body: z.object({ claimed: z.string(), rank }) }, ({ env, viewer, params, body }) => decideRank(env, viewer, params.id, body)),
    route('POST', '/api/manage/ranks/:id/reject', 'staff', { body: z.object({ claimed: z.string(), reason: text(200).pipe(z.string().min(1, '請告訴會員要修改什麼')) }) }, ({ env, viewer, params, body }) =>
      decideRank(env, viewer, params.id, body)),

    route('GET', '/api/manage/members', 'staff', {}, async ({ env, viewer }) => ({ members: await memberRows(env, viewer.role === 'owner') })),
    route('GET', '/api/manage/members/:id', 'owner', {}, ({ env, params }) => memberDetail(env, params.id)),
    route('PUT', '/api/manage/members/:id', 'owner', { body: change }, async ({ env, viewer, params, body }) => {
      await changeMember(env, viewer, params.id, body);
      return memberDetail(env, params.id);
    }),
    route('PUT', '/api/manage/members', 'owner', { body: z.object({ ids, change: z.object({ center, canUpload: z.boolean() }).partial() }) }, async ({ env, viewer, body }) =>
      ({ changed: await changeMembers(env, viewer, body.ids, body.change) })),
    route('GET', '/api/manage/members/:id/removal', 'owner', {}, ({ env, params }) => removalPreview(env, params.id)),
    route('DELETE', '/api/manage/members/:id', 'owner', { body: z.object({ confirm: z.literal(DELETE_WORD, `請輸入「${DELETE_WORD}」確認`) }) }, ({ env, viewer, params }) => removeMember(env, viewer, params.id)),
    // 名冊有電話和 Email，誰匯出過要留下紀錄
    route('POST', '/api/manage/members/export', 'owner', { body: z.object({ ids }) }, async ({ env, viewer, body }) => {
      const table = await memberExport(env, body.ids);
      await logAdmin(env, viewer, '匯出會員名冊', `${table.rows.length} 位會員`);
      return { csv: toCsv(table) };
    }),

    route('POST', '/api/manage/categories', 'owner', { body: z.object({ name: categoryName }) }, ({ env, viewer, body }) => addCategory(env, viewer, body.name)),
    route('PUT', '/api/manage/categories', 'owner', { body: z.object({ order: z.array(z.string().max(100)).max(200) }) }, ({ env, viewer, body }) => orderCategories(env, viewer, body.order)),
    route('PUT', '/api/manage/categories/:name', 'owner', { body: z.object({ name: categoryName }) }, ({ env, viewer, params, body }) => renameCategory(env, viewer, params.name, body.name)),
    route('DELETE', '/api/manage/categories/:name', 'owner', {}, ({ env, viewer, params }) => removeCategory(env, viewer, params.name)),

    route('GET', '/api/manage/keywords', 'owner', {}, async ({ env }) => ({ keywords: await keywordRows(env) })),
    /** target 有值是改名或合併，空字串是刪除。 */
    route('PUT', '/api/manage/keywords', 'owner', { body: z.object({
      names: z.array(z.string().max(200)).min(1, '請先選擇關鍵字').max(200), target: z.string().transform(cleanKeyword).pipe(z.string().max(MAX_KEYWORD_LENGTH, `關鍵字最多 ${MAX_KEYWORD_LENGTH} 個字`))
    }) }, ({ env, viewer, body }) => mergeKeywords(env, viewer, body.names, body.target)),

    route('GET', '/api/manage/reports/:name', 'owner', { query: z.object({ before: z.string().max(40).optional() }) }, ({ env, params, query }) => {
      if (!Object.hasOwn(REPORTS, params.name)) throw notFound('這張報表');
      return report(env, params.name as ReportName, query.before);
    }),

    // 搜尋要逐筆比對文字，只找最近一年，紀錄變多以後費用也不會一直增加
    route('GET', '/api/manage/logs', 'owner', { query: z.object({ before: z.coerce.number().optional(), search: z.string().max(100).optional() }) }, async ({ env, query }): Promise<AdminLogPage> => {
      const { results } = await env.DB.prepare(`SELECT id,actorName AS actor,action,target,detail,createdAt AS at FROM admin_logs
        WHERE createdAt<?1 AND createdAt>=?3 AND (?2='' OR INSTR(LOWER(actorName||' '||action||' '||target||' '||detail),?2)>0) ORDER BY createdAt DESC,rowid DESC LIMIT 51`).bind(query.before || Number.MAX_SAFE_INTEGER, (query.search || '').trim().toLowerCase(), query.search?.trim() ? Date.now() - 365 * DAY : 0).all();
      const logs = results.slice(0, 50);
      return { logs, next: results.length > 50 ? logs.at(-1).at : 0 };
    })
  ]
};

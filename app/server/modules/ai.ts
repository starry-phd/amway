import { z } from 'zod';
import { qaDailyUsd, QUESTION_MAX, type QaAdminData, type QaRecord } from '../../shared/ai';
import { cleanName } from '../../shared/studio';
import { taiwanDay } from '../../shared/time';
import { route, type Module } from '../core/api';
import type { Env } from '../core/env';
import { people } from '../core/members';
import { parseJson } from '../core/tracks';
import type { Viewer } from '../core/viewer';
import { rewriteBiography, saveSummarySettings, speakerAdmin, speakerBio, writeNextBiography } from '../ai/biography';
import { consent, openAiReady, QA_MODELS, requireAi, requireConsent } from '../ai/models';
import { ask, closeStuckQuestions, previewAnswer, previewsLeft, qaAvailable, qaView } from '../ai/qa';
import { loadQaConfig, qaConfig, qaModel, qaRules, restoreQaConfig, saveQaConfig, TIERS } from '../ai/qaSettings';
import { logAdmin } from '../manage/log';
import { analyzeNextStory, assignStory, controlStory, listStories, storyDetail } from '../ai/stories';

async function qaAdmin(env: Env, viewer: Viewer): Promise<QaAdminData> {
  const [config, left, [usage, history, records]] = await Promise.all([loadQaConfig(env), previewsLeft(env, viewer.id), env.DB.batch([
    env.DB.prepare("SELECT used FROM qa_daily WHERE identity='__global__' AND day=?").bind(taiwanDay()),
    env.DB.prepare('SELECT id,createdAt AS at,configJson FROM qa_settings_history ORDER BY createdAt DESC LIMIT 20'),
    env.DB.prepare(`SELECT k.commentId,k.createdAt,k.status,k.error,t.title,c.authorId,c.authorName FROM qa_claims k LEFT JOIN tracks t ON t.id=k.trackId LEFT JOIN comments c ON c.id=k.commentId ORDER BY k.createdAt DESC LIMIT 50`)
  ])]);
  const faces = await people(env, records.results.map((row: any) => row.authorId));
  return {
    config, models: QA_MODELS, tiers: TIERS, usedToday: usage.results[0]?.used || 0, previewsLeft: left, available: qaAvailable(env, config.model), openAiReady: openAiReady(env), history: history.results.map(({ id, at, configJson }: any) => ({ id, at, dailyUsd: qaDailyUsd(parseJson(configJson, { enabled: false, model: '', globalDaily: 0 })) })),
    records: records.results.map((row: any): QaRecord => ({ id: row.commentId, at: row.createdAt, asker: faces.get(row.authorId)?.name || row.authorName || '已刪除的留言', title: row.title || '已刪除的錄音', status: row.status, error: row.error || '' }))
  };
}

const question = z.string().trim().min(2, '請寫下你想問的問題').max(QUESTION_MAX, `問題最多 ${QUESTION_MAX} 個字`);
const speaker = z.string().trim().max(100).default('');

export const ai: Module = {
  name: 'ai',
  routes: [
    route('GET', '/api/qa/:id', 'public', {}, context => qaView(context, context.params.id)),
    route('POST', '/api/qa/:id', 'public', { body: consent.extend({ question, scope: z.enum(['current', 'all']), speaker, cost: z.number(), again: z.string().max(100).optional() }) }, context => ask(context, context.params.id, context.body)),
    route('GET', '/api/speakers/:name/bio', 'public', {}, context => speakerBio(context, cleanName(context.params.name))),

    route('GET', '/api/manage/qa', 'owner', {}, ({ env, viewer }) => qaAdmin(env, viewer)),
    route('PUT', '/api/manage/qa', 'owner', { body: qaConfig.extend(consent.shape) }, async ({ env, viewer, body: { pay, ...config } }) => {
      await saveQaConfig(env, config, viewer.id, { pay });
      await logAdmin(env, viewer, '修改問答設定', config.enabled ? `每天最多 ${config.globalDaily} 題` : '關閉問答', `每天最高 US$${qaDailyUsd(config).toFixed(2)}`);
      return qaAdmin(env, viewer);
    }),
    route('POST', '/api/manage/qa/restore', 'owner', { body: consent.extend({ id: z.string().max(100) }) }, async ({ env, viewer, body }) => {
      await restoreQaConfig(env, body.id, viewer.id, body);
      await logAdmin(env, viewer, '還原問答設定', '');
      return qaAdmin(env, viewer);
    }),
    route('POST', '/api/manage/qa/preview', 'owner', { body: consent.extend({ trackId: z.string().min(1, '請選擇錄音').max(128), question, speaker, model: qaModel, rules: qaRules }) }, context => {
      requireConsent(context.body);
      return previewAnswer(context, context.body);
    }),

    route('GET', '/api/manage/speaker-bios', 'owner', {}, ({ env }) => speakerAdmin(env)),
    route('PUT', '/api/manage/speaker-bios', 'owner', { body: z.object({ keywords: z.string().trim().max(800, '關鍵字最多 800 字'), direction: z.string().trim().max(1200, '方向最多 1200 字'), maxChars: z.number().int().min(50, '字數要在 50 到 3000 之間').max(3000, '字數要在 50 到 3000 之間') }) },
      async ({ env, viewer, body }) => { await saveSummarySettings(env, body); await logAdmin(env, viewer, '修改講師介紹的寫作方向', '', body.direction); }),
    route('POST', '/api/manage/speaker-bios/rewrite', 'owner', { body: consent.extend({ name: z.string().min(1).max(100) }) }, async ({ env, viewer, body }) => {
      requireConsent(body); requireAi(env);
      await rewriteBiography(env, cleanName(body.name));
      await logAdmin(env, viewer, '付費重寫講師介紹', cleanName(body.name));
    }),

    route('GET', '/api/manage/stories', 'owner', {}, async ({ env }) => ({ stories: await listStories(env) })),
    route('GET', '/api/manage/stories/:id', 'owner', {}, ({ env, params }) => storyDetail(env, params.id)),
    route('POST', '/api/manage/stories/:id', 'owner', { body: consent.extend({ action: z.enum(['start', 'pause', 'reset']), usd: z.number().default(0) }) }, async ({ env, viewer, params, body }) => {
      if (body.action === 'start') { requireConsent(body); requireAi(env); }
      await controlStory(env, params.id, body.action, body.usd);
      const story = await storyDetail(env, params.id);
      await logAdmin(env, viewer, { start: '付費分析多人故事', pause: '暫停分析多人故事', reset: '清除多人故事的分析' }[body.action], story.title, body.action === 'start' ? `同意最高 US$${body.usd.toFixed(2)}` : '');
      return story;
    }),
    route('PUT', '/api/manage/stories/:id/claims/:claim', 'owner', { body: z.object({ owner: z.string().min(1).max(100) }) }, async ({ env, viewer, params, body }) => {
      await assignStory(env, params.id, params.claim, body.owner, viewer.id);
      return storyDetail(env, params.id);
    })
  ],
  jobs: [
    { name: 'speaker-biography', everyMinutes: 15, run: writeNextBiography },
    { name: 'story-attribution', everyMinutes: 5, run: analyzeNextStory },
    { name: 'qa-cleanup', everyMinutes: 15, run: closeStuckQuestions }
  ]
};

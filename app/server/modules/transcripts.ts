import { z } from 'zod';
import { canEditTrack } from '../../shared/access';
import { toUnits } from '../../shared/battery';
import { LANGUAGES, transcribeCostUsd, type LanguageHint, type TranscriptAdminData, type TranscriptFull, type TranscriptHit, type TranscriptRow, type TranscriptView } from '../../shared/transcripts';
import { route, type Context, type Module } from '../core/api';
import type { Env } from '../core/env';
import { rateLimit } from '../core/guest';
import { HttpError, forbidden, notFound } from '../core/http';
import { record } from '../core/ledger';
import { accessOf, openPlayable, openTrack, trackLabel } from '../core/tracks';
import type { Viewer } from '../core/viewer';
import { consent, requireAi, requireConsent } from '../ai/models';
import { logAdmin } from '../manage/log';
import { cleanSegments, cleanupRules, cleanupSettings, replaceTypos, restoreCleanup, saveCleanup } from '../transcribe/cleanup';
import { listCorrections, reviewCorrection, submitCorrection } from '../transcribe/corrections';
import { queueTranscripts, startNextTranscript } from '../transcribe/schedule';
import { loadTranscript, loadTranscripts, savePrices, transcriptPrices } from '../transcribe/store';

// ── 會員 ────────────────────────────────────────────────────────────────────

async function isUnlocked(env: Env, viewer: Viewer, trackId: string, cost: number): Promise<boolean> {
  return viewer.role === 'owner' || cost <= 0 || Boolean(await env.DB.prepare('SELECT 1 FROM transcript_unlocks WHERE userId=? AND trackId=?').bind(viewer.centralId, trackId).first());
}

/** 只看有沒有存過稿，不看目前狀態：重新轉錄期間，大家看到的是上一份。 */
async function view(context: Context<Viewer | null, any>, trackId: string): Promise<TranscriptView> {
  const { env, viewer } = context;
  await openPlayable(context, trackId);
  const [index, prices] = await Promise.all([env.DB.prepare('SELECT status,r2Key,wordCount FROM transcript_index WHERE trackId=?').bind(trackId).first(), transcriptPrices(env)]);
  if (!index?.r2Key) return index && !['waiting', 'failed'].includes(index.status) ? { state: 'working' } : { state: 'none' };
  if (!viewer || !await isUnlocked(env, viewer, trackId, prices.unlockCost)) return { state: viewer ? 'locked' : 'login', unlockCost: prices.unlockCost, words: index.wordCount };
  const transcript = await loadTranscript(env, trackId);
  return transcript ? { state: 'open', segments: transcript.segments, renewing: index.status !== 'ready', correctionReward: prices.correctionReward } : { state: 'none' };
}

async function unlock(context: Context<Viewer, any>, trackId: string, agreed: number) {
  const { env, viewer } = context;
  const { row } = await openPlayable(context, trackId);
  const { unlockCost } = await transcriptPrices(env);
  if (await isUnlocked(env, viewer, trackId, unlockCost)) return;
  if (!await env.DB.prepare("SELECT 1 FROM transcript_index WHERE trackId=? AND COALESCE(r2Key,'')<>''").bind(trackId).first()) throw new HttpError(409, '這場的逐字稿還沒完成');
  if (unlockCost !== agreed) throw new HttpError(409, `解鎖費用剛調整為 ${unlockCost} 顆，請再確認一次`, 'PRICE_CHANGED');
  const paid = await record(env, {
    account: viewer.centralId, units: -toUnits(unlockCost), type: 'transcript_unlock_cost', key: `transcript-unlock:${viewer.centralId}:${trackId}`,
    description: '解鎖逐字稿', sourceId: trackId, trackId, actor: viewer.centralId, label: trackLabel(row)
  });
  if (paid.status === 'insufficient') throw new HttpError(402, '電池不夠，去聽演講、寫心得可以拿到電池', 'INSUFFICIENT');
  // duplicate 表示上次扣了款但沒寫完，這次補上就好
  await env.DB.prepare('INSERT OR IGNORE INTO transcript_unlocks(userId,trackId,costUnits,transactionId,createdAt) VALUES(?,?,?,?,?)').bind(viewer.centralId, trackId, Math.abs(paid.units), paid.id, Date.now()).run();
}

async function correct(context: Context<Viewer, { before: string; text: string }>) {
  const { env, viewer, params, body } = context;
  await openPlayable(context, params.id);
  if (!await isUnlocked(env, viewer, params.id, (await transcriptPrices(env)).unlockCost)) throw new HttpError(402, '請先解鎖這場的逐字稿', 'LOCKED');
  await rateLimit(env, `transcript-correction:${viewer.id}`, 30, 600, '修正得太快了，請休息幾分鐘再繼續');
  return submitCorrection(env, viewer, params.id, params.segment, body.before, body.text);
}

async function editableTrack(context: Context<Viewer, any>) {
  const { row } = await openTrack(context, context.params.id);
  if (!canEditTrack(context.viewer, accessOf(row))) throw forbidden('只能修改自己上傳的錄音');
}

const language = z.object({ language: z.enum(LANGUAGES.map(([code]) => code) as [LanguageHint, ...LanguageHint[]], '請選擇清單裡的語言') });
const saveLanguage = (env: Env, trackIds: string[], hint: LanguageHint) => env.DB.batch(trackIds.map(id => hint === 'auto' ? env.DB.prepare('DELETE FROM transcript_language_hints WHERE trackId=?').bind(id)
  : env.DB.prepare('INSERT INTO transcript_language_hints(trackId,languageHint,updatedAt) VALUES(?,?,?) ON CONFLICT(trackId) DO UPDATE SET languageHint=excluded.languageHint,updatedAt=excluded.updatedAt').bind(id, hint, Date.now())));

// ── 後台 ────────────────────────────────────────────────────────────────────

async function overview(env: Env): Promise<TranscriptAdminData> {
  const [[tracks, pending], prices] = await Promise.all([env.DB.batch([
    env.DB.prepare(`SELECT t.id AS trackId,t.title,t.speaker,t.durationSeconds,i.status,i.error,i.updatedAt,i.segmentCount,i.wordCount,i.r2Key,l.languageHint
      FROM tracks t LEFT JOIN transcript_index i ON i.trackId=t.id LEFT JOIN transcript_language_hints l ON l.trackId=t.id WHERE COALESCE(TRIM(t.audioUrl),'')<>'' ORDER BY t.createdAt DESC,t.id`),
    env.DB.prepare("SELECT COUNT(*) AS n FROM transcript_correction_events WHERE status='pending_review'")
  ]), transcriptPrices(env)]);
  return {
    prices, pendingCorrections: pending.results[0].n, available: Boolean(env.AI && env.TRANSCRIPT_WORKFLOW && env.AUDIO_SEGMENTER),
    rows: tracks.results.map((row: any): TranscriptRow => ({
      trackId: row.trackId, title: row.title, speaker: row.speaker, status: row.status || 'waiting', error: row.error || '', updatedAt: row.updatedAt || 0, segments: row.segmentCount || 0,
      words: row.wordCount || 0, duration: Number(row.durationSeconds) || 0, language: row.languageHint || 'auto', hasDraft: Boolean(row.r2Key)
    }))
  };
}

/** 在所有逐字稿裡找一個詞。整份讀進來比對，所以只給後台按按鈕才搜尋。 */
async function search(env: Env, term: string): Promise<TranscriptHit[]> {
  const { results } = await env.DB.prepare("/* 整表：後台按下搜尋才執行，每場錄音只有一列 */ SELECT t.id,t.title,t.speaker FROM transcript_index i JOIN tracks t ON t.id=i.trackId WHERE COALESCE(i.r2Key,'')<>'' ORDER BY t.createdAt DESC").all();
  const wanted = term.toLowerCase();
  const hits: TranscriptHit[] = [];
  for (let at = 0; at < results.length && hits.length < 100; at += 20) {
    const batch = results.slice(at, at + 20);
    const transcripts = await loadTranscripts(env, batch.map((row: any) => row.id));
    for (const row of batch) for (const { start, text } of transcripts.get(row.id)?.segments || []) {
      const found = text.toLowerCase().indexOf(wanted);
      if (found >= 0) hits.push({ trackId: row.id, title: row.title, speaker: row.speaker, start, text: text.slice(Math.max(0, found - 40), found + wanted.length + 100) });
    }
  }
  return hits.slice(0, 100);
}

const text = z.string().trim().min(1, '內容不能空白').max(1000, '一段最多 1000 字');
const price = (max: number) => z.number('請填數字').min(0, '不能小於 0').max(max, `最多 ${max} 顆`).multipleOf(.1, '最小單位是 0.1 顆');

export const transcripts: Module = {
  name: 'transcripts',
  routes: [
    route('GET', '/api/transcripts/:id', 'public', {}, context => view(context, context.params.id)),
    route('POST', '/api/transcripts/:id/unlock', 'member', { body: z.object({ cost: z.number() }) }, async context => {
      await unlock(context, context.params.id, context.body.cost);
      return view(context, context.params.id);
    }),
    route('PUT', '/api/transcripts/:id/segments/:segment', 'member', { body: z.object({ before: z.string().max(5000), text }) }, correct),
    /** 上傳者可以先說明錄音是什麼語言，辨識會比較準。 */
    route('GET', '/api/transcripts/:id/language', 'uploader', {}, async context => {
      await editableTrack(context);
      return { language: await context.env.DB.prepare('SELECT languageHint FROM transcript_language_hints WHERE trackId=?').bind(context.params.id).first('languageHint') || 'auto' };
    }),
    route('PUT', '/api/transcripts/:id/language', 'uploader', { body: language }, async context => {
      await editableTrack(context);
      await saveLanguage(context.env, [context.params.id], context.body.language);
    }),

    route('GET', '/api/manage/transcripts', 'owner', {}, ({ env }) => overview(env)),
    route('GET', '/api/manage/transcripts/search', 'owner', { query: z.object({ q: z.string().trim().min(2, '至少輸入兩個字').max(80) }) }, async ({ env, query }) => ({ hits: await search(env, query.q) })),
    route('GET', '/api/manage/transcripts/corrections', 'owner', { query: z.object({ view: z.enum(['pending', 'done']).default('pending') }) }, async ({ env, query }) => ({ corrections: await listCorrections(env, query.view) })),
    route('POST', '/api/manage/transcripts/corrections/:id', 'owner', { body: z.discriminatedUnion('action', [z.object({ action: z.enum(['accept', 'revoke']) }), z.object({ action: z.literal('supplement'), text })]) },
      ({ env, viewer, params, body }) => reviewCorrection(env, viewer, params.id, body.action, body.action === 'supplement' ? body.text : '')),
    route('PUT', '/api/manage/transcripts/prices', 'owner', { body: z.object({ unlockCost: price(100), correctionReward: price(10) }) }, async ({ env, viewer, body }) => {
      await savePrices(env, body, viewer.id);
      await logAdmin(env, viewer, '修改逐字稿的電池', `解鎖 ${body.unlockCost} 顆、修正獎勵 ${body.correctionReward} 顆`);
    }),
    route('GET', '/api/manage/transcripts/cleanup', 'owner', {}, ({ env }) => cleanupSettings(env)),
    route('PUT', '/api/manage/transcripts/cleanup', 'owner', { body: z.object({ version: z.number().int(), rules: cleanupRules }) }, async ({ env, viewer, body }) => {
      await saveCleanup(env, body.rules, body.version, viewer.id);
      await logAdmin(env, viewer, '修改逐字稿清理規則', '');
      return cleanupSettings(env);
    }),
    route('POST', '/api/manage/transcripts/cleanup/restore', 'owner', { body: z.object({ version: z.number().int(), current: z.number().int() }) }, async ({ env, viewer, body }) => {
      await restoreCleanup(env, body.version, body.current, viewer.id);
      await logAdmin(env, viewer, '還原逐字稿清理規則', `第 ${body.version} 版`);
      return cleanupSettings(env);
    }),
    /** 試試看規則的效果。要判斷語意才會用到 AI。 */
    route('POST', '/api/manage/transcripts/cleanup/preview', 'owner', { body: consent.extend({ text: z.string().trim().min(1, '請貼上一段文字').max(800, '最多 800 字'), rules: cleanupRules }) }, async ({ env, viewer, body }) => {
      if (body.rules.semanticJudgment && body.rules.enabled) {
        requireConsent(body); requireAi(env);
        await rateLimit(env, `cleanup-preview:${viewer.id}`, 30, 86400, '今天的試用次數用完了，明天再試');
      }
      const [cleaned] = await cleanSegments(env, [{ id: 'preview', text: body.text }], body.rules);
      return { text: replaceTypos(cleaned?.text ?? body.text, body.rules) };
    }),
    /** 重新轉錄會再付一次語音辨識費：要先同意，而且不能超過確認視窗上的金額（usd）。 */
    route('POST', '/api/manage/transcripts/queue', 'owner', { body: consent.extend({ usd: z.number().default(0), trackIds: z.array(z.string().max(128)).min(1, '請選擇錄音').max(50, '一次最多 50 場'), language: language.shape.language.optional() }) }, async ({ env, viewer, body }) => {
      requireConsent(body);
      const { n: seconds, titles } = await env.DB.prepare("SELECT SUM(durationSeconds) AS n,group_concat(title,'、') AS titles FROM tracks WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(body.trackIds)).first();
      if (transcribeCostUsd(seconds || 0) > body.usd) throw new HttpError(409, '費用和剛才看到的不一樣，請重新整理後再確認一次', 'PRICE_CHANGED');
      if (body.language) await saveLanguage(env, body.trackIds, body.language);
      const queued = await queueTranscripts(env, body.trackIds);
      if (!queued.length) throw new HttpError(409, '這場已經在排隊或轉錄中了');
      await logAdmin(env, viewer, '付費轉錄逐字稿', titles, `同意最高 US$${body.usd.toFixed(2)}`);
      await startNextTranscript(env);
      return { queued: queued.length };
    }),
    route('GET', '/api/manage/transcripts/:id', 'owner', {}, async ({ env, params }): Promise<TranscriptFull> => {
      const transcript = await loadTranscript(env, params.id);
      if (!transcript) throw notFound('這場的逐字稿');
      return { segments: transcript.segments, original: transcript.original };
    })
  ],
  jobs: [{ name: 'transcripts', everyMinutes: 15, run: startNextTranscript }]
};

import { answerCostUsd, QUESTION_MAX, type QaAnswered, type QaPreview, type QaRules, type QaScope, type QaStatus, type QaView } from '../../shared/ai';
import { toBatteries, toUnits } from '../../shared/battery';
import { rankLevel, RANKS } from '../../shared/ranks';
import { speakerNames } from '../../shared/studio';
import { taiwanDay } from '../../shared/time';
import type { Context } from '../core/api';
import { APP_ID, type Env } from '../core/env';
import { rateLimit } from '../core/guest';
import { HttpError, notFound, sha256 } from '../core/http';
import { balanceOf, record } from '../core/ledger';
import { openPlayable, trackLabel } from '../core/tracks';
import type { Viewer } from '../core/viewer';
import { createComment } from '../modules/discussion';
import { settleCommentRewards } from '../rewards/comments';
import { cite, evidence, findExcerpts, type Excerpt } from './excerpts';
import { isOpenAi, openAiReady, requireConsent, runModel, runWithBackup } from './models';
import { loadQaConfig } from './qaSettings';
import { identityOf, trackQuestions } from './questions';
import { checkAnswer, questionMessages, repairMessages, tidyAnswer, withNote } from './rules';
import { loadPilots, type Pilot } from './stories';

const GLOBAL = '__global__';

export const tierOf = (viewer: Viewer | null) => {
  if (!viewer) return 0;
  const level = rankLevel(viewer.rank);
  return level === RANKS.length - 1 ? 4 : level >= RANKS.indexOf('白金') ? 3 : level >= RANKS.indexOf('15%') ? 2 : 1;
};

// ── 能不能問 ────────────────────────────────────────────────────────────────

type Reader = Pick<Context, 'env' | 'viewer' | 'reader' | 'request'>;
export const qaAvailable = (env: Env, model: string) => Boolean(env.AI) || isOpenAi(model) && openAiReady(env);

async function limitsFor(context: Reader) {
  const { env, viewer } = context;
  const config = await loadQaConfig(env);
  const identity = identityOf(context, await context.reader());
  const { results } = await env.DB.prepare('SELECT identity,used FROM qa_daily WHERE day=? AND identity IN (?,?)').bind(taiwanDay(), GLOBAL, identity).all();
  const used = new Map<string, number>(results.map((row: any) => [row.identity, row.used]));
  return { config, unlimited: viewer?.role === 'owner', ...config.policies[tierOf(viewer)], mine: used.get(identity) || 0, everyone: used.get(GLOBAL) || 0 };
}

async function statusFor(context: Reader, trackId: string, pilot?: Pilot): Promise<QaStatus> {
  const { env, viewer } = context;
  const { config, unlimited, daily, free, cost: price, mine, everyone } = await limitsFor(context);
  const cost = unlimited || mine < free ? 0 : price;
  const reason = async () => {
    if (!config.enabled && !unlimited || !qaAvailable(env, config.model)) return '問答功能目前無法使用';
    if (!await env.DB.prepare("SELECT 1 FROM transcript_index WHERE trackId=? AND COALESCE(r2Key,'')<>''").bind(trackId).first()) return '這場的逐字稿完成後，就可以在這裡提問';
    if (pilot && !pilot.ready) return '這場有多位講師，還在整理誰說了什麼，整理好就可以提問';
    if (unlimited) return '';
    if (everyone >= config.globalDaily) return '今天全站的提問次數用完了，明天再來';
    if (mine >= daily) return viewer ? `你今天的 ${daily} 次提問用完了，明天再來` : '今天的提問次數用完了，登入會員可以繼續問';
    if (cost && !viewer) return '免費提問次數用完了，登入會員可以繼續問';
    return cost && await balanceOf(env, viewer!.centralId) < toUnits(cost) ? `電池不夠，再問一題需要 ${cost} 顆` : '';
  };
  const text = await reason();
  return { open: !text, reason: text, unlimited, freeLeft: Math.max(0, free - mine), left: Math.max(0, daily - mine), cost, speakers: pilot?.ready ? pilot.speakers : [], usd: unlimited ? answerCostUsd(config.model) : 0 };
}

export async function qaView(context: Reader, trackId: string): Promise<QaView> {
  const { row } = await openPlayable(context, trackId);
  const pilot = (await loadPilots(context.env)).get(trackId);
  const [status, entries] = await Promise.all([statusFor(context, trackId, pilot), trackQuestions(context, { id: trackId, speakers: speakerNames([row.speaker]) })]);
  return { status, entries };
}

// ── 次數 ────────────────────────────────────────────────────────────────────

/** 用掉一次，回傳今天第幾次；額滿就回 null。檢查和加一是同一句，同時送出很多題也不會超過。 */
const take = (env: Env, identity: string, day: string, limit: number): Promise<number | null> =>
  env.DB.prepare('INSERT INTO qa_daily(identity,day,used) SELECT ?1,?2,1 WHERE ?3>0 ON CONFLICT(identity,day) DO UPDATE SET used=used+1 WHERE used<?3 RETURNING used').bind(identity, day, limit).first('used');
const giveBack = (env: Env, day: string, ...identities: string[]) =>
  env.DB.prepare('UPDATE qa_daily SET used=MAX(0,used-1) WHERE day=? AND identity IN (SELECT value FROM json_each(?))').bind(day, JSON.stringify(identities)).run();

async function reserve({ env, viewer, request }: Reader, identity: string, day: string, limits: Awaited<ReturnType<typeof limitsFor>>, agreed: number): Promise<number> {
  if (limits.unlimited) return 0;
  // 訪客清掉 Cookie 就會變成新的人，所以同一個網路另外算一次
  if (!viewer) await rateLimit(env, `qa-net:${(await sha256(request.headers.get('CF-Connecting-IP') || 'local')).slice(0, 24)}`, limits.daily * 2, 86400, '這個網路今天的訪客提問已達上限，登入會員可以繼續問');
  if (!await take(env, GLOBAL, day, limits.config.globalDaily)) throw new HttpError(429, '今天全站的提問次數用完了，明天再來', 'QA_LIMIT');
  const count = await take(env, identity, day, limits.daily);
  const cost = count && count > limits.free ? limits.cost : 0;
  if (count && cost === agreed && (viewer || !cost)) return cost;
  await giveBack(env, day, GLOBAL, ...(count ? [identity] : []));
  throw count ? new HttpError(409, cost ? `免費次數剛用完，這題需要 ${cost} 顆電池，請再按一次確認` : '這題不用電池，請再送出一次', 'PRICE_CHANGED')
    : new HttpError(429, '今天的提問次數用完了，明天再來', 'QA_LIMIT');
}

// ── 回答 ────────────────────────────────────────────────────────────────────

export type Asking = { question: string; scope: QaScope; speaker: string; cost: number; again?: string; pay?: boolean };

/** 一題最多：三個模型各試一次，加上一次修改格式。修改後還是不合格，就用比較接近的那一版。 */
export async function compose(env: Env, model: string, rules: QaRules, question: string, excerpts: Excerpt[]): Promise<Omit<QaPreview, 'previewsLeft'>> {
  const messages = questionMessages(rules, question, evidence(excerpts));
  const first = await runWithBackup(env, model, messages);
  const draft = tidyAnswer(first.text.slice(0, 1700));
  if (!draft) return { answer: '', model: '', repaired: false, issues: [] };
  const issues = checkAnswer(draft, rules);
  if (!issues.length) return { answer: draft, model: first.model, repaired: false, issues };
  const second = await runModel(env, { model: first.model, messages: repairMessages(messages, draft, issues, rules), maxTokens: 1400 }).then(text => tidyAnswer(text.slice(0, 1700))).catch(() => '');
  const left = second ? checkAnswer(second, rules) : issues;
  return second && left.length <= issues.length ? { answer: second, model: first.model, repaired: true, issues: left } : { answer: draft, model: first.model, repaired: false, issues };
}

export async function ask(context: Context<Viewer | null, any, any>, trackId: string, asking: Asking): Promise<QaAnswered> {
  const { env, viewer } = context;
  const { row } = await openPlayable(context, trackId);
  const pilots = await loadPilots(env);
  const pilot = pilots.get(trackId);
  const actor = await context.actor(); // 新訪客每叫一次就多一個代碼，整個流程只能叫一次
  await rateLimit(env, `qa:${actor}`, 6, 60, '問得太快了，請休息一分鐘再問');
  const reader = { ...context, reader: async () => actor };
  const status = await statusFor(reader, trackId, pilot);
  if (!status.open) throw new HttpError(409, status.reason, 'QA_CLOSED');
  if (status.unlimited) requireConsent(asking);
  const speakers = speakerNames([row.speaker]);
  if (pilot && !speakers.includes(asking.speaker)) throw new HttpError(400, '請選擇要由哪一位講師回答');
  const speaker = pilot ? asking.speaker : speakers.length === 1 ? speakers[0] : '';

  const identity = identityOf(context, actor);
  const again = asking.again ? await env.DB.prepare(`SELECT q.id,q.content FROM comments q JOIN qa_claims k ON k.commentId=q.id WHERE q.id=? AND k.identity=? AND k.trackId=? AND k.status='failed'`).bind(asking.again, identity, trackId).first() : null;
  if (asking.again && !again) throw notFound('這個問題');
  const question = String(again?.content ?? asking.question).slice(0, QUESTION_MAX);
  // 先確認找得到依據，再佔用次數
  const excerpts = await findExcerpts(reader, { row, speakers, speaker, scope: asking.scope, question, pilots });
  if (!excerpts.length) throw new HttpError(409, '這場的逐字稿還沒有內容可以回答', 'QA_CLOSED');

  const day = taiwanDay();
  const limits = await limitsFor(reader);
  const cost = await reserve(reader, identity, day, limits, asking.cost);
  let id: string;
  try {
    id = again?.id ?? await createComment(env, row, viewer ? { viewer } : { guestId: actor, name: '訪客' }, question);
    await env.DB.prepare(`INSERT INTO qa_claims(commentId,identity,day,trackId,mode,status,createdAt) VALUES(?,?,?,?,?,'pending',?)
      ON CONFLICT(commentId) DO UPDATE SET status='pending',error=NULL,day=excluded.day,mode=excluded.mode,createdAt=excluded.createdAt WHERE status='failed'`).bind(id, identity, day, trackId, asking.scope, Date.now()).run();
  } catch (error) {
    if (!limits.unlimited) await giveBack(env, day, GLOBAL, identity);
    throw error;
  }
  const work = answer(env, { id, row, viewer, cost, question, excerpts, name: speaker || row.speaker, config: limits.config });
  // 手機切到別的 App 會斷線，回答還是要做完；做好會有通知
  context.background.waitUntil(work);
  await work;
  if (viewer) await settleCommentRewards(env, viewer, trackId);
  const [entry] = await trackQuestions(reader, { id: trackId, speakers }, id);
  return { entry, status: await statusFor(reader, trackId, pilot) };
}

type Work = { id: string; row: any; viewer: Viewer | null; cost: number; question: string; excerpts: Excerpt[]; name: string; config: Awaited<ReturnType<typeof loadQaConfig>> };

async function answer(env: Env, { id, row, viewer, cost, question, excerpts, name, config }: Work) {
  try {
    const { answer: text } = await compose(env, config.model, config.rules, question, excerpts);
    if (!text) return await fail(env, id, 'AI 這次沒有回答出來，沒有扣電池');
    // 有答案才扣電池；鑰匙是這則問題，重試不會重複扣
    if (cost && viewer) {
      const paid = await record(env, {
        account: viewer.centralId, units: -toUnits(cost), type: 'ai_speaker_qa_cost', key: `qa:${id}`, description: '召喚演講者回答問題',
        sourceId: id, commentId: id, trackId: row.id, actor: viewer.centralId, label: trackLabel(row)
      });
      if (paid.status === 'insufficient') return await fail(env, id, '電池不夠，沒有扣款');
    }
    await createComment(env, row, { speaker: name, avatar: row.speakerAvatar || '' }, withNote(text), id);
    await env.DB.prepare("UPDATE qa_claims SET status='done',error=NULL,citations=? WHERE commentId=?").bind(JSON.stringify(cite(text, excerpts)), id).run();
  } catch (error) {
    console.error('qa failed', id, String(error).slice(0, 200));
    await fail(env, id, '服務暫時無法回答，沒有扣電池');
  }
}

/** 標成失敗、還回他的次數；扣過電池就退還。全站次數管的是 AI 費用，叫過了就算，不還。 */
async function fail(env: Env, id: string, reason: string) {
  const claim = await env.DB.prepare("UPDATE qa_claims SET status='failed',error=? WHERE commentId=? AND status='pending' RETURNING identity,day,trackId").bind(reason, id).first();
  if (!claim) return;
  await giveBack(env, claim.day, claim.identity);
  const paid = await env.STARRY_ID_DB.prepare('SELECT userId,deltaUnits FROM battery_transactions WHERE uniqueKey=?').bind(`${APP_ID}:qa:${id}`).first();
  if (paid) await record(env, { account: paid.userId, units: -paid.deltaUnits, type: 'ai_speaker_qa_refund', key: `qa:refund:${id}`, description: '回答失敗，退還電池', sourceId: id, commentId: id, trackId: claim.trackId, actor: paid.userId });
}

/** 伺服器中途重啟會讓問題卡在「回答中」；十分鐘沒有結果就收尾。不會自動再問一次 AI。 */
export async function closeStuckQuestions(env: Env) {
  const { results } = await env.DB.prepare(`SELECT k.commentId,EXISTS(SELECT 1 FROM comments a WHERE a.replyToId=k.commentId AND a.authorBadge='AI_SPEAKER') AS answered
    FROM qa_claims k WHERE k.status='pending' AND k.createdAt<? LIMIT 20`).bind(Date.now() - 10 * 60_000).all();
  for (const { commentId, answered } of results) {
    if (answered) await env.DB.prepare("UPDATE qa_claims SET status='done' WHERE commentId=?").bind(commentId).run();
    else await fail(env, commentId, '回答中斷了，沒有扣電池');
  }
}

// ── 後台 ────────────────────────────────────────────────────────────────────

const PREVIEWS = 10;
export const previewsLeft = async (env: Env, owner: string) =>
  PREVIEWS - Number(await env.DB.prepare('SELECT used FROM qa_admin_preview_daily WHERE day=? AND owner=?').bind(taiwanDay(), owner).first('used') || 0);

export async function previewAnswer(context: Context<Viewer, any, any>, { trackId, question, model, rules, speaker }: { trackId: string; question: string; model: string; rules: QaRules; speaker: string }): Promise<QaPreview> {
  const { env, viewer } = context;
  if (!qaAvailable(env, model) || isOpenAi(model) && !openAiReady(env)) throw new HttpError(503, '這個模型目前無法使用', 'AI_UNAVAILABLE');
  const { row } = await openPlayable(context, trackId);
  const pilots = await loadPilots(env);
  const speakers = speakerNames([row.speaker]);
  const excerpts = await findExcerpts(context, { row, speakers, speaker: pilots.has(trackId) ? speaker || speakers[0] : speakers.length === 1 ? speakers[0] : '', scope: 'current', question, pilots });
  if (!excerpts.length) throw new HttpError(409, '這場還沒有可以引用的逐字稿');
  const used = await env.DB.prepare('INSERT INTO qa_admin_preview_daily(day,owner,used) VALUES(?1,?2,1) ON CONFLICT(day,owner) DO UPDATE SET used=used+1 WHERE used<?3 RETURNING used').bind(taiwanDay(), viewer.id, PREVIEWS).first('used');
  if (!used) throw new HttpError(429, `今天的預覽 ${PREVIEWS} 次用完了，明天再試`, 'QA_LIMIT');
  return { ...await compose(env, model, rules, question, excerpts), previewsLeft: PREVIEWS - used };
}

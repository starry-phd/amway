import { answerCostUsd, QA_OFF, QUESTION_MAX, readingChars, routes, WRITING, type QaAnswered, type QaBoard, type QaConfig, type QaPreview, type QaRules, type QaScope, type QaStatus } from '../../shared/ai';
import { toUnits } from '../../shared/battery';
import { rankLevel, RANKS } from '../../shared/ranks';
import { taiwanDay } from '../../shared/time';
import type { Context } from '../core/api';
import { APP_ID, type Env } from '../core/env';
import { rateLimit } from '../core/guest';
import { HttpError, notFound, sha256 } from '../core/http';
import { balanceOf, record } from '../core/ledger';
import { openPlayable, trackLabel } from '../core/tracks';
import type { Viewer } from '../core/viewer';
import { createComment } from '../modules/discussion';
import { book, modelReady, newTab, nextRoute, settle, SPENT_OUT, spentToday, UNKNOWN, type Booking, type Tab } from './budget';
import { evidence, fit, guess, openest, readMarks, readShelf, shelfOf, type Reading, type Shelf } from './library';
import { requireConsent, runModel, runWithBackup } from './models';
import { loadQaConfig } from './qaSettings';
import { boardEntries, conversation, failedQuestion, identityOf } from './questions';
import { giveBack, GLOBAL, take } from './quota';
import { checkAnswer, questionMessages, repairMessages, tidyAnswer, withNote, type Exchange } from './rules';

export const tierOf = (viewer: Viewer | null) => {
  if (!viewer) return 0;
  const level = rankLevel(viewer.rank);
  return level === RANKS.length - 1 ? 4 : level >= RANKS.indexOf('白金') ? 3 : level >= RANKS.indexOf('15%') ? 2 : 1;
};

// ── 能不能問 ────────────────────────────────────────────────────────────────

type Reader = Pick<Context, 'env' | 'viewer' | 'reader' | 'request'>;
export const qaAvailable = (env: Env, config: QaConfig) => routes(config).some(route => modelReady(env)(route.model));

async function limitsFor(context: Reader) {
  const { env, viewer } = context;
  const identity = identityOf(context, await context.reader());
  const [config, today, { results }] = await Promise.all([loadQaConfig(env), spentToday(env),
    env.DB.prepare('SELECT identity,used FROM qa_daily WHERE day=? AND identity IN (?,?)').bind(taiwanDay(), GLOBAL, identity).all()]);
  const used = new Map<string, number>(results.map((row: any) => [row.identity, row.used]));
  return { config, today, unlimited: viewer?.role === 'owner', ...config.policies[tierOf(viewer)], mine: used.get(identity) || 0, everyone: used.get(GLOBAL) || 0 };
}

async function statusFor(context: Reader, shelf: Shelf): Promise<QaStatus> {
  const { env, viewer } = context;
  const { config, today, unlimited, daily, free, cost: price, mine, everyone } = await limitsFor(context);
  const route = nextRoute(env, config, today);
  const cost = unlimited || mine < free ? 0 : price;
  const reason = async () => {
    if (!config.enabled && !unlimited || !qaAvailable(env, config)) return QA_OFF;
    if (!shelf.talks.length) return !shelf.more ? '他的演講逐字稿完成後，就可以在這裡提問' : viewer ? '先解鎖他的任何一場演講，就可以問他問題' : '登入會員後，就可以問他問題';
    if (!route) return today.points === null ? UNKNOWN : SPENT_OUT;
    if (unlimited) return '';
    if (everyone >= config.globalDaily) return '今天全站的提問次數用完了，明天再來';
    if (mine >= daily) return viewer ? `你今天的 ${daily} 次提問用完了，明天再來` : '今天的提問次數用完了，登入會員可以繼續問';
    if (cost && !viewer) return '免費提問次數用完了，登入會員可以繼續問';
    return cost && await balanceOf(env, viewer!.centralId) < toUnits(cost) ? `電池不夠，再問一題需要 ${cost} 顆` : '';
  };
  const text = await reason();
  return { open: !text, reason: text, unlimited, freeLeft: Math.max(0, free - mine), left: Math.max(0, daily - mine), cost, usd: unlimited && route && !route.free ? answerCostUsd(route.model) : 0 };
}

export async function qaBoard(context: Reader, name: string, hereId: string): Promise<QaBoard> {
  const shelf = await shelfOf(context, name, hereId);
  const [status, entries] = await Promise.all([statusFor(context, shelf), boardEntries(context, shelf)]);
  return { speaker: name, talks: shelf.talks.map(({ id, title, duration }) => ({ id, title, seconds: duration })), more: shelf.more, status, entries };
}

// ── 次數 ────────────────────────────────────────────────────────────────────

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

/** trackId 是目前所在的錄音頁；follow 是接著自己的哪一個問題問；again 是重問沒成功的那一題。 */
export type Asking = { question: string; trackId?: string; scope: QaScope; cost: number; follow?: string; again?: string; pay?: boolean };
type Task = { reading: Reading; history: Exchange[]; question: string };
type Composed = Omit<QaPreview, 'previewsLeft' | 'today'>;

/** 一題最多：選定的模型和備用的各試一次，加上一次修改格式。修改後還是不合格，就用比較接近的那一版。用量記在 tab。 */
export async function compose(env: Env, model: string, rules: QaRules, { reading, history, question }: Task, tab: Tab = newTab()): Promise<Composed> {
  const messagesFor = (id: string, backup: boolean) => questionMessages(rules, { speaker: reading.speaker, evidence: evidence(reading, fit(reading.passages, question, readingChars(id, backup))), history, question });
  const first = await runWithBackup(env, model, messagesFor, tab);
  const read = (raw: string) => { const { text, ...marks } = readMarks(raw.slice(0, 2000), reading); return { ...marks, text: tidyAnswer(text) }; };
  const draft = read(first.text);
  if (!draft.text) return { answer: '', citations: [], model: '', repaired: false, issues: [] };
  const issues = checkAnswer(draft.text, rules);
  const second = issues.length ? await runModel(env, { model: first.model, messages: repairMessages(messagesFor(first.model, true), first.text, issues), maxTokens: WRITING.repair }, tab).then(read).catch(() => null) : null;
  const left = second?.text ? checkAnswer(second.text, rules) : issues;
  const repaired = Boolean(second?.text) && left.length <= issues.length;
  const best = repaired ? second! : draft;
  // 改寫時常常漏掉編號，出處就沿用第一版的；兩版都沒標才用比對的
  const source = best.marked ? best : draft;
  return { answer: best.text, citations: source.marked ? source.citations : guess(best.text, reading), model: first.model, repaired, issues: repaired ? left : issues };
}

export async function ask(context: Context<Viewer | null, any, any>, name: string, asking: Asking): Promise<QaAnswered> {
  const { env, viewer } = context;
  const actor = await context.actor();
  await rateLimit(env, `qa:${actor}`, 6, 60, '問得太快了，請休息一分鐘再問');
  const reader = { ...context, reader: async () => actor };
  const shelf = await shelfOf(reader, name, asking.trackId);
  const status = await statusFor(reader, shelf);
  if (!status.open) throw new HttpError(409, status.reason, 'QA_CLOSED');
  if (status.usd) requireConsent(asking);

  const identity = identityOf(context, actor);
  const again = asking.again ? await failedQuestion(env, asking.again, identity) : null;
  if (asking.again && !again) throw notFound('這個問題');
  const previous = again?.follows || asking.follow;
  const talked = previous ? await conversation(env, previous, identity) : null;
  if (asking.follow && !talked) throw notFound('你要接著問的那個問題');
  const question = String(again?.content ?? asking.question).slice(0, QUESTION_MAX);

  // 問題記在哪一場：重問和追問跟著原本那一場，在錄音頁問就是那一場，在講師頁問就選最多人聽得到的
  const here = shelf.talks.find(track => track.id === asking.trackId);
  const home = shelf.talks.find(track => track.id === (again?.trackId || talked?.trackId)) || here || openest(shelf.talks);
  const { row } = await openPlayable(reader, home.id);
  // 先確認讀得到演講內容，再佔用次數
  const reading = await readShelf(context, name, asking.scope === 'current' && here ? [here] : shelf.talks);
  if (!reading.passages.length) throw new HttpError(409, '他的逐字稿還沒有內容可以回答', 'QA_CLOSED');

  const day = taiwanDay();
  const limits = await limitsFor(reader);
  const cost = await reserve(reader, identity, day, limits, asking.cost);
  const booking = await book(env, limits.config, !limits.unlimited || asking.pay === true);
  if (!booking) {
    if (!limits.unlimited) await giveBack(env, day, GLOBAL, identity);
    throw new HttpError(429, SPENT_OUT, 'QA_LIMIT');
  }
  let id: string;
  try {
    id = again?.id ?? await createComment(env, row, viewer ? { viewer, asking: true } : { guestId: actor, name: '訪客', asking: true }, question, talked?.trackId === home.id ? talked.answerId : null);
    await env.DB.prepare(`INSERT INTO qa_claims(commentId,identity,day,trackId,mode,speaker,status,createdAt) VALUES(?,?,?,?,?,?,'pending',?)
      ON CONFLICT(commentId) DO UPDATE SET status='pending',error=NULL,day=excluded.day,mode=excluded.mode,speaker=excluded.speaker,createdAt=excluded.createdAt WHERE status='failed'`).bind(id, identity, day, home.id, asking.scope, name, Date.now()).run();
  } catch (error) {
    await settle(env, booking, newTab());
    if (!limits.unlimited) await giveBack(env, day, GLOBAL, identity);
    throw error;
  }
  const work = answer(env, { id, row, viewer, cost, name, booking, rules: limits.config.rules, task: { reading, history: talked?.history || [], question } });
  // 手機切到別的 App 會斷線，回答還是要做完；做好會有通知
  context.background.waitUntil(work);
  await work;
  const [entry] = await boardEntries(reader, shelf, id);
  return { entry, status: await statusFor(reader, shelf) };
}

type Work = { id: string; row: any; viewer: Viewer | null; cost: number; name: string; booking: Booking; rules: QaRules; task: Task };

async function answer(env: Env, { id, row, viewer, cost, name, booking, rules, task }: Work) {
  const tab = newTab();
  try {
    const { answer: text, citations } = await compose(env, booking.model, rules, task, tab).finally(() => settle(env, booking, tab));
    if (!text) return await fail(env, id, 'AI 這次沒有回答出來，沒有扣電池');
    // 有答案才扣電池；鑰匙是這則問題，重試不會重複扣
    if (cost && viewer) {
      const paid = await record(env, {
        account: viewer.centralId, units: -toUnits(cost), type: 'ai_speaker_qa_cost', key: `qa:${id}`, description: '召喚演講者回答問題',
        sourceId: id, commentId: id, trackId: row.id, actor: viewer.centralId, label: trackLabel(row)
      });
      if (paid.status === 'insufficient') return await fail(env, id, '電池不夠，沒有扣款');
    }
    // 先記出處再公開回答：出處決定誰看得到
    await env.DB.prepare('UPDATE qa_claims SET citations=? WHERE commentId=?').bind(JSON.stringify(citations), id).run();
    await createComment(env, row, { speaker: name, avatar: row.speakerAvatar || '' }, withNote(text), id);
    await env.DB.prepare("UPDATE qa_claims SET status='done',error=NULL WHERE commentId=?").bind(id).run();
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

export async function previewAnswer(context: Context<Viewer, any, any>, { speaker, question, model, rules, pay }: { speaker: string; question: string; model: string; rules: QaRules; pay?: boolean }): Promise<QaPreview> {
  const { env, viewer } = context;
  const [saved, today] = await Promise.all([loadQaConfig(env), spentToday(env)]);
  const config = { ...saved, model };
  if (!qaAvailable(env, config)) throw new HttpError(503, '這個模型目前無法使用', 'AI_UNAVAILABLE');
  const route = nextRoute(env, config, today);
  if (!route) throw new HttpError(429, today.points === null ? UNKNOWN : SPENT_OUT, 'QA_LIMIT');
  if (!route.free) requireConsent({ pay });
  const reading = await readShelf(context, speaker, (await shelfOf(context, speaker)).talks);
  if (!reading.passages.length) throw new HttpError(409, '他還沒有可以引用的逐字稿');
  const used = await env.DB.prepare('INSERT INTO qa_admin_preview_daily(day,owner,used) VALUES(?1,?2,1) ON CONFLICT(day,owner) DO UPDATE SET used=used+1 WHERE used<?3 RETURNING used').bind(taiwanDay(), viewer.id, PREVIEWS).first('used');
  if (!used) throw new HttpError(429, `今天的預覽 ${PREVIEWS} 次用完了，明天再試`, 'QA_LIMIT');
  const booking = await book(env, config, pay === true);
  if (!booking) throw new HttpError(429, SPENT_OUT, 'QA_LIMIT');
  const tab = newTab();
  const answered = await compose(env, booking.model, rules, { reading, history: [], question }, tab).finally(() => settle(env, booking, tab));
  return { ...answered, previewsLeft: PREVIEWS - used, today: await spentToday(env) };
}

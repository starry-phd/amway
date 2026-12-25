import { backupOf, callUsd, canBeFree, FREE_MODEL, toPoints, type ModelWatch, type QaConfig } from '../../shared/ai';
import type { Env } from '../core/env';
import { notifyOwners } from '../core/notify';
import { parseJson } from '../core/tracks';
import { TRADITIONAL_MODEL } from '../transcribe/chinese';
import { CLEANUP_MODEL } from '../transcribe/cleanup';
import { WHISPER_MODEL, WHISPER_USD } from '../transcribe/whisper';
import { QA_MODELS, WRITER_MODEL } from './models';
import { loadQaConfig } from './qaSettings';

/**
 * 每週查一次 Cloudflare 的模型清單（查詢不收費）：正在用的模型要下架、變價，或有新的 GLM 輕量版，就通知擁有者。
 * 只通知，不自動換：新模型可能比較貴，回答品質也要先用逐字稿試過（擁有者 2026-12-25 指定）。
 */
const KEY = 'model_watch';
const HOUR = 3600_000, WEEK = 7 * 24 * HOUR;
/** 查不到時下一個小時再試，最多三次，之後等下週。 */
const TRIES = 3;

type Listing = { name: string; retires: string; read: number | null; write: number | null; minute: number | null };
/** key 相同的只通知一次。 */
type Finding = { key: string; title: string; message: string };
/** at 是上一輪結束的時間，有沒有查到都算。 */
type State = ModelWatch & { at: number; tries: number };

export async function loadWatch(env: Env): Promise<State> {
  const saved = parseJson<Partial<State>>(await env.DB.prepare('SELECT value FROM app_config WHERE key=?').bind(KEY).first('value'), {});
  return { at: 0, tries: 0, checkedAt: 0, notes: [], ...saved };
}
const save = (env: Env, state: State) =>
  env.DB.prepare('INSERT INTO app_config(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(KEY, JSON.stringify(state)).run();

/** 正在用的模型，和各自負責的工作。 */
export function modelsInUse({ model }: Pick<QaConfig, 'model'>): Map<string, string> {
  const answering = canBeFree(model) ? model : FREE_MODEL;
  const uses = new Map<string, string>();
  const work: [string, string][] = [
    [answering, '問 AI 講師'], [backupOf(answering), '問 AI 講師的備用'], [WRITER_MODEL, '講師介紹'],
    [TRADITIONAL_MODEL, '整理逐字稿'], [CLEANUP_MODEL, '整理逐字稿'], [WHISPER_MODEL, '錄音轉文字']
  ];
  for (const [id, what] of work) {
    const known = uses.get(id)?.split('、') ?? [];
    if (!known.includes(what)) uses.set(id, [...known, what].join('、'));
  }
  return uses;
}

const LABELS: Record<string, string> = { [TRADITIONAL_MODEL]: 'GPT-OSS 20B', [WHISPER_MODEL]: 'Whisper', ...Object.fromEntries(QA_MODELS.map(({ id, label }) => [id, label])) };
/** 「@cf/zai-org/glm-5.5-flash」→「GLM-5.5 Flash」。 */
function labelOf(id: string): string {
  const known = LABELS[id];
  if (known) return known;
  const [first, ...rest] = id.split('/').at(-1)!.split('-');
  return [`${first.toUpperCase()}-${rest[0] ?? ''}`, ...rest.slice(1).map(word => word.charAt(0).toUpperCase() + word.slice(1))].join(' ');
}

function listingOf(item: any): Listing {
  const property = (id: string) => item.properties?.find((entry: any) => entry.property_id === id)?.value;
  const listed = property('price');
  const prices: any[] = Array.isArray(listed) ? listed : parseJson<any[]>(listed, []);
  const price = (unit: string): number | null => prices.find(entry => entry.unit === unit)?.price ?? null;
  return {
    name: item.name, retires: String(property('planned_deprecation_date') || '').slice(0, 10),
    read: price('per M input tokens'), write: price('per M output tokens'), minute: price('per audio minute')
  };
}
const search = async (env: Env, text: string): Promise<Listing[]> => (await env.AI.models({ search: text })).map(listingOf);

const version = (id: string) => Number(/\/glm-(\d+(?:\.\d+)?)/.exec(id)?.[1] ?? 0);
/** 免費額度一天大約能問幾題：一題大約讀 25,000、寫 600 個 token；保留的額度先扣掉。 */
const questions = (read: number, write: number) => Math.floor(7800 / toPoints((25_000 * read + 600 * write) / 1e6));
const changed = (now: number | null, known: number) => now !== null && Math.abs(now - known) > known * .02;
/** 程式裡記的價格（每百萬 token），所有的費用上限都照它算。 */
const knownPrice = (id: string) => ({ read: callUsd(id, 1e6, 0), write: callUsd(id, 0, 1e6) });

/** 比對清單，列出擁有者該知道的事。listings 裡是 null 的，清單上已經沒有了。 */
export function review(uses: Map<string, string>, listings: Map<string, Listing | null>, glm: Listing[], now: number): Finding[] {
  const found: Finding[] = [];
  for (const [id, work] of uses) {
    const listing = listings.get(id), name = `${labelOf(id)}（${work}）`;
    if (!listing) {
      found.push({ key: `gone:${id}`, title: 'AI 模型已經下架', message: `${name}已經從 Cloudflare 下架，要換新的模型。` });
      continue;
    }
    if (listing.retires) {
      // 第一次看到時通知，剩不到一週再提醒一次
      const soon = Date.parse(listing.retires) - now < WEEK + HOUR;
      found.push({ key: `retire:${id}:${listing.retires}${soon ? ':soon' : ''}`, title: soon ? 'AI 模型這幾天就要下架' : 'AI 模型快要下架', message: `${name}會在 ${listing.retires} 下架，要先換新的模型。` });
    }
    if (id === WHISPER_MODEL) {
      if (changed(listing.minute, WHISPER_USD)) found.push({ key: `price:${id}:${listing.minute}`, title: 'AI 模型的價格變了', message: `${name}每分鐘錄音由 US$${WHISPER_USD} 變成 US$${listing.minute}，費用上限要重算。` });
      continue;
    }
    const known = knownPrice(id);
    if (changed(listing.read, known.read) || changed(listing.write, known.write)) {
      found.push({ key: `price:${id}:${listing.read}:${listing.write}`, title: 'AI 模型的價格變了', message: `${name}每百萬 token 的價格，由讀 US$${known.read}、寫 US$${known.write}，變成讀 US$${listing.read}、寫 US$${listing.write}，費用上限要重算。` });
    }
  }
  const known = knownPrice(FREE_MODEL);
  for (const { name, retires, read, write } of glm) {
    // 價格三倍以內才算輕量版；太貴的一天只能問兩三題，不值得通知
    if (version(name) <= version(FREE_MODEL) || retires || read === null || write === null || read > known.read * 3) continue;
    found.push({ key: `new:${name}`, title: '有新的 GLM 輕量版', message: `${labelOf(name)} 上架了，免費額度一天大約能問 ${questions(read, write)} 題（現在的大約 ${questions(known.read, known.write)} 題）。想換的話，先用逐字稿試過再決定。` });
  }
  return found;
}

/** 每小時叫醒一次，離上一輪滿一週才真的查。 */
export async function watchModels(env: Env, now = Date.now()) {
  const state = await loadWatch(env);
  if (!env.AI || now - state.at < WEEK - HOUR / 6) return;
  try {
    const uses = modelsInUse(await loadQaConfig(env)), ids = [...uses.keys()];
    const [glm, ...lists] = await Promise.all([search(env, 'glm'), ...ids.map(id => search(env, id.split('/').at(-1)!))]);
    // 每一項都是空的，是清單查不到，不是全部下架
    if (!lists.some(list => list.length)) throw new Error('模型清單是空的');
    const listings = new Map(ids.map((id, i) => [id, lists[i].find(item => item.name === id) ?? null]));
    const found = review(uses, listings, glm, now);
    for (const { key, title, message } of found) await notifyOwners(env, { type: 'model_watch', title, message, link: '/manage/ai', sourceId: `model:${key}` });
    await save(env, { at: now, tries: 0, checkedAt: now, notes: found.map(item => item.message) });
  } catch (error) {
    console.warn('查不到模型清單', String(error).slice(0, 160));
    const tries = state.tries + 1;
    await save(env, tries < TRIES ? { ...state, tries } : { ...state, at: now, tries: 0 });
  }
}

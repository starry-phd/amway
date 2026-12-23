import { useEffect } from 'react';
import { RATES, resumePoint } from '../../shared/listening';
import type { PlayTicket, Track } from '../../shared/types';
import { api, RequestError, url } from '../core/api';
import { keys, queryClient } from '../core/query';
import { createStore, saved } from '../core/store';
import { toast } from '../ui/feedback';
import { connectLockScreen, showOnLockScreen, syncLockScreen } from './lockScreen';
import { flushOnLeave, onMemberLeave, report } from './reports';

/** 全站只有一個播放器。畫面用 player.use(...) 讀狀態，用下面的函式操作。 */
export type PlayerState = {
  track: Track | null;
  /** idle：上次聽到一半、還沒按播放。 */
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'error';
  position: number;
  duration: number;
  rate: number;
  /** 出錯的原因；讀取中則是「為什麼還沒好」（例如沒有網路）。 */
  error: string;
  expanded: boolean;
  /** 睡眠計時：幾點停（毫秒），或播完這場就停。 */
  sleep: number | 'end' | null;
  /** 播完自動接著播下一場。 */
  autoNext: boolean;
};
export { RATES };
export const player = createStore<PlayerState>({
  track: null, status: 'idle', position: 0, duration: 0, rate: saved.get('echo_rate', 1), error: '', expanded: false, sleep: null, autoNext: saved.get('echo_auto_next', true)
});

const audio = new Audio();
audio.preload = 'metadata';
const SILENCE = `data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACA${'gICA'.repeat(133)}`;
const REPORT_EVERY = 30_000;
/** 斷線後隔多久再試（毫秒）；都失敗才顯示錯誤。 */
const RETRY_AFTER = [800, 3000, 8000];
/** 緩衝太久沒動靜，當作斷線處理。 */
const STUCK_AFTER = 25_000;

/** audio 裡裝的是不是目前這一場；要網址的空檔裡面是上一場或無聲音檔，它們的事件都不理會。 */
let live = false;
/** 使用者想不想聽：讀取途中按了暫停，載入好也不會自己響。 */
let wanted = false;
let primed = false;
let ticket: PlayTicket | null = null;
let objectUrl = '';
let request = 0;
let openedAt = 0;
let resumeAt = 0;
let retries = 0;
let retryTimer = 0;
let stuckTimer = 0;
let reported = { playing: false, position: -1, at: 0 };
/** 上次回報以來用過的最快速度；中途換速度不必多送一次。 */
let fastest = 0;

/** 手機裡有存就直接播，由離線功能提供。 */
let localSource: (track: Track) => Promise<string | null> = async () => null;
export const useLocalSource = (find: typeof localSource) => { localSource = find; };

// ── 播放、暫停、換場 ────────────────────────────────────────────────────────

/** 播放一場。at 指定從第幾秒開始；list 是上一首、下一首要照的順序，不給就用目前畫面上的清單。 */
export async function play(track: Track, at?: number, list?: Track[]) {
  const { track: current, status, position } = player.get();
  const same = current?.id === track.id;
  const started = same && status !== 'idle' && status !== 'error';
  if (list || !same || status === 'idle') playlist = list || listFor(track);
  if (started) { if (at !== undefined) seek(at); return resume(); }
  if (!same) tell(false);
  retries = 0;
  return open(track, at ?? (same ? position : resumePoint(track)));
}

async function open(track: Track, at: number) {
  const mine = ++request;
  live = false;
  wanted = true;
  openedAt = Date.now();
  resumeAt = at;
  reported = { playing: false, position: -1, at: 0 };
  clearTimers();
  audio.pause();
  // iPhone 只允許「手指點下去的當下」開始播放，要網址的這段時間先放一小段無聲把權限留住。
  if (!primed) { audio.src = SILENCE; audio.play().then(() => { primed = true; }, () => undefined); }
  player.set({ track, status: 'loading', position: at, duration: track.duration, error: '' });
  showOnLockScreen(track);
  try {
    const local = retries ? null : await localSource(track);
    const asked = api.post<PlayTicket>(url`/api/tracks/${track.id}/play`);
    // 手機裡有存就馬上播，同時照樣向伺服器確認還有沒有權限；沒有網路就先相信
    if (local) asked.catch(error => { if (mine === request && error.status >= 400 && error.status < 500) { audio.pause(); fail(error); } });
    const fresh = local ? null : await asked;
    if (mine !== request) { if (local) URL.revokeObjectURL(local); return; }
    ticket = fresh;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = local || '';
    audio.src = local || fresh!.url;
    audio.defaultPlaybackRate = audio.playbackRate = player.get().rate;
    live = true;
    if (wanted) await start();
  } catch (error) {
    if (mine === request) recover(error);
  }
}

function clearTimers() {
  clearTimeout(retryTimer);
  clearTimeout(stuckTimer);
}

async function start() {
  watchStuck();
  await audio.play();
  primed = true;
}

function resume() {
  const { track, position, duration, status } = player.get();
  if (!track || status === 'playing') return;
  wanted = true;
  // 暫停太久播放網址過期了，也從原位置重新要一個；已經播完就從頭
  const expired = live && ticket && ticket.expiresAt < Date.now() + 60_000;
  if (expired || !live && status !== 'loading') { retries = 0; void open(track, position < duration - 1 ? position : 0); }
  if (expired || !live) return;
  player.set({ status: 'loading', error: '' });
  const mine = request;
  start().catch(error => { if (mine === request) recover(error); });
}

export function pause() {
  wanted = false;
  clearTimeout(retryTimer);
  clearTimeout(stuckTimer);
  if (live) audio.pause();
  if (player.get().status === 'loading') player.set({ status: 'paused', error: '' });
}

export function toggle() {
  const { status } = player.get();
  // 剛按下播放的瞬間又點到第二下，不當作暫停
  if (status === 'loading' && Date.now() - openedAt < 800) return;
  if (status === 'playing' || status === 'loading') pause(); else resume();
}

export function stop() {
  const { track, status } = player.get();
  if (status === 'idle' && track) saved.set('echo_offer_closed', `${track.id}:${track.listen?.lastAt}`);
  tell(false);
  close();
}
function close() {
  request += 1;
  live = wanted = false;
  clearTimers();
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = '';
  player.set({ track: null, status: 'idle', position: 0, duration: 0, error: '', expanded: false, sleep: null });
  showOnLockScreen(null);
}
onMemberLeave(close);

/** 打開網站時，上次聽到一半的先放在播放器裡，等使用者按播放。 */
export function offer(track: Track) {
  if (player.get().track || saved.get('echo_offer_closed', '') === `${track.id}:${track.listen?.lastAt}`) return;
  playlist = listFor(track);
  player.set({ track, status: 'idle', position: resumePoint(track), duration: track.duration, error: '' });
}

// ── 上一首、下一首 ──────────────────────────────────────────────────────────

let pageList: Track[] = [];
let playlist: Track[] = [];
/** 頁面把自己畫面上的順序交給播放器，上一首、下一首就照這個走。 */
export function usePlaylist(tracks: Track[]) {
  useEffect(() => { pageList = tracks; }, [tracks]);
}
function listFor(track: Track): Track[] {
  const has = (list: Track[]) => list.length > 1 && list.some(item => item.id === track.id);
  if (has(pageList)) return pageList;
  const all = queryClient.getQueryData<Track[]>(keys.tracks) || [];
  const series = track.series ? all.filter(item => item.series === track.series).sort((a, b) => a.seriesOrder.localeCompare(b.seriesOrder, 'zh-TW', { numeric: true })) : [];
  return has(series) ? series : all;
}
/** 清單裡前一場或後一場能聽的錄音。 */
export function neighbour(step: 1 | -1): Track | null {
  const at = playlist.findIndex(item => item.id === player.get().track?.id);
  for (let i = at + step; at >= 0 && i >= 0 && i < playlist.length; i += step) if (playlist[i].access === 'play') return playlist[i];
  return null;
}
export function playNeighbour(step: 1 | -1) { const next = neighbour(step); if (next) void play(next, undefined, playlist); }
export function setAutoNext(autoNext: boolean) { saved.set('echo_auto_next', autoNext); player.set({ autoNext }); }

// ── 位置、速度、睡眠計時 ────────────────────────────────────────────────────

export function seek(position: number) {
  const { duration, track } = player.get();
  if (!track) return;
  const next = Math.min(Math.max(0, position), Math.max(0, duration - .5));
  if (live && audio.readyState && !resumeAt) audio.currentTime = next; else resumeAt = next;
  player.set({ position: next });
}
export const skip = (seconds: number) => seek(player.get().position + seconds);

export function setRate(rate: number) {
  audio.playbackRate = audio.defaultPlaybackRate = rate;
  fastest = Math.max(fastest, rate);
  saved.set('echo_rate', rate);
  player.set({ rate });
}
export const expand = (expanded: boolean) => player.set({ expanded });

/** 幾分鐘後停、播完這場停，null 是取消。 */
export const setSleep = (sleep: number | 'end' | null) => player.set({ sleep: typeof sleep === 'number' ? Date.now() + sleep * 60_000 : sleep });

// ── 出錯與恢復 ──────────────────────────────────────────────────────────────

function fail(error: unknown) {
  live = wanted = false;
  const message = error instanceof RequestError && error.status ? error.message : navigator.onLine ? '這場錄音目前播不出來，請稍後再試' : '目前沒有網路，連上後再試一次';
  player.set({ status: 'error', error: message });
  toast.error(message);
}

/** 斷線、網址過期、伺服器忙：從原位置自動再試；沒有網路就等連上再繼續。 */
function recover(error?: unknown) {
  const { name, status = 0 } = (error || {}) as RequestError;
  if (name === 'AbortError') return;
  if (name === 'NotAllowedError') { wanted = false; player.set({ status: 'paused' }); return; }
  if (status >= 400 && status < 500) return fail(error);
  live = false;
  clearTimers();
  audio.pause();
  if (!wanted) { player.set({ status: 'paused' }); return; }
  if (!navigator.onLine) { player.set({ status: 'loading', error: '沒有網路，連上後會接著播' }); return; }
  if (retries >= RETRY_AFTER.length) return fail(error);
  player.set({ status: 'loading' });
  retryTimer = window.setTimeout(reopen, RETRY_AFTER[retries++]);
}
function reopen() { const { track, position } = player.get(); if (track && wanted) void open(track, position); }
function watchStuck() { clearTimeout(stuckTimer); stuckTimer = window.setTimeout(() => recover(), STUCK_AFTER); }

// ── 回報收聽位置 ────────────────────────────────────────────────────────────

/** 只在開始播、播放中每 30 秒、暫停、播完與關頁時送；拖曳和換速度不另外送，伺服器會用經過的時間算。 */
function tell(playing: boolean) {
  const { track, position, duration, status } = player.get();
  if (!live || !track || !duration) return;
  // 還沒真的播過，或和上次回報一模一樣，就不必送
  if (!playing && !reported.playing && (status === 'loading' || position === reported.position)) return;
  reported = { playing, position, at: Date.now() };
  report(track.id, { position: Math.round(position * 10) / 10, duration: Math.round(duration), rate: Math.max(fastest, audio.playbackRate), playing });
  fastest = 0;
}

// ── 瀏覽器事件 ──────────────────────────────────────────────────────────────

const on = (name: keyof HTMLMediaElementEventMap, run: () => void) => audio.addEventListener(name, () => { if (live) run(); });
const jumpToResume = () => { if (resumeAt) audio.currentTime = resumeAt; };

on('loadedmetadata', jumpToResume);
on('durationchange', () => { if (Number.isFinite(audio.duration) && audio.duration > 0) player.set({ duration: audio.duration }); });
on('seeked', () => { if (Math.abs(audio.currentTime - resumeAt) < 3) resumeAt = 0; });
on('play', () => { wanted = true; });
on('playing', () => {
  clearTimeout(stuckTimer);
  // 有些 iPhone 剛載入時不理會跳轉，開始播之後再跳一次
  if (resumeAt && Math.abs(audio.currentTime - resumeAt) >= 3) jumpToResume();
  resumeAt = 0;
  player.set({ status: 'playing', error: '' });
  if (!reported.playing) tell(true);
});
on('waiting', () => { if (!audio.paused) { player.set({ status: 'loading' }); watchStuck(); } });
on('pause', () => {
  // 來電、拔耳機、鎖定畫面按暫停也會走到這裡
  if (audio.ended) return;
  wanted = false;
  clearTimeout(stuckTimer);
  player.set({ status: 'paused' });
  tell(false);
});
on('timeupdate', () => {
  if (resumeAt || audio.seeking) return;
  player.set({ position: audio.currentTime });
  if (audio.paused) return;
  if (player.get().status === 'loading') player.set({ status: 'playing', error: '' });
  clearTimeout(stuckTimer);
  if (retries && Date.now() - openedAt > 15_000) retries = 0;
  if (Date.now() - reported.at > REPORT_EVERY) tell(true);
  const { sleep } = player.get();
  if (typeof sleep === 'number' && Date.now() >= sleep) { player.set({ sleep: null }); pause(); toast.ok('睡眠時間到，先幫你暫停了'); }
});
on('ended', () => {
  wanted = false;
  player.set({ position: player.get().duration, status: 'paused' });
  tell(false);
  const { sleep, autoNext } = player.get();
  if (sleep === 'end') player.set({ sleep: null }); else if (autoNext) playNeighbour(1);
});
on('error', () => recover());
for (const name of ['playing', 'pause', 'seeked', 'ratechange', 'durationchange', 'ended'] as const) on(name, () => syncLockScreen(audio));

connectLockScreen({ play: resume, pause, seek, skip, next: () => playNeighbour(1), previous: () => playNeighbour(-1) });

addEventListener('online', () => { if (wanted && player.get().status === 'loading') reopen(); });
addEventListener('pagehide', () => { tell(false); flushOnLeave(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !live) return;
  // 在背景被系統中斷時，有些手機不會通知；回到畫面時對一次
  if (audio.paused && player.get().status === 'playing') player.set({ status: 'paused' });
});

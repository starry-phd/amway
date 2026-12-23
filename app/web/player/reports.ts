import type { ListenReport, ListenResult } from '../../shared/listening';
import type { SessionInfo, Track } from '../../shared/types';
import { formatBatteries } from '../../shared/battery';
import { navigate } from 'wouter/use-browser-location';
import { api, RequestError, url } from '../core/api';
import { grantFor } from '../core/grants';
import { to } from '../core/links';
import { keys, patchTrack, queryClient, refreshSession, refreshTracks } from '../core/query';
import { saved } from '../core/store';
import { toast } from '../ui/feedback';

/**
 * 把「播到哪裡」告訴伺服器。先放進待送清單再依序送出：沒有網路時留在手機裡，連上再補送，
 * 所以離線聽完也會算。真的聽了多久由伺服器自己計算。
 * 送不出去時越等越久，同一筆試滿十次就放棄；完全沒有網路時不試也不算次數。
 */
type Pending = ListenReport & { id: string; at: number; tries?: number };
const MAX_TRIES = 10;
const MAX_WAITING = 200;
const waitAfter = (tries: number) => Math.min(30 * 60_000, 15_000 * 2 ** tries);
const QUEUE = 'echo_listen_queue';
const GUEST = 'echo_guest_listened';
let queue = saved.get<Pending[]>(QUEUE, []);
let sending = false;
let retryAt = 0;
const setQueue = (next: Pending[]) => { queue = next.slice(-MAX_WAITING); saved.set(QUEUE, queue); };

export const memberId = () => queryClient.getQueryData<SessionInfo>(keys.session)?.me?.id ?? null;
const body = ({ id: _id, at, tries: _tries, ...report }: Pending): ListenReport => ({ ...report, ago: Math.min(6 * 86400, Math.max(0, (Date.now() - at) / 1000)) });

export function report(id: string, now: ListenReport) {
  const [before, last] = queue.slice(-2);
  // 還沒送出的「一直在播」只留頭尾，斷線幾小時也不會越積越多；第一筆可能正在送，不能動
  const redundant = last?.id === id && before?.id === id && before.playing && last.playing && last.rate === now.rate;
  setQueue([...(redundant ? queue.slice(0, -1) : queue), { ...now, id, at: Date.now() }]);
  void flush();
}

export async function flush() {
  if (sending || !navigator.onLine || Date.now() < retryAt) return;
  sending = true;
  try {
    while (queue.length) {
      const [first] = queue;
      try { received(first.id, await api.post<ListenResult>(url`/api/tracks/${first.id}/listen`, body(first))); } catch (error) {
        const { status } = error as RequestError;
        if (!navigator.onLine) return;
        const tries = (first.tries || 0) + 1;
        const temporary = !(status >= 400 && status < 500) || status === 429;
        if (temporary && tries < MAX_TRIES) {
          setQueue([{ ...first, tries }, ...queue.slice(1)]);
          retryAt = Date.now() + waitAfter(tries);
          return;
        }
      }
      setQueue(queue.slice(1));
    }
  } finally { sending = false; }
}

/** 關掉網頁的當下送最後一次；沒送成功的還在清單裡，下次打開會補。 */
export function flushOnLeave() {
  const last = queue.at(-1);
  if (!last) return;
  const grant = grantFor(last.id);
  void fetch(url`/api/tracks/${last.id}/listen`, {
    method: 'POST', keepalive: true, body: JSON.stringify(body(last)), headers: { 'Content-Type': 'application/json', ...(grant && { 'X-Echo-Grant': grant }) }
  }).catch(() => undefined);
}

function received(id: string, { reward, ...listen }: ListenResult) {
  patchTrack(id, { listen });
  void queryClient.invalidateQueries({ queryKey: ['listening'], refetchType: 'none' });
  if (!memberId()) saved.set(GUEST, true);
  if (reward === undefined) return;
  if (reward) { toast.reward(`聽完了！獲得 ${formatBatteries(reward)} 顆電池`); void refreshSession(); return; }
  const track = queryClient.getQueryData<Track[]>(keys.tracks)?.find(item => item.id === id);
  if (memberId()) toast.ok(track?.commentReward ? `聽完了！寫心得可以拿 ${formatBatteries(track.commentReward)} 顆電池` : '聽完了！', { label: '寫心得', run: () => navigate(`${to.track(id)}#comments`) });
  else toast.ok('聽完了！登入後會幫你保留紀錄');
}

/** 登入前在這台裝置聽的，登入後併進會員。 */
async function claimGuestListening() {
  if (!saved.get(GUEST, false)) return;
  const { merged, reward } = await api.post<{ merged: number; reward: number }>('/api/listening/claim');
  saved.set(GUEST, false);
  if (merged) void refreshTracks();
  if (reward) { toast.reward(`登入前聽完的錄音，獲得 ${formatBatteries(reward)} 顆電池`); void refreshSession(); }
}

const switches = new Set<() => void>();
/** 登出，或換成另一位會員時要做的清理。 */
export const onMemberLeave = (run: () => void) => { switches.add(run); };

let current: string | null | undefined;
queryClient.getQueryCache().subscribe(({ type, query }) => {
  if (type !== 'updated' || query.queryKey[0] !== keys.session[0] || !query.state.data) return;
  const id = memberId();
  if (id === current) return;
  const left = Boolean(current);
  current = id;
  if (left) { setQueue([]); switches.forEach(run => run()); }
  if (id) void claimGuestListening().catch(() => undefined);
});

addEventListener('online', () => { retryAt = 0; void flush(); });
setTimeout(() => void flush(), 3000);

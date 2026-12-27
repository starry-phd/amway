import { useQuery } from '@tanstack/react-query';
import { IdCard, LogIn } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatBatteries } from '../../shared/battery';
import { WAYS, WAY_NAMES, type MergeOffer, type Way } from '../../shared/logins';
import type { Me } from '../../shared/types';
import { Avatar, Button, ConfirmHere, Sheet, Spinner, cx } from '../ui';
import { WayLogo } from '../ui/logos';
import { toast } from '../ui/feedback';
import { api } from './api';
import { queryClient, refreshAll, refreshSession, useSession } from './query';
import { createStore } from './store';

const dialog = createStore({ open: false, reason: '' });
const RETURN_KEY = 'echo_login_return';

/** 需要登入的動作：`if (!me) return askLogin('登入後就能留言')`。 */
export const askLogin = (reason = '登入後，收聽進度和收藏會跟著你到每一台裝置。') => dialog.set({ open: true, reason });

const SKIP_SSO = 'echo_skip_sso';
const CENTRAL = 'https://id.starry.phd/api';

/** 已經在別的繁星 App 登入過，就直接帶進來。每次開啟網站試一次；失敗就當作沒這回事，使用者照常自己登入。 */
export async function silentLogin() {
  try {
    if (location.hostname !== 'echo.starry.phd' || localStorage.getItem(SKIP_SSO) || sessionStorage.getItem(SKIP_SSO)) return;
    sessionStorage.setItem(SKIP_SSO, '1');
    const central = await fetch(`${CENTRAL}/ecosystem/session`, { credentials: 'include' }).then(response => response.json());
    if (!central.authenticated) return;
    const { code } = await fetch(`${CENTRAL}/apps/echostars/ticket`, { method: 'POST', credentials: 'include' }).then(response => response.json());
    if (!code) return;
    await api.post('/api/session/ticket', { code });
    await refreshAll();
  } catch { /* 之後再自己登入 */ }
}

export async function logout() {
  await api.delete('/api/session');
  try { localStorage.setItem(SKIP_SSO, '1'); } catch { /* 沒有儲存空間時，下次開啟會再自動帶入 */ }
  await refreshAll();
  toast.ok('已經登出');
}

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;

let script: Promise<any> | null = null;
function loadGoogle(): Promise<any> {
  script ??= new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = 'https://accounts.google.com/gsi/client';
    tag.async = true;
    tag.onload = () => resolve((window as any).google);
    tag.onerror = () => { script = null; tag.remove(); reject(new Error('連不上 Google 登入，請確認網路後再試')); };
    document.head.append(tag);
  });
  return script;
}

/** quiet：接著要在原地問合併，不跳提示，免得蓋住按鈕。 */
async function finish(isNew: boolean, name?: string, quiet = false) {
  try { localStorage.removeItem(SKIP_SSO); } catch { /* 沒有儲存空間就算了 */ }
  dialog.set({ open: false });
  await refreshAll();
  if (quiet) return;
  toast.ok(isNew ? '歡迎加入繁星回聲！到「我的」填寫基本資料可以拿到電池' : `歡迎回來${name ? `，${name}` : ''}`);
}

/** 記住現在這一頁，整頁跳走再回來時還在原地。 */
function rememberPage() { try { sessionStorage.setItem(RETURN_KEY, location.pathname + location.search); } catch { /* 回首頁也可以 */ } }

const MERGE_KEY = ['session', 'merge'];
const refreshMerge = () => queryClient.invalidateQueries({ queryKey: MERGE_KEY });

/** 要連結的登入方式是自己的另一個帳號時，在原地問要不要合併成一個。 */
export function MergeHere() {
  const { data } = useQuery({ queryKey: MERGE_KEY, queryFn: () => api.get<{ offer: MergeOffer | null }>('/api/session/merge'), staleTime: 0, retry: false });
  const [busy, setBusy] = useState(false), offer = data?.offer;
  if (!offer) return null;
  const answer = async (yes: boolean) => {
    setBusy(true);
    try {
      await (yes ? api.post('/api/session/merge') : api.delete('/api/session/merge'));
      queryClient.setQueryData(MERGE_KEY, { offer: null });
      if (yes) { await refreshAll(); toast.ok('合併好了，以後用哪一種登入都是同一個帳號'); }
    } catch (error) { toast.error(error); void refreshMerge(); } finally { setBusy(false); }
  };
  const name = WAY_NAMES[offer.way], gap = /^[A-Z]/.test(name) ? ' ' : '';
  return (
    <ConfirmHere className="mb-3" yes="合併成一個" no="先不要" busy={busy} onYes={() => void answer(true)} onNo={() => void answer(false)}>
      <span className="grid gap-3">
        <span>{offer.confirmed ? `你以前用另一個${name}登入過，那是你的另一個帳號，要合併成一個嗎？` : <>這個{gap}{name}{gap}是你的另一個帳號，要合併成一個嗎？</>}</span>
        <MergeCard title="留下" side={offer.keep} />
        <MergeCard title="併進去" side={offer.gone} />
        <span className="font-normal text-muted">收聽紀錄、收藏、心得{offer.moving > 0 && `和 ${formatBatteries(offer.moving)} 顆電池`}會搬到留下的帳號。{offer.moving < offer.gone.batteries && '新會員送的、填資料和獎銜送的電池，一個人只算一次。'}合併後不能再分開。</span>
      </span>
    </ConfirmHere>
  );
}
const MergeCard = ({ title, side }: { title: string; side: MergeOffer['keep'] }) => (
  <span className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3">
    <Avatar person={side} size={44} />
    <span className="grid min-w-0 flex-1 gap-0.5">
      <span className="flex flex-wrap gap-x-2"><span className="text-brand-ink">{title}</span><span className="min-w-0 break-words">{side.name}</span></span>
      <span className="text-sm font-normal text-muted">{side.logins.map(way => WAY_NAMES[way]).join('、')}</span>
      <span className="text-sm font-normal text-muted">電池 {formatBatteries(side.batteries)} 顆・聽過 {side.listens} 場</span>
    </span>
  </span>
);

async function linked(way: Way) {
  await refreshAll();
  toast.ok(`已經連結${/^[A-Z]/.test(WAY_NAMES[way]) ? ' ' : ''}${WAY_NAMES[way]}，以後用哪一種登入都是同一個帳號`);
}

/** 從 Google（iPhone／iPad）、LINE、Apple、寰宇整頁跳轉回來：回到原本那一頁並顯示結果。 */
export function completeRedirectLogin() {
  const result = new URLSearchParams(location.search).get('login');
  if (!result) return;
  // 連結的結果在「我的」。LINE 有時會用另一個瀏覽器回來，那裡沒有記住原本的頁面
  let back = result === 'merge' || result === 'ok:merge' || result.startsWith('linked:') ? '/me' : '/';
  try { back = (!result.endsWith('merge') && sessionStorage.getItem(RETURN_KEY)) || back; sessionStorage.removeItem(RETURN_KEY); } catch { /* 沒有就回首頁 */ }
  history.replaceState(null, '', back.startsWith('/') && !back.startsWith('//') ? back : '/');
  setTimeout(() => {
    const way = WAYS.find(way => result === `linked:${way}`);
    if (way) void linked(way);
    else if (result === 'merge') void refreshMerge();
    else if (result === 'ok' || result === 'new') void finish(result === 'new');
    // 登入成功，另外有事要說：以前的編號有另一個帳號，問要不要合併，或說明為什麼不能合併
    else if (result.startsWith('ok:')) void finish(false, '', result === 'ok:merge').then(() => { if (result !== 'ok:merge') toast.error(result.slice(3)); });
    else toast.error(result);
  }, 0);
}

/** iPhone 上的 LINE 會跳到它的 App 登入，回來時一律開 Safari。人不在 Safari（桌面圖示、Chrome 等）就會認不得，所以請它留在原地登入。 */
const staysHere = () => isIos() && (matchMedia('(display-mode: standalone)').matches || /CriOS|FxiOS|EdgiOS/.test(navigator.userAgent));

/** LINE、Apple、寰宇：直接前往對方的登入頁，回來時由 completeRedirectLogin 顯示結果。link 是把它連到現在的帳號。 */
export function useWay(link: boolean) {
  const [busy, setBusy] = useState<Way | null>(null);
  // 在對方的網頁按「上一頁」回來時，瀏覽器會還原離開前的畫面，按鈕要能再按
  useEffect(() => { const back = () => setBusy(null); addEventListener('pageshow', back); return () => removeEventListener('pageshow', back); }, []);
  const go = async (way: Way) => {
    setBusy(way);
    try {
      const { url } = await api.post<{ url: string }>(`/api/session/${way}`, { link, stay: staysHere() });
      rememberPage();
      location.assign(url);
    } catch (error) { setBusy(null); toast.error(error); }
  };
  return { busy, go };
}
export const HGLOBAL_NOTE = '會把你的會員編號、名字、大頭照、登入信箱給這個網站';

/** Google 規定一定要用它自己畫的按鈕。link 是把它連到現在的帳號。 */
export function GoogleButton({ link = false, onDone }: { link?: boolean; onDone?: () => void }) {
  const clientId = useSession().data?.googleClientId;
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'busy' | string>('loading');
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (!clientId) { void refreshSession(); return; }
    let alive = true;
    setState('loading');
    // iPhone 會整頁跳去 Google，先記下這次是要連結
    Promise.all([loadGoogle(), link && isIos() ? api.post('/api/session/google/start') : null]).then(([google]) => {
      if (!alive || !host.current) return;
      rememberPage();
      google.accounts.id.initialize({
        client_id: clientId, use_fedcm_for_button: true,
        ...(isIos() ? { ux_mode: 'redirect', login_uri: `${location.origin}/` } : { ux_mode: 'popup' }),
        callback: async ({ credential }: { credential: string }) => {
          setState('busy');
          try {
            if (link) { const { merge } = await api.post<{ merge: boolean }>('/api/session/google', { credential }); await (merge ? refreshMerge() : linked('google')); }
            else { const { me, isNew } = await api.post<{ me: Me; isNew: boolean }>('/api/session', { credential }); await finish(isNew, me.name); }
            done.current?.();
          } catch (error) { setState((error as Error).message); }
        }
      });
      google.accounts.id.renderButton(host.current, { theme: 'filled_blue', size: 'large', shape: 'pill', text: link ? 'continue_with' : 'signin_with', locale: 'zh_TW', width: Math.min(320, innerWidth - 80) });
      setState('ready');
    }).catch(error => alive && setState(error.message));
    return () => { alive = false; };
  }, [clientId, link]);

  return <div className="grid justify-items-center gap-2 text-center">
    {(state === 'loading' || state === 'busy') && <Spinner label={state === 'loading' ? '準備登入' : link ? '連結中' : '登入中'} />}
    <div ref={host} className={state === 'busy' ? 'hidden' : 'min-h-11'} style={{ colorScheme: 'light' }} />
    {!['loading', 'ready', 'busy'].includes(state) && <p role="alert" className="text-bad">{state}</p>}
  </div>;
}

/** LINE、Apple 規定的顏色，每一款介面都一樣。 */
const LOOKS: Partial<Record<Way, string>> = { line: 'bg-[#06c755] text-white', apple: 'bg-black text-white ring-1 ring-white/40' };

export function LoginSheet() {
  const { open, reason } = dialog.use(state => state);
  const { busy, go } = useWay(false);
  const ways = useSession().data?.loginWays ?? ['google'];
  return (
    <Sheet open={open} onClose={() => dialog.set({ open: false })} title="登入繁星回聲" hint="第一次登入會自動建立會員，基本資料可以之後再填。原本就有帳號的人，請先用原本的方式登入，再到「我的」的「登入方式」連結其他的。已經變成兩個帳號也沒關係，在那裡按「連結」就能合併。">
      <div className="grid justify-items-center gap-3 pb-4 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-tint text-brand-ink [@media(max-height:640px)]:hidden"><LogIn className="size-7" aria-hidden /></span>
        <p>{reason}</p>
        <GoogleButton />
        <div className="grid w-full max-w-80 gap-3">
          {ways.map(way => way === 'line' || way === 'apple' ? (
            <button key={way} type="button" disabled={Boolean(busy)} aria-busy={busy === way} onClick={() => void go(way)}
              className={cx('flex min-h-11 w-full items-center justify-center gap-2 rounded-full px-5 font-semibold transition active:scale-[.97] disabled:opacity-60', LOOKS[way])}>
              <WayLogo way={way} className="size-5" />用 {WAY_NAMES[way]} 登入
            </button>
          ) : way === 'hglobal' && <div key={way} className="grid gap-1.5">
            <Button block variant="outline" icon={IdCard} disabled={Boolean(busy)} busy={busy === way} onClick={() => void go(way)}>用寰宇帳號登入</Button>
            <p className="break-keep text-sm text-muted">{HGLOBAL_NOTE}</p>
            <p className="break-keep text-sm text-muted">以前用過？用原本的方式登入，再連結寰宇帳號</p>
          </div>)}
        </div>
      </div>
    </Sheet>
  );
}

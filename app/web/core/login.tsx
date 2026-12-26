import { IdCard, LogIn } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Me } from '../../shared/types';
import { Button, Sheet, Spinner } from '../ui';
import { toast } from '../ui/feedback';
import { api } from './api';
import { refreshAll, refreshSession, useSession } from './query';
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

async function finish(isNew: boolean, name?: string) {
  try { localStorage.removeItem(SKIP_SSO); } catch { /* 沒有儲存空間就算了 */ }
  dialog.set({ open: false });
  await refreshAll();
  toast.ok(isNew ? '歡迎加入繁星回聲！到「我的」填寫基本資料可以拿到電池' : `歡迎回來${name ? `，${name}` : ''}`);
}

/** 從 Google 整頁跳轉回來（iPhone／iPad）：回到原本那一頁並顯示結果。 */
export function completeRedirectLogin() {
  const result = new URLSearchParams(location.search).get('login');
  if (!result) return;
  let back = '/';
  try { back = sessionStorage.getItem(RETURN_KEY) || '/'; sessionStorage.removeItem(RETURN_KEY); } catch { /* 沒有就回首頁 */ }
  history.replaceState(null, '', back.startsWith('/') && !back.startsWith('//') ? back : '/');
  setTimeout(() => {
    if (result === 'linked') { void refreshAll(); toast.ok('已經連結寰宇帳號，以後兩種方式都能登入'); }
    else if (result === 'ok' || result === 'new') void finish(result === 'new');
    else toast.error(result);
  }, 0);
}

/** 用寰宇帳號登入，或把它連到現在的帳號：直接前往會員中心，回來時由 completeRedirectLogin 顯示結果。 */
export function useHglobal(link: boolean) {
  const [busy, setBusy] = useState(false);
  // 在會員中心按「上一頁」回來時，瀏覽器會還原離開前的畫面，按鈕要能再按
  useEffect(() => { const back = () => setBusy(false); addEventListener('pageshow', back); return () => removeEventListener('pageshow', back); }, []);
  const go = async () => {
    setBusy(true);
    try {
      const { url } = await api.post<{ url: string }>('/api/session/hglobal', { link });
      try { sessionStorage.setItem(RETURN_KEY, location.pathname + location.search); } catch { /* 回首頁也可以 */ }
      location.assign(url);
    } catch (error) { setBusy(false); toast.error(error); }
  };
  return { busy, go };
}
export const HGLOBAL_NOTE = '會把你的會員編號、名字、大頭照給這個網站';

export function LoginSheet() {
  const hglobal = useHglobal(false);
  const { open, reason } = dialog.use(state => state);
  const clientId = useSession().data?.googleClientId;
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'busy' | string>('loading');

  useEffect(() => {
    if (!open || !clientId) { if (open) void refreshSession(); return; }
    let alive = true;
    setState('loading');
    loadGoogle().then(google => {
      if (!alive || !host.current) return;
      try { sessionStorage.setItem(RETURN_KEY, location.pathname + location.search); } catch { /* 回首頁也可以 */ }
      google.accounts.id.initialize({
        client_id: clientId, use_fedcm_for_button: true,
        ...(isIos() ? { ux_mode: 'redirect', login_uri: `${location.origin}/` } : { ux_mode: 'popup' }),
        callback: async ({ credential }: { credential: string }) => {
          setState('busy');
          try {
            const { me, isNew } = await api.post<{ me: Me; isNew: boolean }>('/api/session', { credential });
            await finish(isNew, me.name);
          } catch (error) { setState((error as Error).message); }
        }
      });
      google.accounts.id.renderButton(host.current, { theme: 'filled_blue', size: 'large', shape: 'pill', text: 'signin_with', locale: 'zh_TW', width: Math.min(320, innerWidth - 80) });
      setState('ready');
    }).catch(error => alive && setState(error.message));
    return () => { alive = false; };
  }, [open, clientId]);

  const failed = !['loading', 'ready', 'busy'].includes(state);
  return (
    <Sheet open={open} onClose={() => dialog.set({ open: false })} title="登入繁星回聲" hint="第一次登入會自動建立會員，基本資料可以之後再填。原本就有帳號的人，請先用原本的方式登入，再到「我的」連結寰宇帳號，不然會變成另一個新帳號。">
      <div className="grid justify-items-center gap-4 pb-4 text-center">
        <span className="grid size-16 place-items-center rounded-full bg-tint text-brand-ink"><LogIn className="size-8" aria-hidden /></span>
        <p>{reason}</p>
        {(state === 'loading' || state === 'busy') && <Spinner label={state === 'busy' ? '登入中' : '準備登入'} />}
        <div ref={host} className={state === 'busy' ? 'hidden' : 'min-h-11'} style={{ colorScheme: 'light' }} />
        {failed && <p role="alert" className="text-bad">{state}</p>}
        {state !== 'busy' && <div className="grid w-full max-w-80 gap-1.5">
          <Button block variant="outline" icon={IdCard} busy={hglobal.busy} onClick={() => void hglobal.go()}>用寰宇帳號登入</Button>
          <p className="text-sm text-muted">{HGLOBAL_NOTE}</p>
        </div>}
      </div>
    </Sheet>
  );
}

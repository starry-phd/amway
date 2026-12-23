/** 登入狀態、深淺色與系統通知。 */
import {api} from './api.js';
import {$, dialog, h, icon, toast} from './dom.js';

export const session = {member: null, pushKey: ''};

export async function loadSession() {
  try { Object.assign(session, await api('/api/session')); } catch { /* 讀不到登入狀態時，仍可照常下載 */ }
  const button = $('#account');
  const {member} = session;
  button.hidden = false;
  button.replaceChildren(...(member
    ? [member.avatar ? h('img', {src: member.avatar, alt: '', referrerPolicy: 'no-referrer', onerror: event => event.target.remove()}) : null, h('span', {}, member.name)].filter(Boolean)
    : ['登入']));
  button.onclick = member ? openAccount : () => location.assign('/auth/login');
  if (member) void refreshPush();
  return member;
}

function openAccount() {
  const push = pushSupported() && Notification.permission !== 'granted' && h('button', {
    className: 'btn', type: 'button', onclick: async event => { if (await enablePush()) event.target.remove(); },
  }, session.member.isOwner ? '開啟手機通知' : '修好連結時通知我');
  dialog(session.member.name,
    h('p', {}, '你的下載紀錄和收藏會跟著帳號，在任何裝置登入都看得到。'),
    h('div', {className: 'row'}, session.member.isOwner && h('a', {className: 'btn sun', href: '/accounts'}, '微信帳號'), session.member.isOwner && h('a', {className: 'btn', href: '/videos'}, '影片庫'), session.member.isOwner && h('a', {className: 'btn', href: '/settings'}, '設定'), push, h('button', {className: 'btn', type: 'button', onclick: async () => {
      await api('/api/logout', {}).catch(() => {});
      location.assign('/');
    }}, '登出')));
}

export function setupTheme() {
  const button = $('#theme');
  const show = () => button.replaceChildren(icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'));
  button.onclick = () => {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('theme', theme);
    show();
  };
  show();
}

export const pushSupported = () => Boolean(session.pushKey && 'PushManager' in window && 'serviceWorker' in navigator);

async function sendSubscription(registration) {
  const key = Uint8Array.from(atob(session.pushKey.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
  const subscription = await registration.pushManager.getSubscription()
    || await registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key});
  await api('/api/push', subscription.toJSON());
}

export async function enablePush() {
  try {
    if (await Notification.requestPermission() !== 'granted') {
      toast('瀏覽器沒有允許通知，可以到網站設定裡開啟', 'bad');
      return false;
    }
    await navigator.serviceWorker.register('/sw.js');
    await sendSubscription(await navigator.serviceWorker.ready);
    toast('已開啟通知');
    return true;
  } catch {
    toast('這個裝置暫時無法開啟通知', 'bad');
    return false;
  }
}

/** 已允許通知的裝置，登入後自動接回，不必重新設定。 */
async function refreshPush() {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  await sendSubscription(await navigator.serviceWorker.ready).catch(() => {});
}

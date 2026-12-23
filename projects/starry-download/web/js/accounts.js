/** 微信帳號：加入多個視頻號帳號，管理每個帳號的存檔與同步。 */
import {loadSession, setupTheme} from './account.js';
import {api} from './api.js';
import {$, h} from './dom.js';
import {syncSection} from './sync.js';

setupTheme();
const member = await loadSession();
if (member?.isOwner) {
  $('#accounts').replaceChildren(syncSection());
  // 各平台的連接狀況，卡片上的進度與選項要用。
  Promise.all([api('/api/youtube'), api('/api/platforms'), api('/api/youtube/channels')]).then(([youtube, others, {channels, default: defaultChannel}]) =>
    document.dispatchEvent(new CustomEvent('platforms', {detail: {youtube, channels, defaultChannel, ...others}})), () => {});
} else {
  $('#accounts').replaceChildren(h('section', {className: 'box'}, h('h2', {}, member ? '這裡只有頻道擁有者能用' : '請先登入'),
    h('div', {className: 'row'}, h('a', {className: 'btn sun', href: member ? '/' : '/auth/login'}, member ? '回首頁' : '登入'))));
}

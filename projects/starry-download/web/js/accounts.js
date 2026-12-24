/** 微信帳號：加入多個視頻號帳號，管理每個帳號的存檔與同步。 */
import {loadSession, setupTheme} from './account.js';
import {api} from './api.js';
import {$, h, sign, tip} from './dom.js';
import {syncSection} from './sync.js';

setupTheme();
const member = await loadSession();
if (member?.isOwner) {
  $('h1').append(tip('微信帳號', sign('done', '綠色', '全部完成。階段的「1」「2」變成綠色，是那個階段已經打開。'), sign('working', '黃色', '還在進行，關掉網頁也會繼續。'), sign('bad', '紅色', '有問題或重要提醒，要你看一下。'),
    '展開帳號以後，每條進度條的顏色都不同，只是分辨雲端硬碟、封面圖、YouTube 這些項目。'));
  $('#accounts').replaceChildren(syncSection());
  // 各平台的連接狀況，卡片上的進度與選項要用。
  Promise.all([api('/api/youtube'), api('/api/platforms'), api('/api/youtube/channels')]).then(([youtube, others, {channels, default: defaultChannel}]) =>
    document.dispatchEvent(new CustomEvent('platforms', {detail: {youtube, channels, defaultChannel, ...others}})), () => {});
} else {
  $('#accounts').replaceChildren(h('section', {className: 'box'}, h('h2', {}, member ? '這裡只有頻道擁有者能用' : '請先登入'),
    h('div', {className: 'row'}, h('a', {className: 'btn sun', href: member ? '/' : '/auth/login'}, member ? '回首頁' : '登入'))));
}

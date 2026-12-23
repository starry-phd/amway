/** 設定頁的「微信自動同步」：連接 TikHub、加入視頻號帳號。每個帳號的開關與進度在 sync-card.js。 */
import {enablePush, pushSupported} from './account.js';
import {api} from './api.js';
import {h, toast} from './dom.js';
import {agree, firstRead, money, paid, PRICE} from './pay.js';
import {busy, button, known, sourceCard} from './sync-card.js';

export const TIKHUB = 'https://user.tikhub.io/';

/** returned 是從 Google 登入回來時網址上的結果。 */
export function syncSection(returned = new URLSearchParams()) {
  const body = h('div', {className: 'sync-body'}, h('p', {}, '讀取中…'));
  const cards = h('div', {className: 'sync-body'});
  let shown = [];

  const key = h('input', {type: 'password', required: true, autocomplete: 'off', placeholder: '貼上 TikHub 金鑰', 'aria-label': 'TikHub 金鑰'});
  const connect = h('button', {className: 'btn sun', type: 'submit'}, '連接');
  const setup = h('div', {className: 'sync-body'},
    h('p', {}, '微信不讓外部程式列出帳號的影片，所以要透過付費服務 TikHub 讀取，每查一次約 US$0.01。'),
    h('ol', {className: 'steps'},
      h('li', {}, '到 ', h('a', {href: TIKHUB, target: '_blank', rel: 'noopener'}, 'TikHub 後台（user.tikhub.io）'), ' 註冊並登入。'),
      h('li', {}, '儲值。贈送的試用額度不能查視頻號；第一次讀 1,000 支影片的清單，大約需要 US$1.3。'),
      h('li', {}, '在後台建立 API 金鑰，複製後貼到這裡。')),
    h('form', {className: 'row', onsubmit: event => {
      event.preventDefault();
      void busy(connect, async () => {
        await api('/api/sync/key', {key: key.value});
        key.value = '';
        toast('TikHub 已連接');
        await load();
      });
    }}, key, connect));

  const balance = h('span', {});
  const service = h('div', {className: 'sync-key'}, h('strong', {}, 'TikHub'), balance, h('a', {className: 'btn small', href: TIKHUB, target: '_blank', rel: 'noopener'}, '打開 TikHub'), button('更換金鑰', () => { setup.hidden = !setup.hidden; if (!setup.hidden) key.focus(); }, 'btn small'),
    button('中斷', async event => {
      if (!confirm('中斷 TikHub？所有帳號都會停止同步，進度會保留。')) return;
      await busy(event.target, async () => { await api('/api/sync/key', {}, 'DELETE'); await load(); });
    }, 'btn small'));

  const channel = h('input', {type: 'text', required: true, autocomplete: 'off', spellcheck: false, placeholder: 'https://weixin.qq.com/sph/…', 'aria-label': '影片分享連結'});
  const submit = h('button', {className: 'btn sun', type: 'submit'}, paid('加入帳號'));
  const joined = /^UC/.test(returned.get('youtube')) ? returned.get('youtube') : '';
  let pending = Boolean(joined);
  const prefix = h('input', {type: 'text', maxLength: 60, value: '微信安利君'});
  const useLists = h('input', {type: 'checkbox', checked: true});
  const add = h('form', {className: 'sync-settings', onsubmit: event => {
    event.preventDefault();
    void busy(submit, async () => {
      const answer = await agree({title: '加入帳號', every: '每 1,000 支影片', low: firstRead(1000, useLists.checked), yes: '讀取清單', notes: [
        '向 TikHub 讀取這個帳號的影片清單，只收這一次。', '讀好後，影片會自動存到你的 Google 雲端硬碟，下載不花錢。', '不會傳到其他平台，要傳時再打開第二階段。',
      ]});
      if (answer !== 'pay') return;
      await api('/api/sync', {channelId: channel.value, prefix: prefix.value, lists: useLists.checked, youtubeChannel: joined || known.linked?.defaultChannel, pay: true});
      channel.value = '';
      adder.open = false;
      toast('已加入，正在讀取影片清單');
      await load();
    });
  }}, h('p', {}, '貼上這個帳號任何一支影片的分享連結。'), channel,
  h('label', {className: 'field'}, h('span', {}, '資料夾與播放清單的名稱開頭'), prefix),
  h('label', {className: 'check'}, useLists, '也讀取播放清單（費用多一些）'), h('div', {className: 'row'}, submit));
  const adder = h('details', {className: 'sync'}, h('summary', {}, '加入帳號'), add);
  const bell = pushSupported() && Notification.permission !== 'granted' && h('button', {className: 'btn', type: 'button', onclick: async () => { if (await enablePush()) bell.remove(); }}, '有新的播放清單時通知我');
  const redraw = () => shown.forEach(card => card.refresh());
  const readChannels = async () => {
    if (!known.linked?.odysee?.connected) return;
    known.channels = (await api('/api/platforms/odysee')).channels;
    redraw();
  };
  document.addEventListener('platforms', ({detail}) => {
    known.linked = detail;
    redraw();
    readChannels().catch(error => toast(error.message, 'bad'));
  });
  // 到 Odysee 開好新頻道再切回來，就看得到新的頻道。
  document.addEventListener('visibilitychange', () => { if (!document.hidden) readChannels().catch(() => {}); });

  let running = false;
  const show = data => {
    running = data.sources.some(source => source.running);
    setup.hidden = data.connected;
    service.hidden = !data.connected;
    adder.hidden = !data.connected;
    if (!data.sources.length) adder.open = true;
    if (shown.map(({id}) => id).join() !== data.sources.map(({id}) => id).join()) {
      shown = data.sources.map(source => sourceCard(source, load, async () => { shown = []; await load(); }));
      cards.replaceChildren(...shown.map(({node}) => node));
    } else data.sources.forEach((source, index) => shown[index].update(source));
  };
  /** 剛連接好的 YouTube 頻道，直接用在還沒開始上傳的帳號，不必再找一次設定。 */
  const adopt = async sources => {
    for (const {id, name, settings, platforms} of sources) {
      if (settings.publish || platforms.youtube?.done || settings.youtubeChannel === joined) continue;
      await api(`/api/sync/${id}`, {settings: {youtubeChannel: joined}});
      toast(`「${name}」會同步到新的 YouTube 頻道`);
    }
  };
  const load = async () => {
    let data = await api('/api/sync');
    if (pending) {
      pending = false;
      await adopt(data.sources);
      data = await api('/api/sync');
    }
    show(data);
    if (!body.contains(cards)) body.replaceChildren(...[service, setup, cards, bell, adder].filter(Boolean));
    if (data.connected) {
      api('/api/sync/key').then(result => { balance.textContent = result.balance === null ? '已連接' : result.balance < PRICE ? '還沒儲值，要先到 TikHub 儲值才能使用' : `餘額 ${money(result.balance)}`; }, error => { balance.textContent = error.message; });
    }
  };
  load().catch(error => body.replaceChildren(h('p', {}, error.message)));
  // 正在處理影片時更新得快一點；切回這個頁面時馬上更新。
  let skipped = 0;
  const refresh = () => {
    skipped = 0;
    if (!document.hidden && shown.length) api('/api/sync').then(show, () => {}); // 暫時連不上就等下一次
  };
  setInterval(() => { if (running || ++skipped >= 3) refresh(); }, 5000);
  document.addEventListener('visibilitychange', refresh);

  return h('section', {className: 'box', id: 'sync'}, h('h2', {}, '微信自動同步'),
    h('p', {}, '先把一個視頻號帳號的影片全部存到雲端硬碟，再選要把哪些傳到影音平台。'), body);
}

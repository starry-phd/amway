/** 「微信帳號」頁：連接 TikHub、加入視頻號帳號。每個帳號的開關與進度在 sync-card.js。 */
import {enablePush, pushSupported} from './account.js';
import {plain} from './placing.js';
import {api} from './api.js';
import {agreeToSpend, readQuota, uploadCost} from './cost.js';
import {busy, button, h, icon, item, keepFresh, tip, toast} from './dom.js';
import {overviewRow} from './overview.js';
import {agree, firstRead, money, paid, PRICE} from './pay.js';
import {known, sourceCard, summaryOf} from './sync-card.js';

export const TIKHUB = 'https://user.tikhub.io/';

const MOST = 10; // 一次最多加入幾個帳號

/** 剛連接好的 YouTube 頻道，直接用在還沒開始上傳的帳號，不必再找一次設定。 */
export async function adoptChannel(joined) {
  const {sources} = await api('/api/sync');
  for (const {id, name, settings, platforms} of sources) {
    if (settings.publish || platforms.youtube?.done || settings.youtubeChannel === joined) continue;
    await api(`/api/sync/${id}`, {settings: {youtubeChannel: joined}});
    toast(`「${name}」會同步到新的 YouTube 頻道`);
  }
}

export function syncSection() {
  const body = h('div', {className: 'sync-body'}, h('p', {}, '讀取中…'));
  const cards = h('div', {className: 'members'}), rows = new Map(), overview = overviewRow();
  // 影片庫放在總覽上面，一次看所有視頻號
  const stock = h('span'), library = h('a', {className: 'member library-row', href: '/videos?source=all', hidden: true}, h('strong', {}, '影片庫'), stock, icon('next'));
  const shelved = h('span'), shelves = h('a', {className: 'member library-row', href: '/playlists', hidden: true}, h('strong', {}, '播放清單'), shelved, icon('next'));
  let shown = [], sources = [];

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

  const balance = h('span', {}), funds = h('p', {});
  const {node: service, value} = item('TikHub', null, funds, h('div', {className: 'acts'}, h('a', {className: 'btn small', href: TIKHUB, target: '_blank', rel: 'noopener'}, '打開 TikHub'), button('更換金鑰', () => { setup.hidden = !setup.hidden; if (!setup.hidden) key.focus(); }, 'btn small'),
    button('中斷', async event => {
      if (!confirm('中斷 TikHub？所有帳號都會停止同步，進度會保留。')) return;
      await busy(event.target, async () => { await api('/api/sync/key', {}, 'DELETE'); await load(); });
    }, 'btn small')));
  service.classList.add('service');
  value.append(balance);

  const channel = h('textarea', {rows: 3, required: true, autocomplete: 'off', spellcheck: false, placeholder: 'https://weixin.qq.com/sph/…', 'aria-label': '影片分享連結'});
  const submit = h('button', {className: 'btn sun', type: 'submit'}, paid('加入帳號'));
  const nameInput = h('input', {type: 'text', maxLength: 60, placeholder: '例如：微信安利'});
  const results = h('ul', {className: 'added', role: 'status'});
  const linksIn = () => [...new Set(channel.value.match(/https?:\/\/weixin\.qq\.com\/sph\/[A-Za-z0-9]+|\bsph[A-Za-z0-9_-]{6,40}\b/g) || [])];
  const naming = h('label', {className: 'field'}, h('span', {}, '帳號名稱', tip('帳號名稱', '雲端硬碟的資料夾用這個名稱，播放清單的開頭是「帳號名稱-」。', '留空就用「微信＋視頻號的名稱」。')), nameInput);
  channel.addEventListener('input', () => { naming.hidden = linksIn().length > 1; }); // 一次加好幾個時，各用自己的帳號名稱
  const add = h('form', {className: 'sync-settings', onsubmit: event => {
    event.preventDefault();
    void busy(submit, async () => {
      const links = linksIn(), several = links.length > 1;
      if (!links.length) throw new Error('請貼上影片的分享連結，開頭是 https://weixin.qq.com/sph/');
      if (links.length > MOST) throw new Error(`一次最多加入 ${MOST} 個帳號`);
      const answer = await agree({title: several ? `加入 ${links.length} 個帳號` : '加入帳號', every: several ? '每個帳號，每 1,000 支影片' : '每 1,000 支影片', low: firstRead(1000), yes: '讀取清單', notes: [
        several ? `向 TikHub 讀取這 ${links.length} 個帳號的影片清單，每個帳號只收一次。` : '向 TikHub 讀取這個帳號的影片清單，只收這一次。', `影片越多費用越高。TikHub 目前${funds.textContent}。`, '一邊讀清單，一邊把影片存到你的 Google 雲端硬碟，下載不花錢。', '不會傳到其他平台，要傳時再打開第二階段。',
      ]});
      if (answer !== 'pay') return;
      const left = [];
      results.replaceChildren();
      for (const link of links) {
        const line = h('li', {}, `${link}：加入中…`);
        results.append(line);
        try {
          const {name} = await api('/api/sync', {channelId: link, name: several ? '' : nameInput.value, youtubeChannel: known.linked?.defaultChannel, pay: true});
          line.textContent = `「${name}」已加入，開始讀清單並存到雲端硬碟`;
        } catch (error) {
          left.push(link);
          line.className = 'bad';
          line.textContent = `${link}：${error.message}`;
        }
      }
      channel.value = left.join('\n');
      naming.hidden = left.length > 1;
      if (!left.length) nameInput.value = '';
      await load();
    });
  }}, h('strong', {}, '貼上影片的分享連結', tip('貼上影片的分享連結', `每個帳號貼一支影片就好，一行一個，一次最多 ${MOST} 個。`, '讀清單會付費，按下按鈕會先顯示金額，同意才開始。')), channel, naming,
  h('div', {className: 'row'}, submit), results);
  const adder = h('details', {className: 'sync adder'}, h('summary', {}, '＋ 加入視頻號'), add);
  const warning = h('section', {className: 'caution', 'aria-label': '重要提醒'}, h('strong', {}, '請不要刪掉雲端硬碟裡的影片', tip('請不要刪掉雲端硬碟裡的影片', '傳到其他平台、以後補傳都要靠這些檔案，刪掉就傳不了了。', '改名、搬資料夾沒關係。')));
  const bell = pushSupported() && Notification.permission !== 'granted' && h('button', {className: 'btn small', type: 'button', onclick: async () => { if (await enablePush()) bell.remove(); }}, '有新的播放清單時通知我');
  /** 每個帳號那一列的狀況。 */
  const label = () => {
    for (const source of sources) {
      const {text, tone, share} = summaryOf(source), row = rows.get(source.id), summary = row.firstChild;
      summary.querySelector('strong').textContent = source.name;
      row.dataset.tone = tone;
      summary.querySelector('span').textContent = text;
      summary.querySelector('b').style.width = `${share * 100}%`;
    }
  };
  const redraw = () => { shown.forEach(card => card.refresh()); label(); };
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

  // 加入時貼的那支影片，點了可以在微信確認有沒有加錯帳號。用視頻號 ID 加入的沒有連結。
  const origins = h('details', {className: 'put-away origins', hidden: true}, h('summary', {}, '每個視頻號的來源影片', tip('每個視頻號的來源影片', '加入時貼的影片連結，點了可以確認是不是對的視頻號。', '只是打開微信的網頁，不收費。')), h('ul', {}));
  const showOrigins = list => {
    origins.hidden = !list.length;
    origins.lastChild.replaceChildren(...list.map(({name, channelId}) => {
      const linked = /^https:\/\/weixin\.qq\.com\/sph\/[A-Za-z0-9]+$/.test(channelId);
      return h('li', {}, h('strong', {}, name), h('span', {}, linked ? channelId.replace('https://', '') : `用視頻號 ID 加入：${channelId}`), linked && h('a', {className: 'btn small', href: channelId, target: '_blank', rel: 'noopener', 'aria-label': `打開「${name}」的來源影片`}, '打開'));
    }));
  };
  const putAway = h('details', {className: 'put-away', hidden: true}, h('summary', {}), h('ul', {}));
  const showPutAway = list => {
    putAway.hidden = !list.length;
    putAway.firstChild.textContent = `已隱藏的帳號（${list.length}）`;
    putAway.lastChild.replaceChildren(...list.map(({id, name, backup, settings, platforms}) => {
      const back = button('恢復顯示', () => {
        const left = settings.publish ? Object.fromEntries(Object.entries(platforms).map(([one, {total, done, failed}]) => [one, total - done - failed])) : {};
        return busy(back, async () => { if (!await agreeToSpend(uploadCost(left))) return; await api(`/api/sync/${id}`, {action: 'show'}); toast(`「${name}」恢復了`); await load(); });
      }, 'btn small');
      return h('li', {}, h('strong', {}, name), h('span', {}, `已存 ${backup.done.toLocaleString()} 支・全部暫停`), back);
    }));
  };

  /** 各平台今天還能傳幾支。 */
  const showQuota = () => readQuota().then(quota => { if (!quota || quota === known.quota) return; known.quota = quota; redraw(); });

  let running = false;
  const show = ({connected, sources: all}) => {
    const data = {connected, sources: all.filter(({settings}) => !settings.hidden)};
    showPutAway(all.filter(({settings}) => settings.hidden));
    overview.update(all);
    showOrigins(all);
    library.hidden = shelves.hidden = !data.sources.length;
    const unsorted = data.sources.reduce((sum, {excluded}) => sum + excluded.unsorted, 0);
    shelved.textContent = [`${new Set(data.sources.flatMap(({lists}) => lists.map(({name}) => plain(name)))).size.toLocaleString()} 個播放清單`, unsorted > 0 && `待分類 ${unsorted.toLocaleString()} 支`].filter(Boolean).join('・');
    stock.textContent = `${data.sources.reduce((sum, {backup}) => sum + backup.total, 0).toLocaleString()} 支影片・搜尋、改分類`;
    running = data.sources.some(source => source.running);
    setup.hidden = data.connected;
    service.hidden = !data.connected;
    adder.hidden = !data.connected;
    warning.hidden = !all.length;
    if (!all.length) adder.open = true;
    if (shown.map(({id}) => id).join() !== data.sources.map(({id}) => id).join()) {
      const open = new Set([...rows].filter(([, row]) => row.open).map(([id]) => id));
      if (!shown.length && data.sources.length === 1) open.add(data.sources[0].id); // 只有一個帳號時直接展開
      for (const card of shown) card.close();
      shown = data.sources.map(source => sourceCard(source, load, async () => { shown.forEach(card => card.close()); shown = []; await load(); }));
      rows.clear();
      cards.replaceChildren(...shown.map(({id, node}, index) => {
        const row = h('details', {className: 'member', open: open.has(id)}, h('summary', {}, h('strong', {}, data.sources[index].name), h('span', {}), h('i', {'aria-hidden': 'true'}, h('b'))), node);
        rows.set(id, row);
        return row;
      }));
    } else data.sources.forEach((source, index) => shown[index].update(source));
    ({sources} = data);
    label();
  };
  const load = async () => {
    const data = await api('/api/sync');
    show(data);
    if (!body.contains(cards)) body.replaceChildren(...[h('div', {className: 'pair'}, adder, service), setup, warning, library, shelves, overview.node, cards, origins, putAway, bell].filter(Boolean));
    if (data.sources.length) showQuota();
    if (data.connected) {
      const tell = (short, long) => { balance.textContent = short; funds.textContent = long; };
      api('/api/sync/key').then(({balance: left}) => left === null ? tell('已連接', '已連接') : left < PRICE ? tell('沒有餘額', '還沒儲值，要先到 TikHub 儲值才能使用') : tell(money(left), `餘額 ${money(left)}`), error => tell('有問題', error.message));
    }
  };
  load().catch(error => body.replaceChildren(h('p', {}, error.message)));
  // 正在處理影片時更新得快一點；切回這個頁面時馬上更新。
  keepFresh(() => running ? 15 : 60, () => { if (shown.length || !putAway.hidden) { api('/api/sync').then(show, () => {}); showQuota(); } }); // 暫時連不上就等下一次

  return h('section', {className: 'box', id: 'sync'}, body);
}

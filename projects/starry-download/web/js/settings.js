/** 設定頁：API 金鑰與串接說明，只有頻道擁有者能用。 */
import {loadSession, setupTheme} from './account.js';
import {api} from './api.js';
import {curl, guide, KEY_NAME, KEY_PLACEHOLDER} from './apidoc.js';
import {$, h, icon, toast} from './dom.js';
import {syncSection, TIKHUB} from './sync.js';

const root = $('#settings');
const day = value => new Date(value).toLocaleString('zh-TW', {year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'});

async function copy(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    toast(message);
  } catch { toast('無法自動複製，請選取文字後手動複製', 'bad'); }
}

const copyButton = (label, text, message, className = 'btn') => h('button', {className, type: 'button', onclick: () => copy(text(), message)}, icon('copy'), label);

function platformSection() {
  const list = h('ul', {className: 'keys'}, h('li', {className: 'hint'}, '讀取中…'));
  const link = (href, label) => h('a', {className: 'btn small', href, target: '_blank', rel: 'noopener'}, label);
  const token = h('input', {type: 'password', required: true, autocomplete: 'off', placeholder: '貼上 auth_token', 'aria-label': 'auth_token'});
  const message = h('p', {className: 'hint', role: 'status'});
  const picker = h('div', {className: 'row', hidden: true});

  const connect = async () => {
    submit.disabled = true;
    message.textContent = '正在連接 Odysee…';
    try {
      const {channel, channels} = await api('/api/platforms/odysee', {token: token.value});
      token.value = '';
      message.textContent = `已連接 Odysee 頻道「${channel.name}」`;
      picker.hidden = channels.length < 2;
      const select = h('select', {'aria-label': 'Odysee 頻道', onchange: async () => {
        try { await api('/api/platforms/odysee', {channelId: select.value}); toast('已更換頻道'); await load(); } catch (error) { toast(error.message, 'bad'); }
      }}, channels.map(item => h('option', {value: item.id}, item.name)));
      select.value = channel.id;
      picker.replaceChildren('上傳到這個頻道：', select);
      await load();
    } catch (error) { message.textContent = error.message; }
    submit.disabled = false;
  };
  const submit = h('button', {className: 'btn sun', type: 'submit'}, '連接');
  const login = h('div', {className: 'odysee-login', hidden: true},
    h('p', {}, 'Odysee 不開放其他網站用密碼登入，所以要貼上你的 auth_token。請用電腦的 Chrome：'),
    h('ol', {},
      h('li', {}, '打開 ', h('a', {href: 'https://odysee.com', target: '_blank', rel: 'noopener'}, 'odysee.com'), '，登入你的帳號。'),
      h('li', {}, '在 Odysee 頁面按鍵盤 F12（Mac 按 Option + Command + I），上方選「Application」（中文版是「應用程式」）。'),
      h('li', {}, '左邊打開「Cookies」，點 https://odysee.com。'),
      h('li', {}, '找到名稱是 auth_token 的那一列，點兩下它的 Value 再複製。'),
      h('li', {}, '貼到下面，按「連接」。')),
    h('form', {className: 'row', onsubmit: event => { event.preventDefault(); void connect(); }}, token, submit),
    h('p', {className: 'warn'}, 'auth_token 等於你的登入，不要傳給任何人或截圖。在 Odysee 登出後它就會失效，要重新連接。'));

  const load = async () => {
    const [youtube, others] = await Promise.all([api('/api/youtube'), api('/api/platforms')]);
    const row = (label, state, action) => h('li', {}, h('div', {}, h('strong', {}, label),
      h('span', {}, state.connected ? `已連接${state.name ? `・${state.name}` : ''}` : state.name ? '授權已失效，需要重新連接' : '還沒連接')), action);
    list.replaceChildren(
      row('YouTube', {connected: youtube.connected, name: youtube.channelName}, !youtube.connected && link('https://sync.starry.phd/', '去連接')),
      row('乾淨世界', others.gjw, !others.gjw.connected && link('https://sync.starry.phd/', '去連接')),
      row('Odysee', others.odysee, others.odysee.connected
        ? h('button', {className: 'btn small', type: 'button', onclick: async () => {
          if (!confirm('中斷 Odysee 連接？之後上傳就不會包含 Odysee。')) return;
          try { await api('/api/platforms/odysee', {}, 'DELETE'); toast('已中斷'); await load(); } catch (error) { toast(error.message, 'bad'); }
        }}, '中斷')
        : h('button', {className: 'btn small', type: 'button', onclick: () => { login.hidden = false; token.focus(); }}, '連接')),
      row('Facebook 粉專', others.facebook, !others.facebook.connected && link('https://sync.starry.phd/?page=short', '去連接')));
    if (others.odysee.connected) login.hidden = true;
  };
  const refresh = h('button', {className: 'btn', type: 'button', onclick: () => load().then(() => toast('已更新'), error => toast(error.message, 'bad'))}, '我連接好了，更新狀態');
  load().catch(error => list.replaceChildren(h('li', {}, error.message)));
  return h('section', {className: 'box', id: 'platforms'}, h('h2', {}, '上傳平台'),
    h('p', {}, '連接後，「一鍵上傳」會同時傳到這些平台。乾淨世界和 Facebook 要到繁星共振授權，Facebook 授權後記得選擇粉絲專頁（官方不開放程式發文到社團）。'),
    list, login, picker, message, h('div', {className: 'row'}, refresh),
    h('details', {}, h('summary', {}, '乾淨世界顯示「Invalid Request」怎麼辦？'),
      h('p', {}, '這代表乾淨世界不接受這個應用程式。請用建立它的帳號登入 ', h('a', {href: 'https://www.ganjingworld.com/developers/apps', target: '_blank', rel: 'noopener'}, '乾淨世界開發者平台'), '，打開應用程式，確認：'),
      h('ul', {},
        h('li', {}, '狀態是 Approved 或 Active。如果是 Draft 或 Rejected，按「Submit for review」送審，通過後才能連接。'),
        h('li', {}, 'Redirect URL：', h('code', {}, 'https://sync.starry.phd/api/auth/gjw/callback')),
        h('li', {}, 'Redirect Domain Allow List：', h('code', {}, 'https://sync.starry.phd')),
        h('li', {}, 'Scopes 至少勾 user.read、content.write、media.write；要自動放進播放清單，再加勾 playlist.read、playlist.write。'))),
    h('details', {}, h('summary', {}, 'Facebook 顯示「Invalid Scopes」怎麼辦？'),
      h('p', {}, '這代表 Meta 應用程式還沒開通粉絲專頁的權限。到 ', h('a', {href: 'https://developers.facebook.com/apps/', target: '_blank', rel: 'noopener'}, 'Meta 開發者平台'), ' 打開你的應用程式：'),
      h('ul', {},
        h('li', {}, '選左邊的「使用案例」（Use cases），找到「管理粉絲專頁上的所有內容」（Manage everything on your Page），按「自訂」（Customize）。沒有的話先按「新增使用案例」。'),
        h('li', {}, '在 ', h('code', {}, 'pages_manage_posts'), ' 和 ', h('code', {}, 'pages_read_engagement'), ' 旁邊各按一次「新增」（Add）。'),
        h('li', {}, '回來重新連接，同意時勾選要上傳的粉絲專頁。'))));
}

/** 分享連結只給得到網頁版畫質；原始版本要由電腦版微信取得。 */
function sharperSection() {
  return h('section', {className: 'box'}, h('h2', {}, '視頻號更高畫質'),
    h('p', {}, '分享連結本身只有微信網頁版的畫質。在上面的「微信自動同步」連接 TikHub 後，貼上連結就會自動改抓微信 App 的版本，每支約 US$0.01，不必開電腦。同一支影片重貼不會再扣款，直到微信讓網址失效（大約一天）。'),
    h('p', {}, '不想付費，也可以用自己的電腦抓：'),
    h('ol', {className: 'steps'},
      h('li', {}, '在電腦安裝微信，以及免費工具 ', h('a', {href: 'https://github.com/putyy/res-downloader/releases', target: '_blank', rel: 'noopener'}, 'res-downloader'), '。'),
      h('li', {}, '打開 res-downloader，按「开启抓取」。'),
      h('li', {}, '用電腦版微信打開這支影片，播放幾秒。'),
      h('li', {}, '回到 res-downloader，在這支影片的「更多操作」選「复制数据」（不是「复制链接」）。'),
      h('li', {}, '回到繁星捕手首頁按「貼上」，就會用微信提供的最高畫質。')),
    h('p', {className: 'warn'}, 'res-downloader 會在電腦安裝一張憑證，開啟抓取時看得到這台電腦的上網內容。只在自己的電腦使用，複製完就按「关闭抓取」。'));
}

function apiSection() {
  let key = KEY_PLACEHOLDER;
  const docs = h('pre', {className: 'code', tabIndex: 0});
  const quick = h('pre', {className: 'code', tabIndex: 0});
  const fresh = h('div', {className: 'fresh', hidden: true});
  const list = h('ul', {className: 'keys api-keys'});
  const name = h('input', {type: 'text', maxLength: 60, placeholder: '例如：我的另一個 App', 'aria-label': '金鑰名稱'});
  const submit = h('button', {className: 'btn sun', type: 'submit'}, '產生金鑰');

  const write = () => {
    docs.textContent = guide(location.origin, key);
    quick.textContent = curl(location.origin, key);
  };
  const load = async () => {
    const {keys} = await api('/api/keys');
    list.replaceChildren(...(keys.length ? keys.map(item => h('li', {},
      h('div', {}, h('strong', {}, item.name), h('span', {}, `${item.hint}・${day(item.createdAt)}建立・${item.lastUsedAt ? `最近使用 ${day(item.lastUsedAt)}` : '還沒用過'}`)),
      h('button', {className: 'btn small', type: 'button', onclick: async event => {
        if (!confirm(`撤銷「${item.name}」？使用它的 App 會立刻無法連線。`)) return;
        event.target.disabled = true;
        try { await api('/api/keys', {id: item.id}, 'DELETE'); toast('已撤銷'); } catch (error) { toast(error.message, 'bad'); }
        await load().catch(() => {});
      }}, '撤銷'))) : [h('li', {className: 'hint'}, '還沒有金鑰')]));
  };
  const form = h('form', {className: 'row', onsubmit: async event => {
    event.preventDefault();
    submit.disabled = true;
    try {
      const made = await api('/api/keys', {name: name.value});
      key = made.key;
      name.value = '';
      write();
      fresh.hidden = false;
      fresh.replaceChildren(h('strong', {}, `「${made.name}」的金鑰，只會顯示這一次`), h('code', {}, key),
        h('div', {className: 'row'}, copyButton('複製金鑰', () => key, '已複製金鑰'), copyButton('複製完整串接說明', () => docs.textContent, '已複製，貼到另一個 App 即可', 'btn sun')));
      await load();
    } catch (error) { toast(error.message, 'bad'); }
    submit.disabled = false;
  }}, name, submit);

  write();
  load().catch(error => list.replaceChildren(h('li', {}, error.message)));
  return [
    h('section', {className: 'box'}, h('h2', {}, 'API 金鑰'),
      h('p', {}, '讓另一個 App 連進來使用全部功能，包括上傳到你的 YouTube。'),
      h('p', {className: 'warn'}, '拿到金鑰的人可以操作你的頻道，請不要公開或放進網頁原始碼。外洩時按「撤銷」立刻失效。'),
      form, fresh, list),
    h('section', {className: 'box'}, h('h2', {}, '把金鑰放進 Cloudflare'),
      h('p', {}, '另一個 App 如果也在 Cloudflare，打開它的「設定」→「變數和秘密」→「新增變數」，這樣填：'),
      h('dl', {className: 'fill'}, [
        ['選擇環境', '勾「生產」'],
        ['金鑰', h('code', {}, KEY_NAME)],
        ['值', '貼上剛才複製的 catcher_ 開頭的金鑰'],
        ['秘密', '一定要打勾，存好後別人才看不到'],
      ].map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', {}, value)))),
      h('div', {className: 'row'}, copyButton('複製變數名稱', () => KEY_NAME, '已複製變數名稱')),
      h('p', {}, '最後按「新增變數並部署」。那個 App 的程式也要用同一個名稱讀取金鑰，寫法在下面的完整說明裡。')),
    h('section', {className: 'box'}, h('h2', {}, '串接指令'),
      h('p', {}, '先產生金鑰，再把整份說明貼給另一個 App 的開發者或 AI。'),
      h('div', {className: 'row'}, copyButton('複製完整串接說明', () => docs.textContent, '已複製串接說明', 'btn sun')),
      h('h3', {}, '測試連線'), quick, h('div', {className: 'row'}, copyButton('複製測試指令', () => quick.textContent, '已複製測試指令')),
      h('h3', {}, '完整說明'), docs),
  ];
}

/** 這個網站用到的外部服務，只記網址與用途。 */
const PROVIDERS = [
  ['TikHub', '讀取微信影片清單、高畫質（付費，儲值與金鑰在這裡）', TIKHUB],
  ['Google Cloud', 'YouTube 上傳授權與每日額度', 'https://console.cloud.google.com/apis/dashboard'],
  ['Meta 開發者平台', 'Facebook 粉專上傳', 'https://developers.facebook.com/apps/'],
  ['乾淨世界開發者平台', '乾淨世界上傳', 'https://www.ganjingworld.com/developers/apps'],
  ['Odysee', 'Odysee 上傳', 'https://odysee.com/'],
  ['繁星共振', '連接 YouTube、乾淨世界、Facebook 帳號', 'https://sync.starry.phd/'],
  ['Cloudflare', '網站主機與帳單', 'https://dash.cloudflare.com/'],
];

function providerSection() {
  return h('section', {className: 'box', id: 'providers'}, h('h2', {}, '服務商網址'),
    h('ul', {className: 'keys'}, PROVIDERS.map(([name, use, href]) => h('li', {},
      h('div', {}, h('strong', {}, name), h('span', {}, use), h('span', {}, new URL(href).hostname)),
      h('a', {className: 'btn small', href, target: '_blank', rel: 'noopener', 'aria-label': `打開 ${name}`}, '打開')))));
}

/** Excel 會把 = + - @ 開頭的內容當成公式執行，因此前面補一個單引號。 */
function toCsv(videos) {
  const labels = [...new Map(videos.flatMap(({fields}) => fields.map(({key, label}) => [key, label])))];
  const cell = value => `"${String(value ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
  const rows = videos.map(video => {
    const values = new Map(video.fields.map(({key, value}) => [key, value]));
    return [video.title, video.url, day(video.updatedAt), ...labels.map(([key]) => values.get(key))];
  });
  return [['標題', '連結', '儲存時間', ...labels.map(([, label]) => label)], ...rows].map(row => row.map(cell).join(',')).join('\r\n');
}

function detailsSection() {
  const status = h('p', {}, '讀取中…');
  const list = h('ul', {className: 'keys'});
  let videos = [];
  const save = h('button', {className: 'btn sun', type: 'button', disabled: true, onclick: () => {
    const link = h('a', {href: URL.createObjectURL(new Blob(['\ufeff', toCsv(videos)], {type: 'text/csv'})), download: '視頻號資料.csv'});
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }}, '下載表格（Excel 可開）');
  api('/api/details').then(data => {
    videos = data.videos;
    save.disabled = !videos.length;
    status.textContent = videos.length ? `已儲存 ${videos.length} 支影片` : '還沒有資料。解析一支視頻號影片後，就會自動存在這裡。';
    list.append(...videos.slice(0, 10).map(video => h('li', {}, h('div', {}, h('strong', {}, video.title), h('span', {}, `${video.fields.length} 個欄位・${day(video.updatedAt)}儲存`)))));
  }).catch(error => { status.textContent = error.message; });
  return h('section', {className: 'box'}, h('h2', {}, '視頻號資料'),
    h('p', {}, '你登入後解析的視頻號影片，所有欄位都會自動儲存。同一支影片再解析一次，會更新成最新的數字。'),
    status, h('div', {className: 'row'}, save), list);
}

setupTheme();
const member = await loadSession();
root.replaceChildren(...(member?.isOwner ? [platformSection(), syncSection(), providerSection(), sharperSection(), detailsSection(), ...apiSection()] : [h('section', {className: 'box'}, h('h2', {}, member ? '這裡只有頻道擁有者能用' : '請先登入'),
  h('p', {}, member ? '你的帳號可以正常下載和收藏，不需要額外設定。' : '登入擁有者帳號後，就能產生 API 金鑰。'),
  h('div', {className: 'row'}, h('a', {className: 'btn sun', href: member ? '/' : '/auth/login'}, member ? '回首頁' : '登入')))]));
if (['#platforms', '#sync', '#providers'].includes(location.hash)) $(location.hash)?.scrollIntoView();

/** 設定頁：API 金鑰與串接說明，只有頻道擁有者能用。 */
import {loadSession, setupTheme} from './account.js';
import {api} from './api.js';
import {curl, guide, KEY_NAME, KEY_PLACEHOLDER} from './apidoc.js';
import {$, h, icon, size, toast} from './dom.js';
import {guardSection} from './guard.js';
import {adoptChannel, TIKHUB} from './sync.js';
import {googleLogin} from './sync-card.js';
import {usageSection} from './usage.js';

const root = $('#settings');
const day = value => new Date(value).toLocaleString('zh-TW', {year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'});

async function copy(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    toast(message);
  } catch { toast('無法自動複製，請選取文字後手動複製', 'bad'); }
}

const copyButton = (label, text, message, className = 'btn') => h('button', {className, type: 'button', onclick: () => copy(text(), message)}, icon('copy'), label);

/** 從 Google 登入回來時，網址上帶著的結果。 */
const RETURNED = {
  drive: {new: '已連接 Google 雲端硬碟', ok: '已重新連接 Google 雲端硬碟', denied: '沒有完成 Google 雲端硬碟的授權，請再按一次「連接」並同意權限', failed: 'Google 雲端硬碟連接失敗，請再試一次'},
  youtube: {main: '這是原本就連接的頻道。請再按一次「加入另一個 YouTube 頻道」，改選另一個 Google 帳號', none: '這個 Google 帳號還沒有 YouTube 頻道，請先到 YouTube 建立一個',
    denied: '沒有完成授權：權限要全部打勾才能上傳，請再按一次「加入另一個 YouTube 頻道」', failed: 'YouTube 頻道連接失敗，請再試一次'},
};
const outcome = returned => RETURNED.drive[returned.get('drive')] || RETURNED.youtube[returned.get('youtube')] || (/^UC/.test(returned.get('youtube')) ? '已加入新的 YouTube 頻道，之後預設傳到這裡' : '');

function platformSection(returned) {
  const list = h('ul', {className: 'keys'}, h('li', {className: 'hint'}, '讀取中…'));
  const link = (href, label) => h('a', {className: 'btn small', href, target: '_blank', rel: 'noopener'}, label);
  const token = h('input', {type: 'password', required: true, autocomplete: 'off', placeholder: '貼上 auth_token', 'aria-label': 'auth_token'});
  const message = h('p', {className: 'hint', role: 'status'}, outcome(returned));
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
        if (!confirm(`改成上傳到「${select.selectedOptions[0].textContent}」？`)) { select.value = channel.id; return; }
        channel.id = select.value;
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

  // 乾淨世界的應用程式：App ID 與 App Secret 在開發者平台建立後取得。
  const appId = h('input', {required: true, inputMode: 'numeric', autocomplete: 'off', placeholder: '一長串數字', 'aria-label': 'App ID'});
  const appSecret = h('input', {type: 'password', required: true, autocomplete: 'off', placeholder: '貼上 App Secret', 'aria-label': 'App Secret'});
  const appNote = h('p', {className: 'hint', role: 'status'});
  const appSave = h('button', {className: 'btn sun', type: 'submit'}, '儲存');
  const showApp = ({appId: id, approved}) => {
    appNote.textContent = `目前使用的 App ID：${id}・${approved === false ? '還沒通過審核' : approved ? '已通過審核' : '暫時查不到審核狀態'}`;
  };
  const saveApp = async () => {
    appSave.disabled = true;
    try {
      showApp(await api('/api/platforms/gjw', {appId: appId.value, appSecret: appSecret.value}));
      appId.value = appSecret.value = '';
      toast('已換成新的應用程式');
      await load();
    } catch (error) { appNote.textContent = error.message; }
    appSave.disabled = false;
  };
  const code = text => h('span', {className: 'copyable'}, h('code', {}, text), h('button', {className: 'btn small', type: 'button', 'aria-label': `複製 ${text}`, onclick: () => copy(text, '已複製')}, '複製'));
  const developers = path => h('a', {href: `https://www.ganjingworld.com/developers${path}`, target: '_blank', rel: 'noopener'}, '乾淨世界開發者平台');
  const gjwSetup = h('details', {id: 'gjw-app'}, h('summary', {}, '乾淨世界怎麼設定、換帳號？'),
    h('ol', {},
      h('li', {}, '登入要用的乾淨世界帳號，打開 ', developers('/apps'), '，按「Create App」，名稱填 StarsVideoSync，按「Next」。'),
      h('li', {}, 'Redirect URL 貼上：', code('https://sync.starry.phd/api/auth/gjw/callback')),
      h('li', {}, 'Redirect Domain Allow List 貼上後按鍵盤的 Enter：', code('https://sync.starry.phd')),
      h('li', {}, '按「Create App」，把畫面上的 App ID 和 App Secret 貼到這裡，按「儲存」。Secret 只會出現這一次。',
        h('form', {className: 'row', onsubmit: event => { event.preventDefault(); void saveApp(); }}, appId, appSecret, appSave), appNote),
      h('li', {}, '按「Go to Settings」，Scopes 勾 user.read、content.read、content.write、media.read、media.write、playlist.read、playlist.write，按「Update」。'),
      h('li', {}, '捲到最下面按「Submit for review」，再按「Submit」送審。旁邊紅色的「Delete app」不要按。'),
      h('li', {}, '通過審核後，在同一個瀏覽器登入要收影片的乾淨世界帳號，打開 ', h('a', {href: 'https://sync.starry.phd/', target: '_blank', rel: 'noopener'}, '繁星共振'), '，在 Gan Jing World 按「重新授權」。')),
    h('p', {}, '只想換頻道帳號，不必重新建立應用程式：通過審核後，任何乾淨世界帳號都能用它登入，做最後一步就好。沒通過審核之前，任何帳號都會看到「Invalid Request」。'));

  // 一鍵上傳預設的頻道；上傳時還是可以改選。
  const preferred = h('select', {onchange: async () => {
    if (!confirm(`一鍵上傳改成預設傳到「${preferred.selectedOptions[0].textContent}」？`)) return load();
    try { await api('/api/youtube/channels', {default: preferred.value}); toast('已儲存'); await load(); } catch (error) { toast(error.message, 'bad'); }
  }});
  const preferredField = h('label', {className: 'field', hidden: true}, h('span', {}, '一鍵上傳預設的 YouTube 頻道'), preferred);

  let joined = /^UC/.test(returned.get('youtube')) ? returned.get('youtube') : '';
  const load = async () => {
    if (joined) {
      await api('/api/youtube/channels', {default: joined});
      await adoptChannel(joined);
      joined = '';
    }
    const [youtube, others, {channels, default: chosen}] = await Promise.all([api('/api/youtube'), api('/api/platforms'), api('/api/youtube/channels')]);
    const {gdrive = {connected: false, name: ''}} = others;
    const app = others.gjw.connected ? null : await api('/api/platforms/gjw').catch(() => null);
    if (app) showApp(app);
    const remove = (label, warning, path, body = {}) => h('button', {className: 'btn small', type: 'button', 'aria-label': `中斷${label}`, onclick: async () => {
      if (!confirm(warning)) return;
      try { await api(path, body, 'DELETE'); toast('已中斷'); await load(); } catch (error) { toast(error.message, 'bad'); }
    }}, '中斷');
    const leaving = ({id, name}) => {
      const next = channels.find(channel => channel.id !== id);
      return `中斷 YouTube 頻道「${name}」？影片都會保留，之後不會再傳過去。${id ? '' : `原本傳到這裡的，都會改傳到「${next.name}」。`}`;
    };
    another.hidden = !channels.length;
    const google = (label, path) => h('button', {className: 'btn small', type: 'button', value: path, onclick: event => googleLogin(event.currentTarget)}, label);
    const row = (label, state, action) => h('li', {}, h('div', {}, h('strong', {}, label),
      h('span', {}, state.note || (state.connected ? `已連接${state.name ? `・${state.name}` : ''}${state.playlists === false ? '，但沒有播放清單權限' : ''}` : state.name ? '授權已失效，需要重新連接' : '還沒連接'))), action);
    list.replaceChildren(
      ...channels.length ? channels.map(channel => row('YouTube', channel, h('div', {className: 'row'},
        !channel.connected && (channel.id ? google('重新連接', '/api/youtube/channels') : link('https://sync.starry.phd/', '重新連接')),
        channels.length > 1 && remove(channel.name, leaving(channel), '/api/youtube/channels', {id: channel.id})))) : [row('YouTube', {}, link('https://sync.starry.phd/', '去連接'))],
      row('乾淨世界', {...others.gjw, note: app?.approved === false && '應用程式還沒通過審核，通過後才能連接'}, app?.approved === false
        ? h('button', {className: 'btn small', type: 'button', onclick: () => { gjwSetup.open = true; gjwSetup.scrollIntoView({behavior: 'smooth'}); }}, '怎麼做？')
        : link('https://sync.starry.phd/', others.gjw.connected && others.gjw.playlists !== false ? '更換帳號' : '去連接')),
      row('Odysee', others.odysee, others.odysee.connected
        ? remove('Odysee', '中斷 Odysee 連接？之後上傳就不會包含 Odysee。', '/api/platforms/odysee')
        : h('button', {className: 'btn small', type: 'button', onclick: () => { login.hidden = false; token.focus(); }}, '連接')),
      row('Google 雲端硬碟', {...gdrive, note: gdrive.problem === 'api' ? '差一步：到 Google 按「啟用」' : gdrive.connected && gdrive.free !== null && `已連接・${gdrive.name}・剩 ${size(gdrive.free)}`},
        gdrive.problem === 'api' ? link(gdrive.enable, '去啟用') : gdrive.connected
          ? remove('Google 雲端硬碟', '中斷 Google 雲端硬碟？已經存好的影片都會保留，之後不會再存過去。', '/api/platforms/gdrive')
          : google('連接', '/api/platforms/gdrive')));
    if (gdrive.enable) enable.href = gdrive.enable;
    preferredField.hidden = channels.length < 2;
    preferred.replaceChildren(...channels.map(({id, name}) => h('option', {value: id}, name)));
    preferred.value = chosen;
    if (others.odysee.connected) login.hidden = true;
  };
  const enable = h('a', {href: 'https://console.cloud.google.com/apis/library/drive.googleapis.com', target: '_blank', rel: 'noopener'}, 'Google Drive API');
  const another = h('button', {className: 'btn', type: 'button', value: '/api/youtube/channels', hidden: true, onclick: () => googleLogin(another)}, '加入另一個 YouTube 頻道');
  const refresh = h('button', {className: 'btn', type: 'button', onclick: () => load().then(() => toast('已更新'), error => toast(error.message, 'bad'))}, '我連接好了，更新狀態');
  load().catch(error => list.replaceChildren(h('li', {}, error.message)));
  return h('section', {className: 'box', id: 'platforms'}, h('h2', {}, '上傳平台'),
    h('p', {}, '連接後，「一鍵上傳」會同時傳到這些平台。YouTube 和乾淨世界要到繁星共振授權。'),
    list, preferredField, login, picker, message, h('div', {className: 'row'}, refresh, another),
    h('details', {}, h('summary', {}, 'Google 雲端硬碟怎麼連接？'),
      h('ol', {},
        h('li', {}, '打開 ', enable, '，用建立 YouTube 授權的那個 Google 帳號登入，按「啟用」。只要做一次。'),
        h('li', {}, '回到這裡，在 Google 雲端硬碟旁邊按「連接」。'),
        h('li', {}, '選要存影片的 Google 帳號，按「繼續」。如果出現「Google 尚未驗證這個應用程式」，按「進階」再按「前往」。')),
      h('p', {}, '繁星捕手只看得到自己存進去的影片，看不到你原本的檔案。存進去的影片只有你自己看得到。')),
    h('details', {}, h('summary', {}, '怎麼傳到另一個 YouTube 頻道？'),
      h('ol', {},
        h('li', {}, '按上面的「加入另一個 YouTube 頻道」。'),
        h('li', {}, '直接選那個頻道自己的 Google 帳號登入，權限全部打勾。只是被邀請來管理的帳號不行，YouTube 不讓它用 API 上傳。'),
        h('li', {}, '加入後就會成為預設頻道。一鍵上傳時可以改選，自動同步在「微信自動同步」的「YouTube 頻道」選。'),
        h('li', {}, '不要用的頻道，按旁邊的「中斷」。至少要留一個。')),
      h('p', {}, '新頻道請先完成 ', h('a', {href: 'https://www.youtube.com/verify', target: '_blank', rel: 'noopener'}, '手機驗證'), '，才能換封面和上傳 15 分鐘以上的影片。如果 Google 顯示「已封鎖存取權」，代表授權設定還在測試中，要把這個帳號加進測試使用者，或改成正式版。')),
    gjwSetup);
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
    h('section', {className: 'box', id: 'keys'}, h('h2', {}, 'API 金鑰'),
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
  ['Google Cloud', 'YouTube、雲端硬碟的授權與每日額度', 'https://console.cloud.google.com/apis/dashboard'],
  ['乾淨世界開發者平台', '乾淨世界上傳', 'https://www.ganjingworld.com/developers/apps'],
  ['Odysee', 'Odysee 上傳', 'https://odysee.com/'],
  ['Google 雲端硬碟', '看存好的影片、加買空間', 'https://drive.google.com/'],
  ['繁星共振', '連接 YouTube、乾淨世界帳號', 'https://sync.starry.phd/'],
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

const returned = new URLSearchParams(location.search);
if (returned.has('drive') || returned.has('youtube')) history.replaceState(null, '', location.pathname + location.hash); // 重新整理時不要再執行一次

/** 頁面很長，用按鈕直接跳過去。「微信帳號」和影片庫是另外的頁面。 */
const PLACES = {platforms: '上傳平台', cloudflare: 'Cloudflare 用量', spend: 'TikHub 花費', providers: '服務商網址', keys: 'API 串接'};
const jumps = h('nav', {className: 'chips', 'aria-label': '快速前往'}, h('a', {className: 'chip link', href: '/accounts'}, h('span', {}, '微信帳號')), h('a', {className: 'chip link', href: '/videos'}, h('span', {}, '影片庫')),
  Object.entries(PLACES).map(([id, label]) => h('a', {className: 'chip link', href: `#${id}`}, h('span', {}, label))));

/** 各區的內容陸續載入，會把要看的那一區往下推，所以跟著捲，直到使用者自己動手。 */
function jumpTo(id) {
  const target = document.getElementById(id), follow = new ResizeObserver(() => target.scrollIntoView());
  follow.observe(root);
  for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) addEventListener(event, () => follow.disconnect(), {once: true, passive: true});
  setTimeout(() => follow.disconnect(), 8000);
}

if (location.hash === '#sync') location.replace('/accounts'); // 以前的通知與書籤
setupTheme();
const member = await loadSession();
root.replaceChildren(...(member?.isOwner ? [jumps, h('section', {className: 'box', id: 'sync'}, h('h2', {}, '微信帳號'), h('p', {}, '加入微信視頻號、看存檔進度、設定要傳到哪些平台。'), h('div', {className: 'row'}, h('a', {className: 'btn sun', href: '/accounts'}, '管理微信帳號'))), platformSection(returned), guardSection(), usageSection(), providerSection(), sharperSection(), detailsSection(), ...apiSection()] : [h('section', {className: 'box'}, h('h2', {}, member ? '這裡只有頻道擁有者能用' : '請先登入'),
  h('p', {}, member ? '你的帳號可以正常下載和收藏，不需要額外設定。' : '登入擁有者帳號後，就能產生 API 金鑰。'),
  h('div', {className: 'row'}, h('a', {className: 'btn sun', href: member ? '/' : '/auth/login'}, member ? '回首頁' : '登入')))]));
if (member?.isOwner && Object.hasOwn(PLACES, location.hash.slice(1))) jumpTo(location.hash.slice(1));

/** 設定頁：API 金鑰與串接說明，只有頻道擁有者能用。 */
import {loadSession, setupTheme} from './account.js';
import {api} from './api.js';
import {curl, guide, KEY_NAME, KEY_PLACEHOLDER} from './apidoc.js';
import {$, h, icon, toast} from './dom.js';

const root = $('#settings');
const day = value => new Date(value).toLocaleString('zh-TW', {year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'});

async function copy(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    toast(message);
  } catch { toast('無法自動複製，請選取文字後手動複製', 'bad'); }
}

const copyButton = (label, text, message, className = 'btn') => h('button', {className, type: 'button', onclick: () => copy(text(), message)}, icon('copy'), label);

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
root.replaceChildren(...(member?.isOwner ? [detailsSection(), ...apiSection()] : [h('section', {className: 'box'}, h('h2', {}, member ? '這裡只有頻道擁有者能用' : '請先登入'),
  h('p', {}, member ? '你的帳號可以正常下載和收藏，不需要額外設定。' : '登入擁有者帳號後，就能產生 API 金鑰。'),
  h('div', {className: 'row'}, h('a', {className: 'btn sun', href: member ? '/' : '/auth/login'}, member ? '回首頁' : '登入')))]));

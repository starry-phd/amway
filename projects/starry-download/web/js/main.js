import {loadSession, session, setupTheme} from './account.js';
import {api} from './api.js';
import {$, h, mood, toast} from './dom.js';
import {setupLibrary} from './library.js';
import {findUrl, isTemporary, platformOf, PLATFORMS} from './platforms.js';
import {openReport, openReportList} from './reports.js';
import {clearResult, showLoading, showResult} from './result.js';

const input = $('#url');
const notice = $('#notice');
let lookup = null;

function showNotice(message, url) {
  notice.hidden = !message;
  notice.replaceChildren(message || '', ...(url ? [' ', h('button', {type: 'button', className: 'link', onclick: () => openReport(url)}, '回報這個連結')] : []));
}

function refresh() {
  const url = findUrl(input.value);
  const platform = platformOf(url);
  $('#clear').hidden = !input.value;
  $('#platforms').querySelectorAll('li').forEach(item => item.classList.toggle('on', item.dataset.name === platform?.name));
  return {url, platform};
}

async function grab(text) {
  input.value = findUrl(text) || text.trim();
  const {url, platform} = refresh();
  lookup?.abort();
  showNotice('');
  if (!platform) {
    clearResult();
    mood('sad');
    return showNotice(url ? '這個網站目前還不支援。' : '這段文字裡沒有找到網址，請貼上影片或照片的連結。', url);
  }
  input.blur();
  mood('busy');
  showLoading(platform);
  const current = lookup = new AbortController();
  try {
    let info = await api('/api/info', {url, original: true}, 'POST', current.signal);
    // 不能悄悄給畫質較低的版本：要再付費，或改用網頁版，都先問過。
    if (info.original_expired && confirm(`${info.original_error}。\n\n按「確定」再花 US$0.01 抓最高畫質；\n按「取消」不花錢。`)) info = await api('/api/info', {url, original: 'again'}, 'POST', current.signal);
    if (info.original_error && !confirm(`這次拿不到最高畫質：${info.original_error}。\n\n要改用畫質較低的網頁版（${info.resolution?.split('・')[0] || '畫質不明'}）嗎？`)) {
      clearResult();
      mood('sad');
      return showNotice(`這次拿不到最高畫質：${info.original_error}`);
    }
    showResult(url, info);
    if (info.original_charged === false) toast('用之前查到的結果，沒有再扣 TikHub 費用');
    mood('happy');
  } catch (error) {
    if (current !== lookup) return;
    clearResult();
    mood('sad');
    showNotice(error.message, !isTemporary(url) && url);
  }
}

$('#grab').addEventListener('submit', event => {
  event.preventDefault();
  if (input.value.trim()) return void grab(input.value);
  input.focus();
  toast('請先貼上影片連結');
});
$('#paste').addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text.trim()) return grab(text);
    toast('剪貼簿是空的，請先複製影片連結');
  } catch {
    input.focus();
    toast('請在輸入框長按（或按 Ctrl+V）貼上連結');
  }
});
input.addEventListener('input', refresh);
input.addEventListener('paste', event => {
  const text = event.clipboardData?.getData('text') || '';
  if (!findUrl(text)) return;
  event.preventDefault();
  void grab(text);
});
// 上傳成功後按 OK：清空網址、上傳欄位與已完成的進度，準備處理下一支。
document.addEventListener('catcher:reset', () => {
  $('#dock').querySelectorAll('[data-state]').forEach(row => row.remove());
  $('#clear').click();
  mood('idle');
  window.scrollTo({top: 0, behavior: 'smooth'});
});
$('#clear').addEventListener('click', () => {
  lookup?.abort();
  lookup = null;
  input.value = '';
  refresh();
  showNotice('');
  clearResult();
  mood('idle');
  input.focus();
});

$('#platforms').append(...PLATFORMS.map(({name, icon}) => h('li', {dataset: {name}, title: name}, h('img', {src: `/platforms/${icon}.svg`, alt: name, width: 34, height: 34}))));
$('#report').addEventListener('click', () => openReport(findUrl(input.value)));
$('#reports').addEventListener('click', () => openReportList(grab));

let installPrompt = null;
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  $('#install').hidden = false;
});
$('#install').addEventListener('click', async () => {
  await installPrompt?.prompt();
  $('#install').hidden = true;
});

setupTheme();
refresh();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
// 先叫醒影音處理服務，等使用者貼上連結時就能立刻開始。
void api('/api/health').catch(() => {});

const query = new URLSearchParams(location.search);
if (location.search) history.replaceState(null, '', '/');
if (query.get('login') === 'ok') toast('登入成功');
if (query.get('login') === 'error') toast('登入沒有完成，請再試一次', 'bad');
const shared = findUrl(['url', 'text', 'title'].map(name => query.get(name) || '').join(' '));
const ready = loadSession();
if (shared) void ready.then(() => grab(shared));
void ready.then(() => {
  $('#reports').hidden = $('#settings-link').hidden = !session.member?.isOwner;
  if (query.has('reports') && session.member?.isOwner) void openReportList(grab);
  return setupLibrary(url => {
    window.scrollTo({top: 0, behavior: 'smooth'});
    void grab(url);
  });
});

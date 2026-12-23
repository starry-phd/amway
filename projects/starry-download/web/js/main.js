import {loadSession, session, setupTheme} from './account.js';
import {api} from './api.js';
import {$, h, mood, toast} from './dom.js';
import {setupLibrary} from './library.js';
import {agree, PRICE} from './pay.js';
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

/** 解析連結。最高畫質要付費時，看過金額並同意才付；不同意就用免費的網頁版。回傳空值表示取消。 */
async function look(url, signal) {
  const ask = original => api('/api/info', {url, original}, 'POST', signal);
  const confirmPrice = (reason, web) => agree({
    title: '抓最高畫質', low: PRICE, notes: [`${reason}，要向 TikHub 查一次。`, '會自動存到你的 Google 雲端硬碟，同一支影片以後不會再扣錢。'], yes: '同意，抓最高畫質',
    free: web && `免費的網頁版${web.resolution ? `（${web.resolution.split('・')[0]}）` : ''}`,
  });
  let web;
  try {
    web = await ask(true);
  } catch (error) {
    if (error.code !== 'PAYMENT') throw error;
    return await confirmPrice('微信網頁版讀不到這支影片') ? ask('pay') : null;
  }
  const answer = web.original_price ? await confirmPrice(web.original_error, web) : web.original_error ? 'failed' : 'done';
  if (!answer) return null;
  const info = answer === 'pay' ? await ask('pay') : web;
  // 不能悄悄給畫質較低的版本。
  const refused = answer !== 'free' && info.original_error;
  if (refused && !confirm(`這次拿不到最高畫質：${refused}。\n\n要改用畫質較低的網頁版（${info.resolution?.split('・')[0] || '畫質不明'}）嗎？`)) return null;
  return info;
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
    const info = await look(url, current.signal);
    if (current !== lookup) return;
    if (!info) {
      clearResult();
      return mood('happy');
    }
    showResult(url, info);
    if (info.original_saved) toast('用雲端硬碟裡的檔案，不用再付費');
    else if (info.original_charged === false) toast('用之前查到的結果，沒有再扣 TikHub 費用');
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

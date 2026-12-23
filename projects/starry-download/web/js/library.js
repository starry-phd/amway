/** 下載紀錄與收藏。登入後存在帳號，未登入時存在這個裝置。 */
import {session} from './account.js';
import {api} from './api.js';
import {$, h, icon, toast} from './dom.js';
import {isTemporary, platformOf} from './platforms.js';

const KEY = 'library';
const LIMIT = 500;
const STEP = 20;
const NAMES = {history: '下載紀錄', favorites: '收藏', reports: '我的回報'};
const KINDS = {grab: '抓取', video: '影片', audio: '音樂', image: '照片', subtitle: '字幕', trim: '裁切片段', cover: '封面圖'};
const STATUS = {new: '已收到', in_progress: '處理中', resolved: '修好了'};
const lists = {history: [], favorites: [], reports: []};
let tab = 'history';
let shown = STEP;
let more = false;
let open = () => {};

const newest = items => [...items].sort((a, b) => b.createdAt - a.createdAt);
/** 後面的來源優先；key 相同的只留一筆。 */
const merge = (key, ...sources) => newest(new Map(sources.flat().map(item => [item[key], item])).values());

function readLocal() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* 內容壞掉時當作沒有 */ }
  return {history: saved.history || [], favorites: saved.favorites || []};
}
const writeLocal = (list, change) => {
  const local = readLocal();
  local[list] = change(local[list]).slice(0, LIMIT);
  localStorage.setItem(KEY, JSON.stringify(local));
};

export async function setupLibrary(onOpen) {
  open = onOpen;
  // 舊版的紀錄沒有編號，補上之後才能逐筆存進帳號。
  writeLocal('history', items => items.map(item => ({id: crypto.randomUUID(), ...item})));
  const local = readLocal();
  lists.history = merge('id', lists.history, local.history);
  lists.favorites = merge('url', local.favorites);
  render();
  if (!session.member) return;
  try {
    const remote = await api('/api/library');
    lists.history = merge('id', remote.history, lists.history);
    lists.favorites = merge('url', lists.favorites, remote.favorites);
    lists.reports = remote.reports;
    more = remote.more;
    render();
  } catch { /* 雲端紀錄暫時讀不到時，先顯示這個裝置上的紀錄 */ }
  // 未登入或斷線時留在裝置上的，補存進帳號。
  for (const item of local.history) await send(item);
}

/** 存進帳號，成功後才從裝置移除；失敗就留著，下次開啟再送。 */
async function send(item) {
  try {
    await api('/api/library', {list: 'history', ...item});
  } catch (error) {
    if (error.status !== 400) return;
  }
  writeLocal('history', items => items.filter(({id, kind}) => id !== item.id || kind !== item.kind));
}

function add(item) {
  const same = ({id}) => id !== item.id;
  lists.history = newest([item, ...lists.history.filter(same)]);
  writeLocal('history', items => [item, ...items.filter(same)]);
  if (session.member) void send(item);
  render();
}

const entry = (url, info) => ({url, title: info.title, thumbnail: info.thumbnail || '', platform: info.platform, createdAt: Date.now()});

/** 每下載或上傳一次就多一筆。kind 是 KINDS 之一，或 upload（detail 為平台名稱）。 */
export function record(url, info, kind, quality = '', id = crypto.randomUUID()) {
  const item = {...entry(url, info), id, kind, quality};
  // 電腦擷取的網址會過期而且帶有授權，只留標題，不存網址與封面。
  add(isTemporary(url) ? {...item, url: `https://channels.weixin.qq.com/#${id}`, thumbnail: ''} : item);
}

/** 第一次抓取的影片馬上留一筆，第一個下載或上傳會補在同一筆上。回傳用來記錄後續動作的函式。 */
export function recordGrab(url, info) {
  const before = isTemporary(url) ? undefined : lists.history.find(item => item.url === url);
  let id = before ? before.kind === 'grab' ? before.id : undefined : crypto.randomUUID();
  if (!before) record(url, info, 'grab', '', id);
  return (kind, quality) => {
    record(url, info, kind, quality, id);
    id = undefined;
  };
}

export const isFavorite = url => lists.favorites.some(item => item.url === url);

export function toggleFavorite(url, info) {
  const remove = isFavorite(url);
  changeFavorite(entry(url, info), remove);
  return !remove;
}

function changeFavorite(item, remove) {
  const others = ({url}) => url !== item.url;
  lists.favorites = [...(remove ? [] : [item]), ...lists.favorites.filter(others)];
  writeLocal('favorites', items => [...(remove || session.member ? [] : [item]), ...items.filter(others)]);
  if (session.member) void api('/api/library', {list: 'favorites', ...item}, remove ? 'DELETE' : 'POST').catch(() => {});
  render();
}

async function removeRecord(item) {
  if (!confirm(`刪除這一筆紀錄？\n${item.title || item.url}`)) return;
  try {
    if (session.member) await api('/api/library', {list: 'history', id: item.id}, 'DELETE');
  } catch (error) { return toast(error.message, 'bad'); }
  const others = ({id}) => id !== item.id;
  lists.history = lists.history.filter(others);
  writeLocal('history', items => items.filter(others));
  render();
}

function when(time) {
  const date = new Date(time);
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return date.toLocaleString('zh-TW', {year, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
}

const what = item => item.kind === 'upload' ? `上傳 ${item.quality}`.trim() : KINDS[item.kind] || (tab === 'history' ? '下載' : '');

function row(item) {
  const platform = platformOf(item.url);
  const title = item.title || item.url;
  const content = [
    h('span', {className: 'thumb'},
      platform && h('img', {src: `/platforms/${platform.icon}.svg`, alt: platform.name}),
      item.thumbnail && h('img', {className: 'photo', src: item.thumbnail, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', onerror: event => event.target.remove()})),
    h('span', {className: 'record-text'}, h('strong', {}, title),
      h('span', {}, h('time', {}, when(item.createdAt)), what(item) && h('b', {}, what(item)),
        item.status && h('b', {className: item.status}, STATUS[item.status] || ''))),
  ];
  return h('li', {className: 'record'},
    isTemporary(item.url) ? h('div', {className: 'record-open'}, content) : h('button', {className: 'record-open', type: 'button', onclick: () => open(item.url)}, content),
    tab !== 'reports' && h('button', {className: 'record-remove', type: 'button', 'aria-label': `刪除 ${title}`,
      onclick: () => tab === 'history' ? removeRecord(item) : changeFavorite(item, true)}, icon('close')));
}

/** 先顯示已經讀到的，不夠時再向帳號拿更早的紀錄。 */
async function showMore(button) {
  button.disabled = true;
  if (tab === 'history' && more && lists.history.length < shown + STEP) {
    try {
      const older = await api(`/api/library?before=${lists.history.at(-1).createdAt}`);
      lists.history = merge('id', older.history, lists.history);
      more = older.more;
    } catch (error) {
      button.disabled = false;
      return toast(error.message, 'bad');
    }
  }
  shown += STEP;
  render();
}

function render() {
  const tabs = Object.keys(NAMES).filter(name => lists[name].length);
  const section = $('#library');
  section.hidden = !tabs.length;
  $('#intro').hidden = tabs.length > 0;
  if (!tabs.length) return;
  if (!tabs.includes(tab)) tab = tabs[0];
  const items = lists[tab];
  section.replaceChildren(
    h('div', {className: 'tabs', role: 'tablist'}, tabs.map(name => h('button', {
      type: 'button', role: 'tab', 'aria-selected': String(name === tab), onclick: () => { tab = name; shown = STEP; render(); },
    }, NAMES[name]))),
    h('ul', {className: 'records'}, items.slice(0, shown).map(row)),
    (items.length > shown || (tab === 'history' && more)) && h('button', {className: 'btn more', type: 'button', onclick: event => showMore(event.currentTarget)}, '顯示更早的紀錄') || '');
}

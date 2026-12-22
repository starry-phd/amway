/** 最近下載與收藏。登入後存在帳號，未登入時存在這個裝置。 */
import {session} from './account.js';
import {api} from './api.js';
import {$, h, icon} from './dom.js';
import {platformOf} from './platforms.js';

const KEY = 'library';
const LIMIT = 60;
const STATUS = {new: '已收到', in_progress: '處理中', resolved: '修好了'};
const lists = {history: [], favorites: [], reports: []};
let tab = 'history';
let open = () => {};

const readLocal = () => {
  try { return {history: [], favorites: [], ...JSON.parse(localStorage.getItem(KEY))}; } catch { return {history: [], favorites: []}; }
};

const merge = (...sources) => [...new Map(sources.flat().sort((a, b) => a.createdAt - b.createdAt).map(item => [item.url, item])).values()].reverse();

export async function setupLibrary(onOpen) {
  open = onOpen;
  Object.assign(lists, readLocal());
  render();
  if (!session.member) return;
  try {
    const remote = await api('/api/library');
    lists.history = merge(remote.history, lists.history);
    lists.favorites = merge(remote.favorites, lists.favorites);
    lists.reports = remote.reports;
    render();
  } catch { /* 雲端紀錄暫時讀不到時，先顯示這個裝置上的紀錄 */ }
}

function change(list, item, remove) {
  lists[list] = lists[list].filter(({url}) => url !== item.url);
  if (!remove) lists[list].unshift(item);
  const local = readLocal();
  local[list] = local[list].filter(({url}) => url !== item.url);
  if (!remove && !session.member) local[list] = [item, ...local[list]].slice(0, LIMIT);
  localStorage.setItem(KEY, JSON.stringify(local));
  if (session.member) void api('/api/library', {list, ...item}, remove ? 'DELETE' : 'POST').catch(() => {});
  render();
}

const entry = (url, info, extra = {}) => ({
  url, title: info.title, thumbnail: info.thumbnail || '', platform: info.platform, createdAt: Date.now(), ...extra,
});

export const record = (url, info, kind, quality) => change('history', entry(url, info, {kind, quality}));
export const isFavorite = url => lists.favorites.some(item => item.url === url);

export function toggleFavorite(url, info) {
  const remove = isFavorite(url);
  change('favorites', entry(url, info), remove);
  return !remove;
}

function card(item) {
  const platform = platformOf(item.url);
  const mark = platform && h('img', {className: 'mark', src: `/platforms/${platform.icon}.svg`, alt: platform.name, width: 24, height: 24});
  return h('li', {className: 'shot'},
    h('button', {className: 'shot-open', type: 'button', onclick: () => open(item.url)},
      h('span', {className: 'shot-frame'},
        item.thumbnail && h('img', {src: item.thumbnail, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', onerror: event => event.target.remove()}), mark),
      h('span', {className: 'shot-title'}, item.title || item.url),
      item.status && h('span', {className: `status ${item.status}`}, STATUS[item.status] || '')),
    tab !== 'reports' && h('button', {className: 'shot-remove', type: 'button', 'aria-label': `移除 ${item.title || item.url}`, onclick: () => change(tab, item, true)}, icon('close')));
}

function render() {
  const names = {history: '最近下載', favorites: '收藏', reports: '我的回報'};
  const tabs = Object.keys(names).filter(name => lists[name].length);
  const section = $('#library');
  section.hidden = !tabs.length;
  $('#intro').hidden = tabs.length > 0;
  if (!tabs.length) return;
  if (!tabs.includes(tab)) tab = tabs[0];
  section.replaceChildren(
    h('div', {className: 'tabs', role: 'tablist'}, tabs.map(name => h('button', {
      type: 'button', role: 'tab', 'aria-selected': String(name === tab), onclick: () => { tab = name; render(); },
    }, names[name]))),
    h('ul', {className: 'shots'}, lists[tab].slice(0, LIMIT).map(card)));
}

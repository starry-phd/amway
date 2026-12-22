/** 解析結果卡片：一個主要動作，其他選項排在旁邊。 */
import {session} from './account.js';
import {$, clock, h, icon, publishedText} from './dom.js';
import {canShareFiles, download} from './jobs.js';
import {isFavorite, record, toggleFavorite} from './library.js';
import {platformOf} from './platforms.js';
import {openPlaylist} from './playlist.js';
import {trimPanel} from './trim.js';
import {youtubePanel} from './youtube.js';

let cleanup = () => {};

export function clearResult() {
  cleanup();
  cleanup = () => {};
  $('#result').hidden = true;
  $('#result').replaceChildren();
}

export function showLoading(platform) {
  clearResult();
  $('#result').hidden = false;
  $('#result').append(h('article', {className: 'card loading'}, h('div', {className: 'cover'}),
    h('div', {className: 'meta'}, h('p', {className: 'source'}, `正在找${platform ? ` ${platform.name} ` : ''}的內容…`), h('i', {}), h('i', {}), h('i', {}))));
}

function qualityChips(info) {
  if (info.qualities.length < 2) return {node: null, value: () => 'best'};
  const [best, ...others] = info.qualities;
  const options = [['best', `最佳 ${best.label}`], ...others.map(({value, label}) => [value, label])];
  const node = h('fieldset', {className: 'chips'}, h('legend', {}, '畫質'), options.map(([value, text], index) =>
    h('label', {className: 'chip'}, h('input', {type: 'radio', name: 'quality', value, checked: !index}), h('span', {}, text))));
  return {node, value: () => node.querySelector('input:checked').value};
}

export function showResult(url, info) {
  clearResult();
  const photos = info.media === 'image';
  const quality = qualityChips(info);
  const panels = h('div', {className: 'panels'});
  const get = async (kind, label, options, extra = {}) => {
    const chosen = kind === 'video' ? quality.value() : 'best';
    if (await download({url, kind, quality: chosen, ...extra}, `${label}：${info.title}`, options)) record(url, info, kind, chosen);
  };

  const heart = h('button', {className: 'round heart', type: 'button', 'aria-label': '收藏', 'aria-pressed': String(isFavorite(url)),
    onclick: () => heart.setAttribute('aria-pressed', String(toggleFavorite(url, info)))}, icon('heart'));
  const platform = platformOf(url);
  const cover = h('div', {className: 'cover'},
    platform && h('img', {className: 'cover-mark', src: `/platforms/${platform.icon}.svg`, alt: ''}),
    info.thumbnail && h('img', {src: info.thumbnail, alt: '', referrerPolicy: 'no-referrer', onerror: event => event.target.remove()}),
    info.duration && h('span', {className: 'length'}, clock(info.duration)));

  const count = `${info.image_count}${info.more_images ? ' 張以上' : ' 張'}`;
  const main = h('button', {className: 'btn sun big', type: 'button', onclick: () => get(photos ? 'image' : 'video', photos ? '照片' : '影片')},
    icon(photos ? 'image' : 'video'), photos ? `下載 ${count}照片` : '下載影片');

  const coverButton = !photos && info.thumbnail && h('button', {className: 'btn big', type: 'button', title: '平台提供的最大原圖',
    onclick: () => download({url, kind: 'cover'}, `封面圖：${info.title}`)}, icon('image'), '下載封面圖');

  /** 展開式選項：一次只開一個。 */
  const panelButton = (name, text, build) => {
    let built;
    const button = h('button', {className: 'btn tool', type: 'button', 'aria-expanded': 'false', onclick: () => {
      const opening = button.getAttribute('aria-expanded') !== 'true';
      tools.querySelectorAll('[aria-expanded]').forEach(item => item.setAttribute('aria-expanded', 'false'));
      panels.replaceChildren();
      if (!opening) return;
      button.setAttribute('aria-expanded', 'true');
      built ||= build();
      panels.append(built.panel);
      built.load?.();
    }}, icon(name), text);
    return button;
  };
  const tools = h('div', {className: 'tools'},
    !photos && h('button', {className: 'btn tool', type: 'button', onclick: () => get('audio', '音樂')}, icon('music'), '音樂 MP3'),
    !photos && panelButton('scissors', '裁切', () => {
      const trim = trimPanel(url, quality.value, () => record(url, info, 'trim', quality.value()));
      cleanup = trim.stop;
      return trim;
    }),
    info.subtitles.length > 0 && panelButton('cc', '字幕', () => ({panel: subtitlePanel(info.subtitles, code => get('subtitle', '字幕', {}, {subtitle: code}))})),
    canShareFiles() && (!photos || info.image_count === 1) && h('button', {className: 'btn tool', type: 'button', onclick: () => get(photos ? 'image' : 'video', '分享', {share: true})}, icon('share'), '分享'),
    info.fields.length > 0 && panelButton('list', '全部欄位', () => ({panel: fieldsPanel(info.fields)})),
    info.has_playlist && h('button', {className: 'btn tool', type: 'button', onclick: () => openPlaylist(url)}, icon('list'), '整份清單'));

  const section = $('#result');
  section.append(h('article', {className: 'card'}, cover,
    h('div', {className: 'meta'},
      h('div', {className: 'headline'}, h('p', {className: 'source'}, `${info.platform === 'WeChat' ? '微信視頻號' : info.platform}・${info.channel}`), heart),
      h('h2', {}, info.title),
      info.published_at && h('p', {className: 'published'}, `原發布時間：${publishedText(info.published_at)}`),
      info.resolution && h('p', {className: 'published'}, `微信提供的最高畫質：${info.resolution}`), quality.node, h('div', {className: 'main-actions'}, main, coverButton), tools),
    panels));
  if (!photos && session.member?.isOwner && info.platform !== 'YouTube') section.prepend(youtubePanel(url, info));
  section.hidden = false;
}

function subtitlePanel(tracks, onDownload) {
  const select = h('select', {'aria-label': '字幕語言'}, tracks.map(track => h('option', {value: track.code}, `${track.label}${track.automatic ? '（自動產生）' : ''}`)));
  const preferred = tracks.find(track => /^zh-(TW|Hant)/i.test(track.code)) || tracks.find(track => /^zh/i.test(track.code));
  if (preferred) select.value = preferred.code;
  return h('div', {className: 'panel'}, h('h3', {}, '下載字幕'), h('div', {className: 'row'}, select,
    h('button', {className: 'btn sun', type: 'button', onclick: () => onDownload(select.value)}, '下載 SRT')));
}

/** 平台提供的每一個欄位，以及上傳時放進 YouTube 的哪裡。 */
function fieldsPanel(fields) {
  return h('div', {className: 'panel'}, h('h3', {}, `全部欄位（${fields.length}）`),
    h('dl', {className: 'fill fields'}, fields.map(({key, label, value, youtube}) =>
      h('div', {}, h('dt', {title: key}, label), h('dd', {}, value || '（沒有內容）', h('small', {}, `→ ${youtube}`))))));
}

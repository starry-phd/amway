/** 「總覽與重複影片」：放在所有視頻號上面的一列，點開才讀。所有帳號並排比較；重複的影片自動只傳檔案較大的那支，擁有者可以改。 */
import {api} from './api.js';
import {agreeToSpend, costBox, sumCosts, uploadCost} from './cost.js';
import {busy, button, clock, day, dialog, h, icon, sign, size, term, tip, toast} from './dom.js';
import {PLATFORMS} from './filters.js';
import {paid} from './pay.js';
import {buyShares} from './shares.js';

const PAGE = 12;
const STUCK = 'stuck'; // 不是一種重複：要傳的那支還沒分類，所以整組都還不會傳
const KINDS = {
  both: ['兩個帳號都有', '不同的視頻號在 30 天內發布，長度差不多，標題和說明也很像。常常只是多幾秒片頭，內容是同一支。'],
  again: ['同帳號重發', '同一個視頻號發了兩次，標題或說明的開頭相同，長度也差不多。'],
  file: ['檔案相同', '檔案完全一樣，只存一份在雲端硬碟，也只會上傳一次。'],
  title: ['標題一樣', '標題一樣，但是長度差很多，可能是不同的內容，要打開來看才知道。'],
};
const count = value => Number(value || 0).toLocaleString();
const long = seconds => seconds ? clock(seconds).replace(/^0(?=\d:)/, '') : '';
const hours = seconds => `${Math.round(seconds / 3600).toLocaleString()} 小時`;
const open = (label, href) => href && h('a', {className: 'btn small', href, target: '_blank', rel: 'noopener'}, label);

/** 每個帳號一欄，最後是合計。整列都是 0 的不列。 */
function table(accounts) {
  const total = pick => accounts.reduce((sum, account) => sum + pick(account), 0), several = accounts.length > 1;
  const names = Object.keys(PLATFORMS).filter(name => accounts.some(({platforms}) => platforms[name]));
  const row = (label, pick, write = count, whole = true) => (total(account => Number(pick(account)) || 0) > 0) && h('tr', {}, h('th', {scope: 'row'}, label), accounts.map(account => h('td', {}, write(pick(account)))), several && h('td', {}, whole ? write(total(pick)) : ''));
  const date = value => value ? day(value * 1000) : '';
  return h('div', {className: 'compare'}, h('table', {},
    h('thead', {}, h('tr', {}, h('td'), accounts.map(({name, hidden}) => h('th', {scope: 'col'}, name, hidden && h('small', {}, '已隱藏'))), several && h('th', {scope: 'col'}, '合計'))),
    h('tbody', {}, row('影片', ({videos}) => videos), row('已存雲端硬碟', ({saved}) => saved), row('佔用空間', ({bytes}) => bytes, size), row('總長度', ({seconds}) => seconds, hours),
      row('最早發布', ({first}) => first, date, false), row('最新發布', ({last}) => last, date, false), row('播放清單', ({lists}) => lists), row('還沒分類', ({unsorted}) => unsorted),
      names.map(name => row(`已傳 ${PLATFORMS[name]}`, ({platforms}) => platforms[name] || 0)),
      several && row('別的帳號也有', ({shared}) => shared, count, false), several && row('只有這裡有', ({videos, shared}) => videos - shared, count, false))));
}

/** 帳號頁最上面的一列。update 收到所有帳號，還沒打開時先顯示有幾個、幾支。 */
export function overviewRow() {
  const state = h('span', {}, ''), body = h('div', {className: 'overview'}), node = h('details', {className: 'member overview-row', hidden: true}, h('summary', {}, h('strong', {}, '總覽與重複影片'), state), body);
  let data = null, reading = null, kind = '', drawn = 0, shown = [], basis = '';
  const settings = new Map(); // 每個帳號的同步設定

  const pressed = h('div', {className: 'states', role: 'group', 'aria-label': '哪一種重複'}), list = h('ul', {className: 'twins'}), end = h('li', {className: 'end', 'aria-hidden': 'true'});
  const watcher = new IntersectionObserver(entries => { if (entries.at(-1).isIntersecting) next(); }, {rootMargin: '700px'});

  const waiting = group => group.kind !== 'title' && group.kind !== 'file' && group.choice !== 'all' && group.videos.every(({send, lists, platforms}) => !send || !lists.length && !Object.keys(platforms).length);
  const inside = group => kind === STUCK ? waiting(group) : group.kind === kind;
  const uploaded = ({platforms}) => Object.keys(platforms).map(name => PLATFORMS[name] || name);
  /** 改要傳哪一支：先列出「原本 → 改成」，按了確認才存。 */
  const change = (group, video, keep) => {
    const say = send => send ? '會傳' : '不傳', next = one => keep === 'all' || one === video;
    const gone = keep === 'only' ? group.videos.filter(one => one !== video && uploaded(one).length) : [];
    const yes = button('確認修改', () => busy(yes, async () => { if (!await agreeToSpend(cost)) return; take(await api('/api/sync/overview', {source: video.source, id: video.id, keep})); node.close(); toast('改好了'); }), 'btn sun');
    // 同步開著的帳號，改成會傳的那幾支馬上就會開始傳。
    const more = keep === 'auto' ? [] : group.videos.filter(one => !one.send && next(one) && one.lists.length && !uploaded(one).length).map(one => settings.get(one.source)).filter(one => one?.publish);
    const cost = sumCosts(...more.map(({targets}) => uploadCost(Object.fromEntries(targets.map(name => [name, 1])))));
    const node = dialog({only: '改傳這一支', all: '每一支都傳', auto: '恢復自動'}[keep],
      keep === 'auto' ? h('p', {}, '改回自動判斷：已經傳過的優先，再來是檔案較大的。') : h('ul', {className: 'changes'}, group.videos.map(one => h('li', {}, h('b', {}, `${one.account}・${one.title || '未命名影片'}${one.size ? `（${size(one.size)}）` : ''}`), h('span', {}, h('s', {}, say(one.send)), ' → ', h('em', {}, say(next(one))))))),
      gone.length > 0 && h('p', {}, `已經傳到 ${[...new Set(gone.flatMap(uploaded))].join('、')} 的那支不會自動刪除，要的話請自己到平台上刪。`), costBox(cost),
      h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
  };

  const side = (video, group) => {
    const buy = button(paid('視頻號連結'), () => busy(buy, () => buyShares([{source: video.source, id: video.id}], (_, links) => { video.share = links[video.id]; list.querySelector(`[data-group="${group.key}"]`)?.replaceWith(card(group)); })), 'btn small');
    const sent = Object.entries(video.platforms);
    return h('div', {},
      h('span', {className: 'poster'}, h('em', {dataset: {send: !video.send ? 'no' : uploaded(video).length || video.lists.length ? 'yes' : 'wait'}}, !video.send ? '不傳' : uploaded(video).length ? [icon('check'), '已傳'] : video.lists.length ? [icon('check'), '會傳'] : '等分類'), video.cover && h('img', {src: `/api/sync/${video.source}/cover?id=${video.id}`, alt: '', loading: 'lazy', onerror: event => event.target.remove()})),
      h('b', {}, video.account), h('strong', {}, video.title || '未命名影片'),
      h('span', {}, [day(video.publishedAt * 1000), long(video.duration), video.size > 0 && size(video.size), video.width > 0 && `${video.width}×${video.height}`].filter(Boolean).join('・')),
      h('span', {className: 'inside'}, h('i', {}, '播放清單'), video.lists.length ? video.lists.join('、') : h('a', {href: `/sort?source=${video.source}`}, '還沒分類')),
      h('p', {}, open('雲端硬碟', video.url), open('視頻號', video.share), !video.url && video.share === null && buy, sent.map(([name, url]) => open(`已傳 ${PLATFORMS[name] || name}`, url)), !video.url && h('small', {}, '沒有存')),
      group.kind !== 'file' && group.videos.some(one => one !== video && one.send) && button(video.send ? '只傳這支' : '改傳這支', () => change(group, video, 'only'), 'btn small pick'));
  };
  const why = ({kind: name, match, gap}) => name === 'file' ? '檔案完全相同' : [name !== 'title' && `文字相符 ${Math.round(match * 100)}%`, gap ? `長度差 ${gap < 60 ? `${gap} 秒` : long(gap)}` : '長度相同'].filter(Boolean).join('・');
  const HOW = {auto: '自動選的', mine: '你選的', all: '每一支都會傳', file: '只存一份'};
  const card = group => h('li', {dataset: {group: group.key}}, h('div', {className: 'why'}, h('small', {}, `${why(group)}・${HOW[group.choice]}`),
    group.kind !== 'file' && group.videos.some(({send}) => !send) && button('都傳', () => change(group, group.videos[0], 'all'), 'link'), group.choice === 'mine' && button('恢復自動', () => change(group, group.videos[0], 'auto'), 'link')),
    h('div', {className: 'pairs'}, group.videos.map(video => side(video, group))));
  const next = () => {
    end.before(...shown.slice(drawn, drawn += PAGE).map(card));
    watcher.disconnect();
    if (drawn >= shown.length) end.remove(); else watcher.observe(end); // 重新觀察，捲得很快時才不會停在半路
  };
  const pick = name => {
    kind = name;
    for (const one of pressed.children) one.setAttribute('aria-pressed', String(one.value === kind));
    shown = data.groups.filter(inside);
    drawn = 0;
    list.replaceChildren(end);
    next();
  };

  const again = button('重新比對', () => busy(again, read), 'btn small');
  const label = total => { state.textContent = data ? `${count(data.accounts.length)} 個帳號・${count(total)} 支影片・重複不傳 ${count(data.spare.videos)} 支` : basis; };
  const read = async () => take(await api('/api/sync/overview'));
  /** 收到最新的結果就重畫；改了一組以後，停在原本看到的地方。 */
  function take(found) {
    const seen = data && drawn, at = scrollY;
    data = found;
    data.groups.forEach((group, index) => { group.key = String(index); });
    label(data.accounts.reduce((sum, {videos}) => sum + videos, 0));
    const {spare, groups, accounts} = data, kinds = Object.keys(KINDS).filter(name => groups.some(group => group.kind === name)), stuck = groups.filter(waiting).length;
    pressed.replaceChildren(...[...kinds, stuck > 0 && STUCK].filter(Boolean).map(name => h('button', {type: 'button', value: name, onclick: () => pick(name)}, h('strong', {}, count(name === STUCK ? stuck : groups.filter(group => group.kind === name).length)), name === STUCK ? '要先分類' : accounts.length > 2 && name === 'both' ? '好幾個帳號都有' : KINDS[name][0])));
    body.replaceChildren(...[table(accounts),
      h('div', {className: 'part-head'}, h('strong', {}, '重複的影片', tip('重複的影片', '文字相符 80% 以上的，自動只傳一支：已經傳過的優先，再來是檔案較大的。其餘的都會傳，你可以自己改。',
        sign('send', '會傳', '這一組要傳的那支。帳號的篩選條件仍然有效。'), sign('hanging', '等分類', '選了它，但是還沒分類，分類後才會傳。'), sign('hold', '不傳', '和另一支重複。檔案留在雲端硬碟，不會刪掉。'),
        ...Object.values(KINDS).map(([name, text]) => term(name, text)), term('要先分類', '要傳的那支還沒分類，另一支又不傳，所以整組都在等你分類。'), term('文字相符', '標題和說明有多少字一樣，越高越可能是同一支。'))), h('small', {}), again),
      kinds.length ? h('p', {className: 'spare'}, '重複的只傳一支，少傳 ', h('b', {}, `${count(spare.videos)} 支`)) : h('p', {}, '沒有找到重複的影片。'),
      kinds.length > 0 && pressed, kinds.length > 0 && list].filter(Boolean));
    if (!kinds.length) return;
    pick(kinds.includes(kind) || kind === STUCK && stuck ? kind : kinds[0]);
    while (drawn < seen && drawn < shown.length) next();
    if (seen) scrollTo(0, at);
  }
  const begin = () => {
    if (!node.open || data || reading) return;
    body.replaceChildren(h('p', {role: 'status'}, '比對中…'));
    reading = read().catch(error => { data = null; body.replaceChildren(h('p', {className: 'bad'}, error.message), button('再試一次', begin, 'btn small')); }).finally(() => { reading = null; });
  };
  node.addEventListener('toggle', begin);

  return {node, update(sources) {
    for (const source of sources) settings.set(source.id, source.settings);
    node.hidden = !sources.length;
    basis = `${count(sources.length)} 個帳號・${count(sources.reduce((sum, {backup}) => sum + backup.total, 0))} 支影片`;
    if (!data) label();
  }};
}

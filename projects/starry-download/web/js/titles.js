/** 篩選後會傳哪些影片：時間軸下面固定三行標題，拖的時候跟著換；「看全部」列出每一支，點一下就到雲端硬碟看。先傳的排在前面。 */
import {api} from './api.js';
import {button, clock, day, dialog, h, tip} from './dom.js';
import {lineUp} from './tally.js';

const PEEK = 3, PAGE = 100;
const long = seconds => seconds ? clock(seconds).replace(/^0(?=\d:)/, '') : '';

export function titleList(id) {
  let titles = null, asked = null, problem = '', figures = null, order = '', names = [], queue = [], picked = [], shown = []; // picked 是現在會傳的，queue 是全部影片的順序，shown 是照順序排好的 picked
  const all = button('', () => openAll(), 'link'), rows = h('ol', {className: 'peek'});
  const node = h('div', {className: 'filter-part'}, h('div', {className: 'part-head'}, h('strong', {}, '影片標題', tip('影片標題', '符合現在條件的影片，先傳的排在前面，已經傳好的排在最後。', '按「看全部」列出每一支，點一下就到雲端硬碟看那支影片。')), h('small'), all), rows);

  /** 打開時讀一次；多了新的影片才再讀。讀不到時不會一直重試，條件改變或按一下才再讀。 */
  const load = async () => {
    if (asked === figures) return;
    const missing = titles ? figures.keys.filter(key => !titles.has(key)) : [1];
    if (!missing.length) return;
    const mine = asked = figures;
    problem = '';
    try {
      const {videos} = await api(`/api/sync/${id}/titles?after=${missing.reduce((least, key) => Math.min(least, key)) - 1}`);
      titles = new Map([...titles || [], ...videos.map(([key, ...about]) => [key, about])]);
    } catch (error) { problem = error.message; }
    if (mine !== asked) return;
    queue = [];
    draw();
  };

  const about = index => {
    const [duration, , , state, ...places] = figures.videos[index], [title = '', published, saved] = titles.get(figures.keys[index]) || [];
    return {key: figures.keys[index], title: title || '沒有標題', duration, state, saved, day: day(published * 1000), lists: places.map(place => names[place]).filter(Boolean)};
  };
  const full = index => {
    const {key, title, duration, state, saved, day: date, lists} = about(index);
    const inside = [h('strong', {}, title), h('small', {}, [date, long(duration), ...lists].filter(Boolean).join('・')), state > 0 && h('em', {dataset: {state}}, state === 1 ? '已傳好' : '上次失敗')];
    return h('li', {}, saved ? h('a', {href: `/api/sync/${id}/watch?video=${key}`, target: '_blank', rel: 'noopener'}, h('span', {}, inside), h('img', {src: '/platforms/googledrive.svg', alt: '在雲端硬碟打開', width: 20, height: 20})) : h('div', {}, h('span', {}, inside)));
  };
  function openAll() {
    if (!titles || !shown.length) return problem && load();
    const videos = shown, list = h('ol', {className: 'titles'}), end = h('li', {className: 'end', 'aria-hidden': 'true'});
    let drawn = 0;
    const watcher = new IntersectionObserver(entries => entries.at(-1).isIntersecting && next(), {root: list, rootMargin: '600px'});
    const next = () => {
      end.before(...videos.slice(drawn, drawn += PAGE).map(full));
      watcher.disconnect();
      if (drawn >= videos.length) end.remove(); else watcher.observe(end); // 重新觀察，捲得很快時才不會停在半路
    };
    list.append(end);
    dialog(`會傳 ${videos.length.toLocaleString()} 支影片`, list).classList.add('tall');
    next();
  }

  function draw() {
    if (!figures) return;
    if (titles && !queue.length) queue = lineUp(figures, titles, order);
    const wanted = new Set(picked);
    shown = titles ? queue.filter(index => wanted.has(index)) : picked;
    const some = shown.length > 0;
    all.textContent = `看全部 ${shown.length.toLocaleString()} 支`;
    all.hidden = !some || !titles;
    rows.replaceChildren(...!some ? [h('li', {}, h('span', {}, '沒有符合的影片'))] : problem ? [h('li', {}, h('span', {}, `標題沒有讀到：${problem}`), button('再試一次', () => { asked = null; load(); }, 'link'))]
      : !titles ? [h('li', {}, h('span', {}, '讀取標題中…'))] : shown.slice(0, PEEK).map(index => { const {title, duration} = about(index); return h('li', {}, h('span', {}, title), h('em', {}, long(duration))); }));
  }

  return {
    node, open: openAll,
    /** sum 是 tally 算好的結果；還在等資料庫時是 null，先留著上一次的標題。 */
    update(next, sum, wanted, lists) {
      if (!next || !sum) return;
      if (next !== figures || wanted !== order) queue = [];
      [figures, order, names, picked] = [next, wanted, next.lists.map(list => lists.get(list)), sum.picked];
      load();
      draw();
    },
  };
}

/** 影片長度的時間軸：兩個把手直接拖，上面的長條是各種長度有幾支。短的影片多，所以刻度前面密、後面疏。 */
import {h, toast} from './dom.js';

const steps = (from, to, by) => Array.from({length: (to - from) / by + 1}, (_, index) => from + index * by);
/** 把手停的位置（秒），最後一個是不限。 */
const STOPS = [...steps(0, 60, 5), ...steps(70, 180, 10), ...steps(210, 600, 30), ...steps(660, 900, 60), 1200, 1500, 1800, 2700, 3600, Infinity];
const LAST = STOPS.length - 1;
const MARKS = [[0, '0'], [60, '1 分'], [180, '3 分'], [600, '10 分'], [Infinity, '不限']];
/** 常用的長度：[名稱, 從幾秒, 到幾秒]。 */
const PRESETS = [['全部', 0, Infinity], ['1 分內', 0, 60], ['1～3 分', 60, 180], ['3～10 分', 180, 600], ['10 分起', 600, Infinity]];

/** 秒數在時間軸上的位置，不在刻度上的落在兩格中間。 */
export function placeOf(seconds) {
  const next = STOPS.findIndex(stop => stop >= seconds), before = STOPS[next - 1];
  if (STOPS[next] === seconds) return next;
  return next - 1 + (next === LAST ? .5 : (seconds - before) / (STOPS[next] - before));
}

/** 設定裡存的是「幾秒以下不傳」「幾秒以上不傳」，畫面上用從哪裡到哪裡。 */
export const spanOf = ({skipSeconds, maxSeconds}) => [skipSeconds ? skipSeconds + 1 : 0, maxSeconds || Infinity];
const settingsOf = ([from, to]) => ({skipSeconds: from ? from - 1 : 0, maxSeconds: to === Infinity ? 0 : to});

const spoken = seconds => seconds < 60 ? `${seconds} 秒` : seconds % 60 ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒` : `${seconds / 60} 分鐘`;
export function tellSpan(settings) {
  const [from, to] = spanOf(settings);
  return from && to < Infinity ? `${spoken(from)}～${spoken(to)}` : from ? `${spoken(from)}以上` : to < Infinity ? `不到 ${spoken(to)}` : '全部長度';
}

/** onslide 是拖到一半，每動一格就叫一次；onpick 是放手或選好了。收到的都是 {skipSeconds, maxSeconds}。 */
export function lengthPicker(onslide, onpick) {
  let span = [0, Infinity], held = null;
  const shown = h('strong', {role: 'status'});
  const bars = STOPS.slice(1).map(() => h('i')), rail = h('div', {className: 'ruler-rail'}, h('i'));
  const knobs = ['最短', '最長'].map((label, end) => h('b', {role: 'slider', tabIndex: 0, 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': LAST, onkeydown: event => {
    const by = {ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5, Home: -LAST, End: LAST}[event.key];
    if (!by) return;
    event.preventDefault();
    const place = placeOf(span[end]);
    if (move(end, by > 0 ? Math.floor(place) + by : Math.ceil(place) + by)) onpick(settingsOf(span));
  }}));
  const track = h('div', {className: 'ruler-track'}, h('div', {className: 'ruler-bars', 'aria-hidden': 'true'}, bars), rail, h('div', {className: 'ruler-knobs'}, knobs));
  const marks = h('div', {className: 'ruler-marks', 'aria-hidden': 'true'}, MARKS.map(([seconds, label]) => { const node = h('span', {}, label); node.style.left = `${placeOf(seconds) / LAST * 100}%`; return node; }));

  const draw = () => {
    const places = span.map(placeOf);
    shown.textContent = tellSpan(settingsOf(span));
    knobs.forEach((knob, end) => {
      knob.style.left = `${places[end] / LAST * 100}%`;
      knob.setAttribute('aria-valuenow', Math.round(places[end]));
      knob.setAttribute('aria-valuetext', span[end] === Infinity ? '不限' : spoken(span[end]));
    });
    Object.assign(rail.firstChild.style, {left: `${places[0] / LAST * 100}%`, right: `${100 - places[1] / LAST * 100}%`});
    bars.forEach((bar, index) => bar.toggleAttribute('data-in', index >= Math.floor(places[0]) && index < places[1]));
    presets.forEach((preset, index) => preset.setAttribute('aria-pressed', String(PRESETS[index][1] === span[0] && PRESETS[index][2] === span[1])));
    if (!exact.contains(document.activeElement)) span.forEach((seconds, end) => fill(end, seconds));
  };
  /** 把一個把手移到第幾格，至少和另一個差一格。有動才回傳 true。 */
  const move = (end, place) => {
    const other = placeOf(span[1 - end]), low = end ? Math.floor(other) + 1 : 0, high = end ? LAST : Math.min(Math.ceil(other) - 1, LAST - 1);
    const seconds = STOPS[Math.max(low, Math.min(high, Math.round(place)))];
    if (seconds === span[end]) return false;
    span = end ? [span[0], seconds] : [seconds, span[1]];
    draw();
    return true;
  };

  // 自己處理拖動，不用兩個重疊的 <input type="range">：手指大，兩個把手靠近時才分得清楚要動哪一個；上下滑動頁面時也不會誤改。
  const spot = event => { const {left, width} = rail.getBoundingClientRect(); return (event.clientX - left) / width * LAST; };
  track.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button) return;
    const at = spot(event), places = span.map(placeOf), away = places.map(place => Math.abs(place - at)), near = 24 / rail.offsetWidth * LAST;
    // 兩個把手都在手指下面時，看往哪一邊拖再決定。
    const end = away.every(gap => gap < near) && places[1] - places[0] < near ? null : Number(away[1] < away[0]);
    held = {end, places, at, x: event.clientX, before: span, moved: false, away, near};
    track.setPointerCapture(event.pointerId);
  });
  track.addEventListener('pointermove', event => {
    if (!held || (!held.moved && Math.abs(event.clientX - held.x) < 4)) return;
    held.moved = true;
    held.end ??= Number(event.clientX > held.x);
    // 按在把手上就跟著手指的距離走，按在旁邊就直接跳過去。
    const {end, places, at, away, near} = held;
    if (move(end, spot(event) + (away[end] < near ? places[end] - at : 0))) onslide(settingsOf(span));
  });
  const release = keep => event => {
    if (!held) return;
    const {end, moved, before, away} = held;
    held = null;
    if (!keep) { if (span !== before) { span = before; draw(); onslide(null); } return; }
    if (!moved) move(end ?? Number(away[1] < away[0]), spot(event));
    if (span !== before) onpick(settingsOf(span));
  };
  track.addEventListener('pointerup', release(true));
  track.addEventListener('pointercancel', release(false));

  // 要設定到秒的時候才打開。
  const parts = [['從幾分', '從幾秒'], ['到幾分', '到幾秒']].map(labels => labels.map((label, unit) => h('input', {type: 'number', min: 0, max: unit ? 59 : 600, inputMode: 'numeric', placeholder: unit ? '0' : '不限', 'aria-label': label, onfocus: event => event.target.select(), onchange: () => typed()})));
  const fill = (end, seconds) => { const [minute, second] = parts[end], none = end ? seconds === Infinity : !seconds; minute.value = none ? '' : Math.floor(seconds / 60); second.value = none ? '' : seconds % 60; };
  const typed = () => {
    const [from, to] = parts.map(([minute, second]) => Number(minute.value) * 60 + Number(second.value)), next = [from, to || Infinity];
    const wrong = parts.flat().some(input => !input.checkValidity()) ? '分填 0 到 600、秒填 0 到 59' : next[1] <= next[0] ? '「到」要比「從」長' : from > 3600 ? '「從」最多 60 分鐘' : '';
    if (wrong) return toast(wrong, 'bad');
    span = next;
    draw();
    return onpick(settingsOf(span));
  };
  const exact = h('div', {className: 'ruler-exact', hidden: true}, parts.flatMap(([minute, second], end) => [h('span', {}, end ? '到' : '從'), minute, '分', second, '秒']));
  const presets = PRESETS.map(([label, from, to]) => h('button', {type: 'button', onclick: () => { span = [from, to]; draw(); onpick(settingsOf(span)); }}, label, h('span')));

  return {
    node: h('div', {className: 'ruler', role: 'group', 'aria-label': '影片長度'},
      h('div', {className: 'ruler-head'}, shown, h('button', {className: 'link', type: 'button', onclick: () => { exact.hidden = !exact.hidden; }}, '輸入分秒')), exact, track, marks, h('div', {className: 'presets'}, presets)),
    /** lengths 是其他條件都符合的影片各多長；還沒讀到時是 null，先不畫長條。 */
    update(settings, lengths) {
      if (!held) span = spanOf(settings);
      const totals = Array(LAST).fill(0), sums = PRESETS.map(() => 0);
      for (const seconds of lengths || []) {
        if (seconds > 0) totals[Math.floor(placeOf(seconds))]++;
        PRESETS.forEach(([, from, to], index) => { if (!seconds || (seconds >= from && seconds < to)) sums[index]++; });
      }
      const most = Math.max(1, ...totals);
      bars.forEach((bar, index) => { bar.style.height = totals[index] ? `max(2px, ${totals[index] / most * 100}%)` : 0; });
      presets.forEach((preset, index) => { preset.lastChild.textContent = lengths ? sums[index].toLocaleString() : ''; });
      draw();
    },
  };
}

/** 小型 DOM 工具。所有外部文字都以 textContent 寫入，不拼接 HTML。 */
export const $ = selector => document.querySelector(selector);

export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (name === 'dataset') Object.assign(node.dataset, value);
    else if (name in node && name !== 'list') node[name] = value;
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false));
  return node;
}

export const button = (label, onclick, className = 'btn') => h('button', {className, type: 'button', onclick}, label);

/** 執行期間鎖住按鈕，錯誤直接告訴使用者。 */
export async function busy(target, run) {
  target.disabled = true;
  try { return await run(); } catch (error) { toast(error.message, 'bad'); } finally { target.disabled = false; }
}

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  svg.setAttribute('class', 'i');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

export function mood(value) {
  $('#mascot').dataset.mood = value;
}

export function toast(message, tone = '') {
  const node = h('p', {className: `toast ${tone}`, role: 'status'}, message);
  document.body.append(node);
  setTimeout(() => node.classList.add('out'), 3600);
  setTimeout(() => node.remove(), 4000);
}

export function dialog(title, ...content) {
  const node = h('dialog', {className: 'dialog', 'aria-label': title},
    h('header', {}, h('h2', {}, title),
      h('button', {className: 'round', type: 'button', 'aria-label': '關閉', onclick: () => node.close()}, icon('close'))),
    ...content);
  node.addEventListener('close', () => node.remove());
  node.addEventListener('click', event => event.target === node && node.close());
  document.body.append(node);
  node.showModal();
  return node;
}

let note = null; // 現在浮出來的說明：{button, node, stop}

function closeNote() {
  if (!note) return;
  note.stop.abort();
  note.node.remove();
  note.button.setAttribute('aria-expanded', 'false');
  note = null;
}

/** 說明浮在按鈕下方，下面放不下就放上方；捲動時跟著按鈕走，按鈕捲出畫面或被換掉就收起來。 */
function placeNote() {
  const {button, node} = note, at = button.getBoundingClientRect(), edge = 10, middle = at.left + at.width / 2;
  if (!button.isConnected || at.bottom < 0 || at.top > innerHeight) return closeNote();
  const below = innerHeight - at.bottom - 2 * edge, above = at.top - 2 * edge, under = node.scrollHeight <= below || below >= above;
  const left = Math.max(edge, Math.min(middle - node.offsetWidth / 2, document.documentElement.clientWidth - edge - node.offsetWidth));
  node.style.maxHeight = `${Math.max(90, under ? below : above)}px`;
  node.style.left = `${left}px`;
  node.style.top = `${under ? at.bottom + edge : at.top - edge - node.offsetHeight}px`;
  return null;
}

/**
 * 每個區塊標題旁的小圖示「!」。說明平常不顯示，點了才浮在頁面上面，不佔位置；再點一次、點旁邊或按 Esc 收起來。
 * content 是文字或節點，每個一段；給函式時，打開的當下才算，內容會跟著現在的狀況。函式回傳 Promise 時，先寫「讀取中…」，讀到了再換上。
 */
export function tip(label, ...content) {
  const button = h('button', {className: 'tip', type: 'button', 'aria-label': `${label}：看說明`, 'aria-expanded': 'false', onclick: event => {
    event.preventDefault(); // 放在可以收合的標題裡時，不要跟著收合
    event.stopPropagation();
    const again = note?.button === button;
    closeNote();
    if (again) return;
    const show = part => typeof part === 'string' ? h('p', {}, part) : part;
    const later = found => { const spot = h('p', {}, '讀取中…'); found.catch(error => error.message).then(ready => { spot.replaceWith(...[ready].flat().filter(Boolean).map(show)); if (note?.node === node) placeNote(); }); return spot; };
    const parts = content.flatMap(part => typeof part === 'function' ? part() : part).filter(Boolean), stop = new AbortController(), {signal} = stop;
    const node = h('div', {className: 'tip-text', role: 'status'}, parts.map(part => part instanceof Promise ? later(part) : show(part)));
    note = {button, node, stop};
    button.setAttribute('aria-expanded', 'true');
    (button.closest('dialog') || document.body).append(node); // 視窗會蓋住整個頁面，說明要放在視窗裡面
    placeNote();
    document.addEventListener('pointerdown', ({target}) => {
      if (node.contains(target) || button.contains(target)) return;
      closeNote();
      if (target.closest?.('.tip')) return;
      // 點旁邊只是要收起說明：剛好點到按鈕或連結時不要執行。
      const skip = new AbortController();
      document.addEventListener('click', click => { click.preventDefault(); click.stopPropagation(); skip.abort(); }, {signal: skip.signal, capture: true});
      setTimeout(() => skip.abort(), 500);
    }, {signal, capture: true});
    document.addEventListener('keydown', key => { if (key.key === 'Escape') { key.preventDefault(); closeNote(); } }, {signal, capture: true});
    document.addEventListener('scroll', ({target}) => { if (target !== node) placeNote(); }, {signal, capture: true, passive: true});
    addEventListener('resize', placeNote, {signal});
  }}, '!');
  return button;
}

/** 說明裡的一段，前面有粗體的名稱。 */
export const term = (name, text) => h('p', {}, h('b', {}, name), text);

/** 說明裡解釋顏色或圖示的一行：左邊畫出畫面上的樣子（顏色的名稱在 app.css 的 [data-look]，或直接給圖示）。畫面上有特殊意義的顏色、圖示都要這樣說明。 */
export const sign = (looks, name, text) => h('p', {className: 'sign'}, h('span', {'aria-hidden': 'true'}, [looks].flat().map(look => typeof look === 'string' ? h('i', {dataset: {look}}) : look)), h('span', {}, h('b', {}, name), text));

/** 可以收合的一列：左邊名稱，右邊是現在的狀況（value），點了才展開。about 是「!」。 */
export function item(label, about, ...children) {
  const value = h('em', {});
  return {value, node: h('details', {className: 'item'}, h('summary', {}, h('span', {}, label, about), value), h('div', {className: 'item-body'}, children))};
}

/** 設定頁的一區，平常只有一列：左邊標題，右邊是現在的狀況（用 say 寫），點了才展開。about 是「!」裡的說明。 */
export function section(id, title, about, open, ...children) {
  return h('details', {className: 'box fold', id, open}, h('summary', {}, h('h2', {}, title, tip(title, ...about)), h('em', {})), h('div', {className: 'fold-body'}, children));
}
export const say = (node, text) => { node.querySelector('summary em').textContent = text; };

/**
 * 自動更新畫面。每次更新都要讀資料庫，會用掉 Cloudflare 的額度，所以頁面在背景時停止，
 * 十分鐘沒有操作就放慢到五分鐘一次，回來操作時馬上更新。every() 回傳現在要隔幾秒。
 */
export function keepFresh(every, refresh) {
  const IDLE = 10 * 60000, SLOW = 300;
  let touched = Date.now(), last = touched;
  const idle = () => Date.now() - touched > IDLE;
  const run = () => { last = Date.now(); refresh(); };
  const touch = () => { const was = idle(); touched = Date.now(); if (was && !document.hidden) run(); };
  for (const name of ['pointerdown', 'keydown', 'scroll']) addEventListener(name, touch, {passive: true});
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { touched = Date.now(); run(); } });
  setInterval(() => { if (!document.hidden && Date.now() - last >= (idle() ? SLOW : every()) * 1000) run(); }, 5000);
}

export function clock(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  const parts = [Math.floor(total / 60) % 60, total % 60].map(value => String(value).padStart(2, '0'));
  const hours = Math.floor(total / 3600);
  return hours ? `${hours}:${parts.join(':')}` : parts.join(':');
}

/** 今年的只寫月和日，其他的年份寫兩位數，手機上才放得進一行。 */
export const day = value => {
  const date = new Date(value || NaN), year = date.getFullYear();
  return Number.isNaN(year) ? '' : `${year === new Date().getFullYear() ? '' : `${String(year).slice(2)}/`}${date.getMonth() + 1}/${date.getDate()}`;
};

/** 全部加起來有多長。 */
export const lasting = seconds => seconds >= 3600 ? `${Math.round(seconds / 3600).toLocaleString()} 小時` : `${Math.ceil(seconds / 60)} 分鐘`;

export function size(bytes) {
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(1)} GB`;
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** YouTube 頻道的完整名稱：帳號代碼＋頻道名稱，例如「@amwaywechat・Amway」。頻道可能同名，代碼不會重複。 */
export const channelText = ({name, handle}) => handle ? `${handle}・${name}` : name;

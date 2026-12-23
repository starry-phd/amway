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

/** 全部加起來有多長。 */
export const lasting = seconds => seconds >= 3600 ? `${Math.round(seconds / 3600).toLocaleString()} 小時` : `${Math.ceil(seconds / 60)} 分鐘`;

export function size(bytes) {
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(1)} GB`;
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

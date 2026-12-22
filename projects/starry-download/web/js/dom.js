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

export function clock(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  const parts = [Math.floor(total / 60) % 60, total % 60].map(value => String(value).padStart(2, '0'));
  const hours = Math.floor(total / 3600);
  return hours ? `${hours}:${parts.join(':')}` : parts.join(':');
}

/** 原發布時間，伺服器已換成台灣時間，直接照字面顯示，不受裝置時區影響。 */
export function publishedText(value) {
  const [, year, month, day, time] = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/) || [];
  return year ? `${year}年${+month}月${+day}日${time ? ` ${time}` : ''}` : '';
}

export function size(bytes) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

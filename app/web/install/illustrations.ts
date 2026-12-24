/** 「加入主畫面」圖解，依 iOS 26 Safari 的真實畫面簡化。做法沿用寰宇行動大學 App。 */
export type Step = 'ipad-bar' | 'iphone-bar' | 'iphone-menu' | 'share' | 'add' | 'home';
/** iPhone 與 iPad 的安裝步驟；安裝視窗和 /install 說明頁共用。 */
export const iosSteps = (ipad: boolean, name: string): { mark: string; text: string; art: Step[] }[] => [
  ipad ? { mark: '1', text: '點網址列右邊的<em>分享</em>', art: ['ipad-bar'] } : { mark: '1', text: '點右下角<em>⋯</em>再點<em>分享</em>', art: ['iphone-bar', 'iphone-menu'] },
  { mark: '2', text: '往下滑，點<em>加入主畫面</em>', art: ['share'] },
  { mark: '3', text: '按右上角<em>加入</em>', art: ['add'] },
  { mark: '✓', text: `完成！主畫面出現<em>${name}</em>`, art: ['home'] }
];
const W = 330;
const ring = (x: number, y: number, r = 19) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="#ff3b30" stroke-width="3"/><circle cx="${x}" cy="${y}" r="${r + 7}" fill="none" stroke="#ff3b30" stroke-width="1.5" opacity=".45"/>`;
const finger = (x: number, y: number) => `<path transform="translate(${x},${y})" d="M0 0c0-6 9-6 9 0v14c0-5 8-5 8 0v3c0-5 8-5 8 0v3c0-5 8-5 8 0v14c0 10-6 18-16 18h-6c-6 0-9-3-12-8l-9-14c-3-5 3-9 7-5l3 4z" fill="#fff" stroke="#333" stroke-width="1.6" stroke-linejoin="round"/>`;
const share = (x: number, y: number) => `<g transform="translate(${x},${y})" fill="none" stroke="#1c1c1e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M-6-2h-3v14h18v-14h-3M0 4v-15M-5-6l5-5 5 5"/></g>`;
const pill = (x: number, y: number, w: number, h: number) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="#fff" stroke="#e5e5ea"/>`;
const label = (x: number, y: number, text: string, extra = '') => `<text x="${x}" y="${y}" font-size="14" fill="#1c1c1e" ${extra}>${text}</text>`;

function art(step: Step, host: string, name: string): [number, string] {
  switch (step) {
    case 'ipad-bar': return [120, `<rect width="${W}" height="120" fill="#fbf8ef"/><rect y="62" width="${W}" height="58" fill="#e9ece9"/>${pill(88, 15, W - 200, 34)}<text x="${88 + (W - 200) / 2}" y="36" font-size="10.5" text-anchor="middle" fill="#1c1c1e">${host}</text>${pill(W - 104, 15, 96, 34)}${share(W - 82, 33)}<path d="M${W - 56} 32h14M${W - 49} 25v14" stroke="#1c1c1e" stroke-width="2"/>${ring(W - 82, 31)}${finger(W - 86, 44)}`];
    case 'iphone-bar': return [100, `<g transform="translate(0,-50)"><rect width="${W}" height="150" fill="#e9ece9"/><rect y="92" width="${W}" height="58" fill="#fbf8ef"/>${pill(12, 96, 36, 36)}<path d="M33 107l-7 7 7 7" fill="none" stroke="#1c1c1e" stroke-width="2.2" stroke-linecap="round"/>${pill(56, 96, W - 120, 36)}<text x="${56 + (W - 120) / 2}" y="119" font-size="12" text-anchor="middle" fill="#1c1c1e">${host}</text>${pill(W - 50, 96, 36, 36)}<g fill="#1c1c1e"><circle cx="${W - 40}" cy="114" r="2.3"/><circle cx="${W - 32}" cy="114" r="2.3"/><circle cx="${W - 24}" cy="114" r="2.3"/></g>${ring(W - 32, 114)}${finger(W - 36, 126)}</g>`];
    case 'iphone-menu': return [190, `<rect width="${W}" height="190" fill="#d9dcda"/><rect x="${W - 210}" y="10" width="198" height="170" rx="18" fill="#fff"/>${['分享', '加入書籤', '加入閱讀列表', '在頁面中尋找'].map((t, i) => label(W - 192, 46 + i * 40, t, i ? '' : 'font-weight="700"')).join('')}${share(W - 36, 42)}<rect x="${W - 206}" y="18" width="190" height="38" rx="10" fill="none" stroke="#ff3b30" stroke-width="2.5"/>${ring(W - 36, 38)}`];
    case 'share': return [250, `<rect width="${W}" height="250" fill="#f2f2f7"/><image href="/icon-192.png" x="14" y="12" width="40" height="40"/>${label(62, 29, name, 'font-weight="700"')}<text x="62" y="46" font-size="11.5" fill="#8e8e93">${host}</text>${['#34c759', '#0a84ff', '#5ac8fa', '#ff9f0a', '#c7c7cc'].map((c, i) => `<circle cx="${36 + i * 64}" cy="92" r="22" fill="${c}"/>`).join('')}<rect x="12" y="134" width="${W - 24}" height="108" rx="12" fill="#fff"/>${label(26, 158, '拷貝')}${label(26, 194, '加入書籤')}${label(26, 230, '加入主畫面', 'font-weight="700"')}<path d="M${W - 36} 219v12M${W - 42} 225h12" stroke="#1c1c1e" stroke-width="2"/><rect x="${W - 46}" y="215" width="20" height="20" rx="5" fill="none" stroke="#1c1c1e" stroke-width="2"/><rect x="16" y="208" width="${W - 32}" height="32" rx="8" fill="none" stroke="#ff3b30" stroke-width="2.5"/>${finger(W - 80, 222)}`];
    case 'add': return [150, `<rect width="${W}" height="150" fill="#f2f2f7"/>${label(18, 30, '取消', 'style="fill:#0a84ff"')}${label(W / 2, 30, '加入主畫面', 'font-weight="700" text-anchor="middle"')}${label(W - 18, 30, '加入', 'font-weight="700" text-anchor="end" style="fill:#0a84ff"')}${ring(W - 34, 25, 22)}${finger(W - 40, 38)}<rect x="12" y="56" width="${W - 24}" height="84" rx="12" fill="#fff"/><image href="/icon-192.png" x="24" y="68" width="60" height="60"/>${label(96, 92, name)}<text x="96" y="116" font-size="12" fill="#8e8e93">${host}</text>`];
    case 'home': return [170, `<defs><linearGradient id="wall" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1c1450"/><stop offset="1" stop-color="#8a3f86"/></linearGradient></defs><rect width="${W}" height="170" fill="url(#wall)"/>${[['#34c759', 22, 18], ['#fff', 102, 18], ['#0a84ff', 182, 18], ['#ff9f0a', 262, 18], ['#ff3b30', 22, 92], ['#5856d6', 102, 92]].map(([c, x, y]) => `<rect x="${x}" y="${y}" width="52" height="52" rx="13" fill="${c}"/>`).join('')}<image href="/icon-192.png" x="182" y="88" width="52" height="52" clip-path="inset(0 round 13px)"/><text x="208" y="156" font-size="11" fill="#fff" font-weight="700" text-anchor="middle">${name}</text><rect x="174" y="82" width="68" height="82" rx="16" fill="none" stroke="#ffd54a" stroke-width="3"/>`];
  }
}

export function illustration(step: Step, name: string) {
  const [height, body] = art(step, location.host.replace(/[<>&"]/g, ''), name);
  return `<svg viewBox="0 0 ${W} ${height}" width="100%" aria-hidden="true" font-family="-apple-system,'PingFang TC','Noto Sans TC',sans-serif">${body}</svg>`;
}

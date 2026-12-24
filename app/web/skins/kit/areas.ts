/** 網站分成六區，每一區可以有自己的背景（3D 款是星區，水墨款是一幅畫）。 */
export type Area = 'home' | 'track' | 'rankings' | 'people' | 'me' | 'quiet';
export function areaOf(path: string): Area {
  if (path === '/') return 'home';
  if (path.startsWith('/track/') || path.startsWith('/share/')) return 'track';
  if (path.startsWith('/rankings')) return 'rankings';
  if (/^\/(?:speaker|crowns)/.test(path)) return 'people';
  if (/^\/(?:me|battery|notifications|upline)/.test(path)) return 'me';
  return 'quiet';
}

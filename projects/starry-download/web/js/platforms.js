/** 支援的平台與網址辨識。伺服器會再驗證一次，這裡只負責即時回饋。 */
export const PLATFORMS = [
  {name: '微信視頻號', icon: 'wechat', hosts: ['weixin.qq.com', 'video.qq.com', 'wxapp.tc.qq.com']},
  {name: 'YouTube', icon: 'youtube', hosts: ['youtube.com', 'youtu.be']},
  {name: 'Instagram', icon: 'instagram', hosts: ['instagram.com']},
  {name: 'Facebook', icon: 'facebook', hosts: ['facebook.com', 'fb.watch']},
  {name: 'TikTok', icon: 'tiktok', hosts: ['tiktok.com', 'tiktokv.com']},
  {name: 'Threads', icon: 'threads', hosts: ['threads.com', 'threads.net']},
  {name: 'X', icon: 'x', hosts: ['x.com', 'twitter.com']},
  {name: 'Dcard', icon: 'dcard', hosts: ['dcard.tw']},
  {name: '小紅書', icon: 'xiaohongshu', hosts: ['xiaohongshu.com', 'xhslink.com']},
  {name: 'Bilibili', icon: 'bilibili', hosts: ['bilibili.com', 'bilibili.tv', 'b23.tv']},
  {name: '乾淨世界', icon: 'ganjingworld', hosts: ['ganjingworld.com', 'ganjing.com', 'gjw.us']},
  {name: 'Odysee', icon: 'odysee', hosts: ['odysee.com']},
  {name: 'Twitch', icon: 'twitch', hosts: ['twitch.tv']},
  {name: 'Vimeo', icon: 'vimeo', hosts: ['vimeo.com']},
  {name: 'Reddit', icon: 'reddit', hosts: ['reddit.com', 'redd.it']},
  {name: 'Pinterest', icon: 'pinterest', hosts: ['pinterest.com', 'pinterest.tw', 'pin.it']},
];

/** res-downloader 4.0 換了格式：網址在 tracks，金鑰在 processors，版本與發布時間在 metadata。整理成和 3.x 相同的欄位。 */
function captured(item) {
  if (!Array.isArray(item?.tracks)) return item?.Classify === 'video' ? {...item, formats: String(item.OtherData?.wx_file_formats || '').split('#')} : null;
  const track = item.kind === 'media.video' && item.tracks.find(({role}) => role === 'video');
  if (!track) return null;
  const formats = item.metadata?.['wechat.fileFormats'], created = Math.floor(Number(item.metadata?.createdAt) / 1000);
  return {
    Url: track.url, DecodeKey: track.processors?.find(({options}) => options?.seed)?.options.seed, Description: item.title, CoverUrl: item.coverUrl,
    formats: Array.isArray(formats) ? formats : [], ...(created > 0 ? {time: created} : {}),
  };
}

/**
 * res-downloader（電腦版）按「複製資料」得到的內容 → 影片網址#key=解密金鑰&title=…。
 * 這是微信 App 才拿得到的原始版本；格式與 server/wechat_capture.py 相同。
 */
export function capturedUrl(text) {
  for (const line of String(text || '').split(/\r?\n/)) {
    const raw = line.trim();
    if (!/^(\{|%7B)/i.test(raw)) continue;
    let item;
    try { item = captured(JSON.parse(raw[0] === '{' ? raw : decodeURIComponent(raw))); } catch { continue; }
    if (platformOf(item?.Url)?.icon !== 'wechat') continue;
    const extra = new URLSearchParams({
      key: item.DecodeKey || '', title: String(item.Description || '').slice(0, 1500), cover: item.CoverUrl || '',
      formats: item.formats.join(','), ...(item.time ? {time: item.time} : {}),
    });
    return `${item.Url.split('#')[0].replace(/^http:/i, 'https:')}#${extra}`;
  }
  return '';
}

/** 電腦擷取的網址過幾個小時就失效，而且帶有授權，不能存進紀錄或回報。 */
export const isTemporary = url => platformOf(url)?.icon === 'wechat' && new URL(url).hostname !== 'weixin.qq.com';

/** App 的「分享」常附上一段文字；從中取出第一個網址，優先取支援的平台。 */
export function findUrl(text) {
  const captured = capturedUrl(text);
  if (captured) return captured;
  const urls = String(text || '').match(/https?:\/\/[^\s<>"'，。、；！？（）「」【】]+/gi) || [];
  return urls.find(platformOf) || urls[0] || '';
}

export function platformOf(url) {
  let host;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return null; }
  return PLATFORMS.find(({hosts}) => hosts.some(name => host === name || host.endsWith(`.${name}`))) || null;
}

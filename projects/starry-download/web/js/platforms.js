/** 支援的平台與網址辨識。伺服器會再驗證一次，這裡只負責即時回饋。 */
export const PLATFORMS = [
  {name: '微信視頻號', icon: 'wechat', hosts: ['weixin.qq.com']},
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

/** App 的「分享」常附上一段文字；從中取出第一個網址，優先取支援的平台。 */
export function findUrl(text) {
  const urls = String(text || '').match(/https?:\/\/[^\s<>"'，。、；！？（）「」【】]+/gi) || [];
  return urls.find(platformOf) || urls[0] || '';
}

export function platformOf(url) {
  let host;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return null; }
  return PLATFORMS.find(({hosts}) => hosts.some(name => host === name || host.endsWith(`.${name}`))) || null;
}

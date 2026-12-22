/** 把播放清單名稱變成 Facebook 標籤。標籤只能有文字、數字和底線，而且不能全是數字；做不出來就回傳空字串。網頁與 Worker 共用。 */
export function hashtag(title) {
  const text = String(title ?? '').replace(/[^\p{L}\p{M}\p{N}_]+/gu, '');
  return /\p{L}/u.test(text) ? `#${text}` : '';
}

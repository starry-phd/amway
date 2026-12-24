/**
 * 換成這些條件會傳哪些影片。伺服器給每支影片的資料（POST /api/sync/{id}/figures），在瀏覽器裡算，拖動時間軸時數字才跟得上手指。
 * 規則和 worker/sync.js 的 included、chosen、eligible 相同，tests/sync.test.js 會拿兩邊的結果互相核對。
 */
export function tally({lists, videos}, settings, on) {
  const {skipSeconds, maxSeconds, batches, rest, loose} = settings, last = batches.length, ticked = lists.map(id => on.has(id));
  const sum = {
    count: {total: 0, done: 0, waiting: 0, failed: 0, seconds: 0}, excluded: {short: 0, long: 0, words: 0, tags: 0, lists: 0, batches: 0},
    lists: lists.map(() => 0), loose: 0, // 每個合集勾選後會傳幾支，不管現在有沒有勾；loose 是沒有放進任何合集的
    batches: Array(last + 1).fill(0), lengths: [], picked: [], // lengths：除了長度以外都符合的影片，每支多長；picked：會傳的是第幾支
  };
  for (const [index, [duration, reason, batch, state, ...places]] of videos.entries()) {
    const short = duration > 0 && duration <= skipSeconds, long = maxSeconds > 0 && duration >= maxSeconds;
    const queued = !last || rest || batch < last, listed = !settings.lists || places.some(place => ticked[place]) || (loose && !places.length);
    const fits = !short && !long && !reason;
    if (fits && queued) if (places.length) for (const place of places) { if (place >= 0) sum.lists[place]++; } else sum.loose++;
    if (fits && listed) sum.batches[batch]++;
    if (!reason && listed && queued) sum.lengths.push(duration);
    if (fits && listed && queued) {
      sum.count.total++;
      sum.picked.push(index);
      sum.count.seconds += duration;
      sum.count[['waiting', 'done', 'failed'][state]]++;
    } else sum.excluded[short ? 'short' : long ? 'long' : reason ? ['words', 'tags'][reason - 1] : listed ? 'batches' : 'lists']++;
  }
  return sum;
}

/** 會傳的影片照上傳的順序排好：還沒傳的在前面，先看第幾批，再看發布時間。回傳影片在 figures.videos 的位置。 */
export function lineUp({keys, videos}, titles, order) {
  const turn = order === 'old' ? 1 : -1, date = index => titles.get(keys[index])?.[1] || 0;
  return videos.map((_, index) => index).sort((one, other) => (videos[one][3] === 1) - (videos[other][3] === 1) || videos[one][2] - videos[other][2] || turn * (date(one) - date(other)) || keys[one] - keys[other]);
}

/** 沒有自己取名的播放清單叫什麼，和 worker/sync.js 的 listTitle 相同，測試會核對。 */
export const autoTitle = (prefix, name) => `${prefix}${/[\p{L}\p{N}]$/u.test(prefix) ? ' ' : ''}${name}`.trim().slice(0, 150);

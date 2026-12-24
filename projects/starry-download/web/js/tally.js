/**
 * 換成這些條件會傳哪些影片。伺服器給每支影片的資料（POST /api/sync/{id}/figures），在瀏覽器裡算，拖動時間軸時數字才跟得上手指。
 * 規則和 worker/sync.js 的 included、chosen、eligible 相同，tests/sync.test.js 會拿兩邊的結果互相核對。
 */
export function tally({lists, videos}, settings, on) {
  const {skipSeconds, maxSeconds, batches, rest, loose} = settings, last = batches.length, ticked = lists.map(id => on.has(id));
  const sum = {
    count: {total: 0, done: 0, waiting: 0, failed: 0, seconds: 0}, excluded: {short: 0, long: 0, words: 0, tags: 0, lists: 0, batches: 0},
    lists: lists.map(() => 0), loose: 0, // 每個合集勾選後會傳幾支，不管現在有沒有勾；loose 是沒有放進任何合集的
    batches: Array(last + 1).fill(0), lengths: [], // lengths：除了長度以外都符合的影片，每支多長
  };
  for (const [duration, reason, batch, state, ...places] of videos) {
    const short = duration > 0 && duration <= skipSeconds, long = maxSeconds > 0 && duration >= maxSeconds;
    const queued = !last || rest || batch < last, listed = !settings.lists || places.some(place => ticked[place]) || (loose && !places.length);
    const fits = !short && !long && !reason;
    if (fits && queued) if (places.length) for (const place of places) { if (place >= 0) sum.lists[place]++; } else sum.loose++;
    if (fits && listed) sum.batches[batch]++;
    if (!reason && listed && queued) sum.lengths.push(duration);
    if (fits && listed && queued) {
      sum.count.total++;
      sum.count.seconds += duration;
      sum.count[['waiting', 'done', 'failed'][state]]++;
    } else sum.excluded[short ? 'short' : long ? 'long' : reason ? ['words', 'tags'][reason - 1] : listed ? 'batches' : 'lists']++;
  }
  return sum;
}

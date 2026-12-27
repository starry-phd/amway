/**
 * 沒有分類的影片適合放進哪些分類。拿已經分好的影片當範例，找出最像的幾支，看它們在哪個分類。
 * 全部自己算，只讀資料庫，不查微信、不下載，也不用付費的 AI。
 *
 * 依據有三種，順序由擁有者指定（2026-12-24）：1. # 標籤，2. 標題，3. 說明文字。前面的分量比較重。
 * 用正式資料試過（把已經分好的影片遮住再猜）：第一名猜中 81～84%，前三名有一個對 93～95%。
 */
import {simplify} from './simplified.js';

export const KINDS = ['tags', 'title', 'caption'];
const WEIGHTS = [3, 1.5, 0.5];
const NEAR = 15; // 看最像的幾支
const COMMON = {tag: 0.2, piece: 0.05}; // 太多影片都有的標籤（例如 #安利）或字詞分不出差別，不看
const NAMED = 0.05; // 直接寫出分類的名稱：剛新增的分類還沒有範例，靠這個
const LEVELS = [[0.4, 'high'], [0.2, 'maybe'], [0, 'low']]; // 遮住再猜時，第一名猜中的比例約 95%、80%、55%

const clean = text => simplify(text).toLowerCase();
/** 作者什麼都沒寫時的標題，看不出內容。 */
const said = text => /^微信(影片|視頻|视频)[號号](影片|視頻|视频)$/.test(String(text).trim()) ? '' : text;
const cleanTag = tag => clean(tag).replace(/^[#＃]|[#＃]$/g, '');

/** 中文兩個字一組，英文與數字整個詞算一個。標籤已經另外看，標題與說明裡的 #標籤 先拿掉。 */
export function pieces(text) {
  const found = new Set();
  for (const run of clean(text).replace(/#[^\s#]+#?/g, ' ').match(/\p{Script=Han}+|[a-z0-9]{2,}/gu) || []) {
    if (/[a-z0-9]/.test(run)) found.add(run);
    else for (let at = 0; at < run.length - 1; at++) found.add(run.slice(at, at + 2));
  }
  return found;
}

/** 一支影片的字詞：字詞 → [分量, 哪一種依據, 第幾個標籤]。同一個詞出現在好幾個地方時，算最前面的。 */
function wordsOf({tags, title, caption}) {
  const words = new Map(), add = (word, part, kind, tag = -1) => { if (!words.has(word)) words.set(word, [WEIGHTS[kind] * part, kind, tag]); };
  tags.forEach((tag, index) => add(`#${cleanTag(tag)}`, 1, 0, index));
  for (const tag of tags) for (const piece of pieces(cleanTag(tag))) add(piece, 0.5, 0);
  for (const piece of pieces(title)) add(piece, 1, 1);
  for (const piece of pieces(caption)) add(piece, 1, 2);
  return words;
}

/** 分數最高的幾支 [[像的程度, 第幾支]]，高的在前面。只留前面幾個，幾千支影片才不會每一支都整份排序。 */
function closest(near, long, own, most) {
  const found = [];
  let least = 0;
  for (let index = 0; index < near.length; index++) {
    const like = near[index] / own / long[index];
    if (like <= least) continue;
    if (found.length < most) found.push([like, index]);
    else {
      let last = most - 1;
      while (last && found[last - 1][0] < like) { found[last] = found[last - 1]; last--; }
      found[last] = [like, index];
      least = found[most - 1][0];
      continue;
    }
    if (found.length === most) { found.sort(([one], [other]) => other - one); least = found[most - 1][0]; }
  }
  return found.length === most ? found : found.sort(([one], [other]) => other - one);
}

/**
 * 建議以這個視頻號在微信原本的播放清單為主（擁有者 2026-12-27 指定），以後長期同步才有依據：前兩名一定是微信的，
 * 自己建立的（own）只有比微信的都像、或微信的不到三個時才列出來，而且排在後面。別的視頻號的清單完全不看。
 *
 * lists 是同一個視頻號的全部分類 [{id, name, own}]，videos 是全部影片 [{tags, title, caption, lists: [分類編號]}]。
 * 回傳 Map：沒有分類的影片 → {level, picks: [{list, by, tags}]}，picks 最多三個，最適合的在前面；
 * by 是主要的依據，tags 是對得上的標籤是第幾個；level 是第一名有多少把握（high、maybe、low）。
 */
export function suggest(lists, everything) {
  const judge = judging(lists, everything);
  return new Map(everything.filter(video => !video.lists.length).map(video => [video, judge(video)]));
}

/** 對到的字在原文裡是哪幾段：兩個字一組的接起來，才看得懂。 */
function runs(text, words) {
  const low = clean(text), from = low.length === text.length ? text : low, marked = new Uint8Array(low.length), found = [];
  for (const word of words) for (let at = low.indexOf(word); at >= 0; at = low.indexOf(word, at + 1)) marked.fill(1, at, at + word.length);
  for (let at = 0; at < low.length; at++) if (marked[at]) { const start = at; while (marked[at]) at++; found.push(from.slice(start, at)); }
  return found;
}

/**
 * 給擁有者自己判斷用：這支影片和 wanted 裡的每個分類為什麼像。
 * 回傳 [{list, named: 有沒有直接寫到分類的名稱, words: 對到的字，最有分辨力的幾個, like: 那個分類裡最像的幾支的標題}]。
 */
export function explain(lists, everything, video, wanted) {
  const about = judging(lists, everything.filter(one => one !== video))(video, true);
  return wanted.map(list => {
    const one = about.get(list);
    if (!one) return {list, named: false, words: [], like: []};
    const best = [...one.words].sort(([, a], [, b]) => b - a).slice(0, 12).map(([word]) => word.replace(/^#/, '')), words = [];
    for (const text of [...video.tags.map(tag => tag.replace(/^[#＃]/, '')), said(video.title), said(video.caption)]) for (const run of runs(text, best)) if (!words.some(word => clean(word).includes(clean(run)))) words.push(run);
    return {list, named: one.named, words: words.slice(0, 8), like: one.like.slice(0, 3)};
  });
}

/** 讀完範例，回傳判斷一支影片的函式。whole 是要全部的依據，不只前三名。 */
function judging(lists, everything) {
  const bare = video => ({...video, title: said(video.title), caption: said(video.caption)}), videos = everything.map(bare);
  const examples = videos.filter(video => video.lists.length), words = examples.map(wordsOf), total = new Map(), holders = new Map();
  for (const mine of words) for (const word of mine.keys()) total.set(word, (total.get(word) || 0) + 1);
  // 越少見的字詞越有分辨力。
  const common = (word, count) => count > examples.length / 2 || count > Math.max(20, examples.length * (word[0] === '#' ? COMMON.tag : COMMON.piece));
  const rare = new Map([...total].map(([word, count]) => [word, common(word, count) ? 0 : Math.log((examples.length + 1) / count)])), unseen = Math.log(examples.length + 1);
  const long = Float64Array.from(words, (mine, index) => {
    let sum = 0;
    for (const [word, [weight]] of mine) {
      const value = weight * rare.get(word);
      if (!value) continue;
      sum += value * value;
      if (!holders.has(word)) holders.set(word, []);
      holders.get(word).push(index);
    }
    return Math.sqrt(sum) || 1;
  });
  for (const [word, indexes] of holders) holders.set(word, Int32Array.from(indexes));
  const own = new Set(lists.filter(one => one.own).map(({id}) => id)), theirs = Math.min(3, lists.length - own.size), most = Math.min(3, lists.length);
  const names = lists.map(({id, name}) => [id, clean(name)]).filter(([, name]) => name.length > 1);

  const near = new Float64Array(examples.length), judge = (asked, whole) => {
    const video = bare(asked);
    const mine = [...wordsOf(video)].map(([word, [weight, kind, tag]]) => [word, (weight * (rare.get(word) ?? unseen)) ** 2, kind, tag]).filter(([, value]) => value);
    near.fill(0);
    let size = 0;
    for (const [word, value] of mine) {
      size += value;
      const indexes = holders.get(word);
      if (indexes) for (let at = 0; at < indexes.length; at++) near[indexes[at]] += value;
    }
    size = Math.sqrt(size) || 1;
    let found = closest(near, long, size, NEAR);

    const votes = new Map(), vote = (list, points, about) => {
      if (!votes.has(list)) votes.set(list, {points: 0, kinds: [0, 0, 0], tags: new Set(), named: false, words: new Map(), like: []});
      const one = votes.get(list);
      one.points += points;
      about(one);
    };
    const text = [video.tags.map(cleanTag).join(' '), clean(video.title), clean(video.caption)];
    for (const [list, name] of names) {
      const kind = text.findIndex(part => part.includes(name));
      if (kind >= 0) vote(list, WEIGHTS[kind] * NAMED, one => { one.named = true; one.kinds[kind] += 1e6; video.tags.forEach((tag, index) => { if (cleanTag(tag).includes(name)) one.tags.add(index); }); });
    }
    // 最像的幾支都在同一兩個分類時，再往下找，湊滿三個。
    const few = () => votes.size < most || [...votes.keys()].filter(list => !own.has(list)).length < theirs;
    for (let index = 0; index < NEAR || few(); index++) {
      if (index === NEAR) found = closest(near, long, size, near.length);
      if (index >= found.length) break;
      const [like, which] = found[index], shared = mine.filter(([word]) => words[which].has(word));
      for (const list of examples[which].lists) {
        vote(list, like * like, one => {
          for (const [word, value, kind, tag] of shared) { one.kinds[kind] += value * like; if (tag >= 0) one.tags.add(tag); if (whole) one.words.set(word, (one.words.get(word) || 0) + value * like); }
          if (whole) one.like.push(examples[which].title);
        });
      }
    }
    if (whole) return votes;
    const ranked = [...votes].sort(([, one], [, other]) => other.points - one.points), wechat = ranked.filter(([list]) => !own.has(list)), made = ranked.filter(([list]) => own.has(list));
    const order = made.length && ranked[0] === made[0] ? [...wechat.slice(0, 2), made[0]] : [...wechat, ...made], all = ranked.reduce((sum, [, {points}]) => sum + points, 0);
    const sure = all && order[0][1].points / all * Math.min(1, Math.max((found[0]?.[0] || 0) * 2, order[0][1].kinds.some(value => value >= 1e6) ? 0.5 : 0));
    return {
      level: order.length ? LEVELS.find(([least]) => sure >= least)[1] : '',
      picks: order.slice(0, 3).map(([list, {kinds, tags}]) => ({list, by: KINDS[kinds.indexOf(Math.max(...kinds))], tags: [...tags].sort((one, other) => one - other)})),
    };
  };
  return judge;
}

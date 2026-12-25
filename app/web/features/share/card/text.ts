/** 中文排版：每個字都能換行，英文單字和數字不拆開，標點不放在行首或行尾。 */
const NOT_FIRST = /^[，。、！？：；）」』】》〉…—～·,.!?:;)\]}%’”]/;
const NOT_LAST = /[（「『【《〈([{‘“]$/;

export function wrap(text: string, width: number, measure: (text: string) => number): string[] {
  return text.split('\n').flatMap(paragraph => {
    const lines: string[] = [];
    let line = '';
    for (const token of paragraph.match(/[A-Za-z0-9@#&'’./:_%+-]+|\s+|./gsu) || []) {
      if (line && measure(line + token.trimEnd()) > width) {
        const pieces = [...line];
        // 下一行會以標點開頭，或這一行會以上引號結尾時，把最後一兩個字一起帶下去
        let carry = '';
        while (pieces.length > 1 && (NOT_FIRST.test(carry + token) || NOT_LAST.test(pieces.join('')))) carry = pieces.pop()! + carry;
        lines.push(pieces.join('').trimEnd());
        line = (carry + token).trimStart();
      } else line += line ? token : token.trimStart();
      // 比一整行還長的英文或網址只好硬拆
      while (measure(line) > width && [...line].length > 1) {
        let fit = [...line].length - 1;
        while (fit > 1 && measure([...line].slice(0, fit).join('')) > width) fit -= 1;
        lines.push([...line].slice(0, fit).join(''));
        line = [...line].slice(fit).join('');
      }
    }
    return [...lines, line.trimEnd()];
  });
}

/** 超過行數就截斷並加上刪節號。 */
export const clamp = (lines: string[], max: number) => lines.length <= max ? lines : [...lines.slice(0, max - 1), `${[...lines[max - 1]].slice(0, -1).join('')}…`];

/** 照詞語切開，標點跟著前一個詞。瀏覽器不會斷詞時，就一個字一個字切。 */
function units(text: string): string[] {
  const words = 'Segmenter' in Intl ? [...new Intl.Segmenter('zh-Hant', { granularity: 'word' }).segment(text)].map(({ segment }) => segment) : [...text];
  return words.reduce<string[]>((all, word) => {
    if (all.length && (NOT_FIRST.test(word) || NOT_LAST.test(all.at(-1)!) || /[A-Za-z0-9]$/.test(all.at(-1)!) && /^[A-Za-z0-9]/.test(word))) all[all.length - 1] += word; else all.push(word);
    return all;
  }, []);
}
/** 標題和短句的排版：行數最少，不把一個詞拆成兩行，每一行差不多長，能在標點後面換行最好。 */
export function phrase(text: string, width: number, measure: (text: string) => number): string[] {
  const all = units(text.replace(/\s+/g, ' ').trim()), wide = new Map<string, number>();
  const long = (from: number, to: number) => { const key = `${from}-${to}`; if (!wide.has(key)) wide.set(key, measure(all.slice(from, to).join('').trim())); return wide.get(key)!; };
  type Best = { cost: number; cuts: number[] } | null;
  const split = (from: number, lines: number): Best => {
    if (lines === 1) return long(from, all.length) <= width ? { cost: ((width - long(from, all.length)) / width) ** 2, cuts: [] } : null;
    let best: Best = null;
    for (let to = from + 1; to < all.length && long(from, to) <= width; to += 1) {
      const rest = split(to, lines - 1);
      if (!rest) continue;
      const cost = rest.cost + ((width - long(from, to)) / width) ** 2 - (/[，。、！？：；—…]$/.test(all[to - 1].trim()) ? .32 : 0);
      if (!best || cost < best.cost) best = { cost, cuts: [to, ...rest.cuts] };
    }
    return best;
  };
  for (let lines = 1; lines <= 4; lines += 1) {
    const best = split(0, lines);
    if (best) return [0, ...best.cuts].map((from, i) => all.slice(from, best.cuts[i] ?? all.length).join('').trim());
  }
  return wrap(text, width, measure);
}

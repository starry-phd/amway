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

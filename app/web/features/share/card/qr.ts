/**
 * 很小的 QR code 產生器，只為了把分享網址印在圖卡上：位元組模式、容錯等級 M、版本 1 到 10（約 210 個字元）。
 * 遮罩固定用第 0 種，掃描器都能讀，省掉評分挑選的步驟。規格：ISO/IEC 18004。
 */
const ECC_BYTES = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];

const alignCount = (version: number) => version === 1 ? 0 : Math.floor(version / 7) + 2;
function alignments(version: number): number[] {
  const count = alignCount(version);
  const step = Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4)) * 2;
  return count ? [6, ...Array.from({ length: count - 1 }, (_, i) => version * 4 + 10 - step * (count - 2 - i))] : [];
}
/** 扣掉定位、對齊、格式這些固定圖形後，剩下幾個位元組可以放資料與容錯碼。 */
function capacity(version: number): number {
  const count = alignCount(version);
  return Math.floor(((16 * version + 128) * version + 64 - (count ? (25 * count - 10) * count - 55 : 0) - (version >= 7 ? 36 : 0)) / 8);
}

/** GF(256) 乘法 */
function multiply(a: number, b: number): number {
  let result = 0;
  for (let bit = 7; bit >= 0; bit -= 1) result = (result << 1) ^ ((result >>> 7) * 0x11d) ^ (((b >>> bit) & 1) * a);
  return result;
}
function errorCorrection(data: number[], length: number): number[] {
  const divisor = Array.from({ length }, (_, i) => Number(i === length - 1));
  for (let i = 0, root = 1; i < length; i += 1, root = multiply(root, 2)) {
    for (let j = 0; j < length; j += 1) divisor[j] = multiply(divisor[j], root) ^ (divisor[j + 1] ?? 0);
  }
  const rest = new Array<number>(length).fill(0);
  for (const byte of data) {
    const factor = byte ^ rest.shift()!;
    rest.push(0);
    divisor.forEach((value, i) => { rest[i] ^= multiply(value, factor); });
  }
  return rest;
}

function codewords(text: string): { version: number; bytes: number[] } {
  const input = [...new TextEncoder().encode(text)];
  const version = ECC_BYTES.findIndex((ecc, i) => input.length + (i >= 9 ? 3 : 2) <= capacity(i + 1) - ecc * BLOCKS[i]) + 1;
  if (!version) throw new Error('網址太長，放不進 QR code');
  const [ecc, blocks, total] = [ECC_BYTES[version - 1], BLOCKS[version - 1], capacity(version)];
  const size = total - ecc * blocks;
  const bits = [0b0100, input.length, ...input].flatMap((value, i) => {
    const width = i === 0 ? 4 : i === 1 && version >= 10 ? 16 : 8;
    return Array.from({ length: width }, (_, bit) => (value >>> (width - 1 - bit)) & 1);
  });
  bits.push(...new Array(Math.min(4, size * 8 - bits.length)).fill(0));
  while (bits.length % 8) bits.push(0);
  const data = Array.from({ length: bits.length / 8 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2));
  for (let pad = 0xec; data.length < size; pad ^= 0xec ^ 0x11) data.push(pad);

  // 分段各自算容錯碼，再交錯排列；前面幾段可能比後面少一個位元組
  const short = blocks - total % blocks;
  const length = Math.floor(total / blocks) - ecc;
  const parts = Array.from({ length: blocks }, (_, i) => data.slice(i * length + Math.max(0, i - short), (i + 1) * length + Math.max(0, i + 1 - short)));
  const checks = parts.map(part => errorCorrection(part, ecc));
  const weave = (rows: number[][]) => Array.from({ length: Math.max(...rows.map(row => row.length)) }, (_, i) => rows.flatMap(row => i < row.length ? [row[i]] : [])).flat();
  return { version, bytes: [...weave(parts), ...weave(checks)] };
}

/** true 是深色格子。周圍要另外留四格寬的空白才掃得到。 */
export function qrMatrix(text: string): boolean[][] {
  const { version, bytes } = codewords(text);
  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean) => { if (grid[y]?.[x] === undefined) return; grid[y][x] = dark; fixed[y][x] = true; };

  for (let i = 0; i < size; i += 1) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy += 1) for (let dx = -4; dx <= 4; dx += 1) {
    const ring = Math.max(Math.abs(dx), Math.abs(dy));
    set(cx + dx, cy + dy, ring !== 2 && ring !== 4);
  }
  const marks = alignments(version);
  marks.forEach((cx, i) => marks.forEach((cy, j) => {
    const last = marks.length - 1;
    if (!i && !j || !i && j === last || i === last && !j) return; // 三個角落是定位圖形
    for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));

  const FORMAT = 0b101010000010010; // 容錯 M、遮罩 0
  const format = (i: number) => ((FORMAT >>> i) & 1) === 1;
  for (let i = 0; i < 8; i += 1) {
    set(8, i < 6 ? i : i + 1, format(i));
    set(size - 1 - i, 8, format(i));
  }
  for (let i = 8; i < 15; i += 1) {
    set(i === 8 ? 7 : 14 - i, 8, format(i));
    set(8, size - 15 + i, format(i));
  }
  set(8, size - 8, true);
  if (version >= 7) {
    let rest = version;
    for (let i = 0; i < 12; i += 1) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
    for (let i = 0; i < 18; i += 1) {
      const [a, b, dark] = [size - 11 + i % 3, Math.floor(i / 3), (((version << 12 | rest) >>> i) & 1) === 1];
      set(a, b, dark); set(b, a, dark);
    }
  }

  let bit = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) for (const x of [right, right - 1]) {
      const y = (right + 1) & 2 ? step : size - 1 - step;
      if (fixed[y][x]) continue;
      const dark = bit < bytes.length * 8 && ((bytes[bit >>> 3] >>> (7 - (bit & 7))) & 1) === 1;
      grid[y][x] = dark !== ((x + y) % 2 === 0);
      bit += 1;
    }
  }
  return grid;
}

/** 固定位數的隨機數字，每個號碼機會相同：直接取餘數會讓小號碼多一點點，所以超出整數倍的值丟掉重抽。 */
export function randomDigits(length: number): string {
  const size = 10 ** length;
  const limit = Math.floor(2 ** 32 / size) * size;
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value); while (value[0] >= limit);
  return String(value[0] % size).padStart(length, '0');
}

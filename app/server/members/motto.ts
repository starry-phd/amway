import { HttpError } from '../core/http';

/** 繁星雞湯的公開語錄表；每一欄是一個分類，第一列是分類名稱。 */
const SHEET = 'https://docs.google.com/spreadsheets/d/1HufZqMwvvZh735nBMvKnDDI-BnZMUuYmFTA0_3B2lCE/export?format=csv';
const KEEP = 30 * 60_000;
let cached = { at: 0, quotes: [] as string[] };

function parseCsv(csv: string): string[][] {
  const rows: string[][] = [[]];
  for (const [, quoted, plain, end] of csv.matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    rows.at(-1)!.push(quoted !== undefined ? quoted.replace(/""/g, '"') : plain);
    if (end !== ',') rows.push([]);
  }
  return rows;
}

export async function randomMotto(): Promise<string> {
  if (Date.now() - cached.at > KEEP) {
    const csv = await fetch(SHEET, { signal: AbortSignal.timeout(8000) }).then(response => response.ok ? response.text() : '', () => '');
    const [header = [], ...rows] = parseCsv(csv);
    const quotes = rows.flatMap(row => row.filter((value, column) => column >= 2 && !['', '未分類'].includes((header[column] || '').trim())))
      .map(value => value.trim()).filter(value => value && [...value].length <= 200);
    if (quotes.length) cached = { at: Date.now(), quotes };
  }
  if (!cached.quotes.length) throw new HttpError(503, '現在拿不到語錄，請稍後再試');
  return cached.quotes[Math.floor(Math.random() * cached.quotes.length)];
}

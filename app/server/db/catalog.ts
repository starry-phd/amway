import type { Migration } from './migrate';

export const catalog: Migration[] = [
  { id: 'catalog-1-hidden-speakers', sql: [
    // 舊版把「甲&乙」整串存成一位講師；拆成一人一筆，才能分別取消隱藏。
    `INSERT OR IGNORE INTO user_hidden_speakers(userId,speakerName,createdAt) SELECT h.userId,TRIM(j.value),h.createdAt
      FROM user_hidden_speakers h,json_each('['||REPLACE(json_quote(REPLACE(h.speakerName,'＆','&')),'&','","')||']') j
      WHERE (INSTR(h.speakerName,'&')>0 OR INSTR(h.speakerName,'＆')>0) AND TRIM(j.value)<>''`
  ] }
];

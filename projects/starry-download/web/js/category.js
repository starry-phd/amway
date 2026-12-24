/** 影片要有明確的分類才能同步（擁有者 2026-12-24 指定），所以「其他」「未分類」這類名稱不能拿來當分類。網頁與伺服器都用這裡判斷。 */
const VAGUE = /^(其[他它餘余]|(未|沒|没|沒有|没有|無|无|不|待|尚未|還沒|还没)[分歸归][類类]|[雜杂][項项]|others?|misc|miscellaneous|unsorted|uncategori[sz]ed)(影片|視頻|视频|分?[類类])?$/;

export const isVague = name => VAGUE.test(String(name ?? '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '').toLowerCase());
export const NOT_VAGUE = '分類要有明確的名稱，「其他」「未分類」這類名稱不能用';

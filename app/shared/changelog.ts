/** 更新紀錄的一次改版。隨程式發布的寫在 app/web/features/about/releases.ts，超級管理員改過的存在資料庫。 */
export type Release = { id: string; date: string; title: string; notes: string[] };

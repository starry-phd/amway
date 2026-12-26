/** 寰宇帳號不會給信箱，但會員資料表的信箱必填又不能重複，所以放每人不同的代用值。.invalid 是保留給假網址的，永遠寄不到。 */
const DOMAIN = '@hglobal.invalid';
export const hglobalEmail = (subject: string) => `${subject}${DOMAIN}`;
/** 給人看或給別的程式用的信箱：代用值一律當作沒有信箱。 */
export const realEmail = (email: unknown) => { const text = String(email || ''); return text.trim().toLowerCase().endsWith(DOMAIN) ? '' : text; };
/** 這位會員（?1）有沒有連結。「+provider」是要資料庫用會員代碼的索引；不加的話會把所有寰宇會員都讀一遍。 */
export const HGLOBAL_LINKED = "SELECT 1 AS yes FROM identities WHERE userId=?1 AND +provider='hglobal'";
/** 還沒填本名的寰宇會員。 */
export const HGLOBAL_NAME = '寰宇會員';
